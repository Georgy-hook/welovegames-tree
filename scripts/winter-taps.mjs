// Run against dist. Click moving actors using real pointer input and check
// the independent channels on the device's AudioBufferSourceNodes.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { scenes } from '../src/parade/catalog.js'
import { launchGraphics } from './graphics-browser.mjs'

const browser = await launchGraphics({ args: ['--mute-audio'] })
const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
const fallback = process.argv.includes('--fallback')
const errors = []

function probe(noGL) {
  localStorage.setItem('lang', 'ru')
  localStorage.setItem('motion', 'on')
  localStorage.setItem('paradeMode', 'off')
  if (noGL) {
    const get = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (name, ...rest) {
      if (name === 'webgl2' && this.closest('.parade')) return null
      return get.call(this, name, ...rest)
    }
  }
  window.replies = []
  window.strikes = []
  document.addEventListener('parade-reply', ({ detail }) => replies.push(detail), true)
  const play = AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start = function (...args) {
    if (this.buffer?.duration === 0.18 && this.buffer.sampleRate === 32000)
      strikes.push(this.playbackRate.value)
    return play.apply(this, args)
  }
}

// Wait for a clear, visible patch. Stay out of the side toolbars and
// leave a little room for the distance travelled during event delivery.
function spot({ actor, prop, margin = 0 }) {
  const parade = document.querySelector('.parade')
  if (!parade?.dataset.scene) return
  const allowed = (x, y) => {
    const el = document.elementFromPoint(x, y)
    return (
      el?.matches('.game,.view,.village') ||
      (actor !== 'wind' && el?.matches('.plant') && el.coversScene?.(x, y) === false)
    )
  }
  if (actor === 'wind') {
    const actors = Array.from(parade.querySelectorAll('[data-actor]'), (el) =>
      el.getBoundingClientRect(),
    )
    const y = innerHeight * 0.52
    for (const fraction of [0.21, 0.79, 0.14, 0.86]) {
      const x = fraction * innerWidth
      if (!allowed(x, y)) continue
      if (actors.some((r) => x > r.left - 24 && x < r.right + 24 && y > r.top - 24 && y < r.bottom + 24))
        continue
      return { x, y }
    }
    return
  }
  const viewer = prop || '[data-actor="' + actor + '"],canvas[data-model="' + actor + '"]'
  for (const node of parade.querySelectorAll(viewer)) {
    const body = node.closest('.sprite-track') ?? node
    if (node.hidden || +getComputedStyle(body).opacity < 0.65) continue
    const box = body.getBoundingClientRect()
    let x = box.x + box.width / 2
    let y = box.y + box.height / 2
    // The pivot can be empty air between the sleigh and deer, or under
    // a leaping kitten. Aim inside a solid patch in the displayed frame.
    if (
      node instanceof HTMLImageElement &&
      !['keeper', 'georgy', 'flamingo', 'airmail'].includes(actor)
    ) {
      if (!node.complete || !node.naturalWidth) continue
      const surface = document.createElement('canvas')
      const w = (surface.width = 32),
        h = (surface.height = Math.round((32 * body.offsetHeight) / body.offsetWidth))
      const context = surface.getContext('2d', { willReadFrequently: true })
      const fit = Math.min(w / node.naturalWidth, h / node.naturalHeight)
      const a = fit * node.naturalWidth,
        b = fit * node.naturalHeight
      context.drawImage(node, (w - a) / 2, (h - b) / 2, a, b)
      const alpha = context.getImageData(0, 0, w, h).data
      let best = Infinity,
        at
      for (let j = 2; j < h - 2; j++)
        for (let i = 2; i < w - 2; i++) {
          const dx = i + 0.5 - w / 2,
            dy = j + 0.5 - h / 2
          const u = (j * w + i) * 4 + 3
          if (alpha[u] < 222) continue
          let r = 1
          while (r <= 6 && i >= r && i < w - r && j >= r && j < h - r) {
            if (
              [-1, 1, -w, w, -w - 1, w - 1, -w + 1, w + 1].some((step) => alpha[u + 4 * step * r] < 222)
            )
              break
            r++
          }
          if (r < 3) continue
          const score = dx * dx + dy * dy - 18 * r
          if (score >= best) continue
          best = score
          at = { x: (dx * body.offsetWidth) / w, y: (dy * body.offsetHeight) / h }
        }
      if (!at) continue
      const t = new DOMMatrix(getComputedStyle(body).transform)
      x += t.a * at.x + t.c * at.y
      y += t.b * at.x + t.d * at.y
    }
    if (x < 22 || x > innerWidth - 22 || y < 12 || y > innerHeight - 12 || !allowed(x, y)) continue
    if (!allowed(x + 9, y) || !allowed(x - 9, y)) continue
    if (x < margin * innerWidth || x > (1 - margin) * innerWidth) continue
    // elementFromPoint sees through the CSS mask. Wait until the actor
    // has emerged from the branches under the current camera.
    const visible = document.querySelector('.game').valleyVisible
    if (visible) {
      const field = document.querySelector('.village').getBoundingClientRect()
      if (
        ![-4, 0, 4].every((dx) =>
          [-4, 0, 4].every((dy) =>
            visible((x + dx - field.x) / field.width, (y + dy - field.y) / field.height),
          ),
        )
      )
        continue
    } else if (innerWidth * 3 > innerHeight * 2) {
      const field = document.querySelector('.village').getBoundingClientRect()
      const unit = Math.max(field.width / 1672, field.height / 941)
      const u = Math.floor(836 + (x - field.x - field.width / 2) / unit)
      const v = Math.floor(470.5 + (y - field.y - field.height / 2) / unit)
      if (
        u < 5 ||
        v < 5 ||
        u >= 1667 ||
        v >= 936 ||
        [-4, 0, 4].some((dx) =>
          [-4, 0, 4].some((dy) => window.bushAlpha[(v + dy) * 1672 + u + dx] < 245),
        )
      )
        continue
    }
    return { x, y }
  }
}

async function exercise(page, touch) {
  const q = (s) => page.locator(s)
  const stage = q('.parade')
  const view = q('.view')
  const tap = (x, y) => (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y))
  const choose = async (id) => {
    await q('.top .square').click()
    await q('[data-parade]').click()
    await q('button[data-scene=' + id + ']').click()
  }
  const replies = () => page.evaluate(() => window.replies)
  const count = async () => (await replies()).length
  const find = async (options) =>
    (await page.waitForFunction(spot, options, { timeout: 8500 })).jsonValue()
  const waitReply = async (n) => {
    await expect.poll(count, { timeout: 900 }).toBe(n + 1)
    return (await replies()).at(-1)
  }

  await q('.view .winter-fir[data-presents=solid]').waitFor()
  if (!touch)
    await page.evaluate(async () => {
      const mask = new Image()
      mask.src = '/parade/clearing.webp'
      await mask.decode()
      const ctx = new OffscreenCanvas(mask.width, mask.height).getContext('2d')
      ctx.drawImage(mask, 0, 0)
      window.bushAlpha = ctx
        .getImageData(0, 0, mask.width, mask.height)
        .data.filter((_, i) => i % 4 === 3)
    })
  await q('.tree-tabs button').nth(1).click()
  const figures = q('.figure-field [data-figure]')
  await expect(figures).toHaveCount(5)
  const strike = async (i) => {
    const box = await figures.nth(i).boundingBox()
    await tap(box.x + box.width / 2, box.y + box.height / 2)
  }
  const pitches = () => page.evaluate(() => window.strikes)
  await strike(0)
  await expect.poll(pitches).toHaveLength(1)
  const level = async (key, value) =>
    page.evaluate(
      ({ key, value }) => {
        localStorage.setItem(key, value)
        window.dispatchEvent(new StorageEvent('storage', { key, newValue: value }))
      },
      { key, value },
    )
  await page.waitForTimeout(140)
  await level('treeSounds', 'off')
  await strike(1)
  await page.waitForTimeout(170)
  expect(await pitches()).toHaveLength(1)
  await level('treeSounds', 'on')
  await strike(2)
  await expect.poll(pitches).toHaveLength(2)
  await expect(q('.modal-figurines')).toHaveCount(0)
  await view.press('+')
  await expect(view).toHaveAttribute('data-detail')
  await page.waitForTimeout(480)
  // The outermost figurine should still receive taps after zooming in.
  await strike(4)
  await expect.poll(pitches).toHaveLength(3)
  await strike(4)
  await expect(q('.modal-figurines')).toBeVisible()
  expect(await pitches()).toHaveLength(3)
  await q('.modal-figurines .close').click()
  await expect(q('.modal-figurines')).toHaveCount(0)
  await expect(view).not.toHaveAttribute('inert')
  await view.press('0')
  await expect(view).not.toHaveAttribute('data-detail')
  await choose('playlist')
  for (const { id, actor, kind } of scenes) {
    await expect(stage).toHaveAttribute('data-scene', id, { timeout: 16000 })
    const n = await count()
    try {
      const proof = ['keeper-window', 'cat-chase', 'santa-bells', 'wind-gust'].includes(id)
      const { x, y } = await find({ actor, margin: proof ? 0.19 : 0 })
      if (!touch && actor !== 'wind') await page.mouse.move(x, y)
      await tap(x, y)
      const reply = await waitReply(n)
      expect(reply.id).toBe(id)
      if (!reply.art) expect(reply.actor).toBe(actor)
      await expect(q('.parade-reply img').first()).toBeAttached()
      if (kind === '3d') await expect(q('.parade canvas[data-model]')).toHaveCount(fallback ? 0 : 1)
      if (process.env.WLG_TAP_SHOTS && proof) {
        await page.waitForTimeout(165)
        await page.screenshot({
          path: process.env.WLG_TAP_SHOTS + '/' + id + '-' + page.viewportSize().width + '.png',
        })
      }
      if (id === 'keeper-window') {
        await page.waitForTimeout(430)
        await view.press('Enter')
        expect((await waitReply(n + 1)).actor).toBe('keeper')
      }
      if (id === 'fox-hide') {
        const snow = await find({ prop: '.snowman' })
        if (reply.key !== 'snowman') {
          await tap(snow.x, snow.y)
          expect((await waitReply(n + 1)).key).toBe('snowman')
        }
      }
      if (id === 'penguin-race') {
        const before = await count()
        const guest = await find({ actor: 'rabbit' })
        await tap(guest.x, guest.y)
        expect((await waitReply(before)).actor).toBe('rabbit')
      }
      if (id === 'flamingo-santa') {
        const guest = await find({ actor: 'santa' })
        const before = await count()
        await tap(guest.x, guest.y)
        expect((await waitReply(before)).actor).toBe('santa')
      }
      if (process.env.WLG_TAP_LOG) console.log(id, reply.key, Math.round(x), Math.round(y))
    } catch (error) {
      throw new Error(
        id +
          ' ' +
          JSON.stringify(
            await page.evaluate((a) => {
              const el = document.querySelector(
                '.parade [data-actor="' + a + '"],.parade canvas[data-model="' + a + '"]',
              )
              const r = el?.getBoundingClientRect()
              return [
                r,
                r && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.className,
                replies.slice(-2),
              ]
            }, actor),
          ) +
          ' ' +
          error.message,
        { cause: error },
      )
    }
    await q(id === scenes.at(-1).id ? '[data-stop-scenes]' : '[data-next-scene]').click()
  }
  await expect(stage).toBeHidden()
  await expect(q('.parade-reply,[data-scene-hover]')).toHaveCount(0)
  await choose('trio')
  await expect(stage).toHaveAttribute('data-companion', /wind-gust/)
  const before = await count()
  const santa = await find({ actor: 'santa' })
  await tap(santa.x, santa.y)
  expect((await waitReply(before)).actor).toBe('santa')
  const bunny = await find({ actor: 'rabbit' })
  await tap(bunny.x, bunny.y)
  expect((await waitReply(before + 1)).actor).toBe('rabbit')
  // Zoom and pan through the wind. Neither the swipe nor a mouse drag
  // which comes back to the same point should create a new gust.
  await view.press('+')
  await expect(view).toHaveAttribute('data-detail')
  await page.waitForTimeout(230)
  const point = await find({ actor: 'wind' })
  await page.mouse.move(point.x, point.y)
  await page.mouse.down()
  await page.mouse.move(point.x + 45, point.y - 29, { steps: 4 })
  await page.mouse.move(point.x, point.y, { steps: 4 })
  await page.mouse.up()
  expect(await count()).toBe(before + 2)
  await page.waitForTimeout(200)
  const destination = await find({ actor: 'wind' })
  await tap(destination.x, destination.y)
  expect((await waitReply(before + 2)).actor).toBe('wind')
  await view.press('0')
  await page.keyboard.press('Escape')
  await expect(stage).toBeHidden()
  await expect(q('.parade-reply,[data-scene-hover]')).toHaveCount(0)

  // A zoomed tree's rectangular surface covers a lot of empty sky. Reach
  // the wind through a transparent corner, clear of the HUD and needles.
  await choose('wind-gust')
  await expect(stage).toHaveAttribute('data-scene', 'wind-gust')
  if (!touch) {
    // The rabbit enters behind these two banks. A tap on an opaque bush
    // should not call through to a passing actor or the ambient wind.
    const n = await count()
    // Read the real rendered silhouette independently of the hit buffer.
    // Avoid HUD controls, which can move after a locale or layout change.
    const corners = await stage.evaluate(async (stage) => {
      const url = getComputedStyle(stage).maskImage.match(/^url\(["']?(blob:[^"')]+)["']?\)$/)?.[1]
      if (!url) throw Error('Missing 3D foreground')
      const image = new Image()
      image.src = url
      await image.decode()
      const box = stage.getBoundingClientRect()
      const w = Math.round(box.width),
        h = Math.round(box.height)
      const context = new OffscreenCanvas(w, h).getContext('2d')
      context.drawImage(image, 0, 0, w, h)
      const { data } = context.getImageData(0, 0, w, h)
      return [false, true].map((right) => {
        for (let v = Math.floor(h * 0.55); v < h - 9; v += 2)
          for (let k = 9; k < w * 0.3; k += 2) {
            const u = right ? w - k : k
            if (
              ![-3, 0, 3].every((dx) =>
                [-3, 0, 3].every((dy) => data[((v + dy) * w + u + dx) * 4 + 3] < 8),
              )
            )
              continue
            const x = Math.round(box.left + u),
              y = Math.round(box.top + v)
            if (document.elementFromPoint(x, y)?.matches('.village,.game,.view')) return [x, y]
          }
        throw Error('No visible branch on the ' + (right ? 'right' : 'left') + ' bank')
      })
    })
    for (const [x, y] of corners) {
      await tap(x, y)
      expect(await count()).toBe(n)
    }
  }
  await view.press('+')
  await expect(view).toHaveAttribute('data-detail')
  await expect(view).not.toHaveAttribute('data-camera')
  const clear = await view.evaluate((view) => {
    const plant = view.querySelector('.plant')
    const area = view.getBoundingClientRect()
    const tree = plant.getBoundingClientRect()
    for (
      let y = Math.ceil(Math.max(tree.top, area.top)) + 12;
      y < Math.min(tree.bottom, area.bottom) - 12;
      y += 12
    )
      for (
        let x = Math.ceil(Math.max(area.left, tree.left)) + 14;
        x < Math.min(area.right, tree.right) - 12;
        x += 12
      )
        if (document.elementFromPoint(x, y) === plant && plant.coversScene?.(x, y) === false)
          return { x, y }
  })
  expect(clear).toBeTruthy()
  const gust = await count()
  await tap(clear.x, clear.y)
  expect((await waitReply(gust)).actor).toBe('wind')
  const response = await q('.parade-reply').first().boundingBox()
  expect(response.width).toBeCloseTo(27, 1)
  await view.press('0')
  await page.keyboard.press('Escape')
  await expect(stage).toBeHidden()
  // A rear lamp is still a real button. Click through its transparent hit
  // rectangle only when a passing keeper is actually in front of it.
  if (!touch) {
    await q('.tree-tabs button').first().click()
    await page.setViewportSize({ width: 1216, height: 748 })
    await expect(q('.clearing-open')).toBeEnabled()
    for (let attempt = 0; attempt < 4; attempt++) {
      await choose('keeper-tea')
      await expect(stage).toHaveAttribute('data-scene', 'keeper-tea', { timeout: 14000 })
      if ((await stage.getAttribute('data-side')) === 'right') break
      await page.keyboard.press('Escape')
      await expect(stage).toBeHidden()
    }
    await expect(stage).toHaveAttribute('data-side', 'right')
    await view.press('+')
    await expect(view).toHaveAttribute('data-detail')
    await expect(view).not.toHaveAttribute('data-camera')
    const keeper = await page.waitForFunction(
      () => {
        const model = document.querySelector(
          '.parade canvas[data-model=keeper],.parade [data-actor=keeper]',
        )
        if (!model) return
        const box = (model.closest('.sprite-track') ?? model).getBoundingClientRect()
        const x = box.x + box.width / 2
        for (const row of [0.5, 0.44, 0.6, 0.36, 0.69, 0.28]) {
          const y = box.y + box.height * row
          if (
            document.elementFromPoint(x, y)?.matches('.clearing-open') &&
            document.elementFromPoint(x - 8, y)?.matches('.clearing-open')
          )
            return { x, y }
        }
      },
      null,
      { timeout: 8500 },
    )
    const point = await keeper.jsonValue()
    const n = await count()
    await tap(point.x, point.y)
    expect((await waitReply(n)).actor).toBe('keeper')
    await expect(q('.modal-lantern')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(stage).toBeHidden()
    await view.press('0')
    await expect(view).not.toHaveAttribute('data-camera')
    await q('.clearing-open').click()
    await expect(q('.modal-lantern')).toBeVisible()
  }
  return count()
}
try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  for (const touch of process.argv.includes('--mobile')
    ? [true]
    : process.argv.includes('--desktop')
      ? [false]
      : [false, true]) {
    const viewport = touch ? { width: 390, height: 844 } : { width: 1366, height: 768 }
    const page = await browser.newPage({
      viewport,
      hasTouch: touch,
      isMobile: touch,
      serviceWorkers: 'block',
      reducedMotion: 'no-preference',
    })
    page.on('pageerror', (err) => {
      errors.push(err.message)
      console.log('Page error', err.message)
    })
    page.setDefaultTimeout(7500)
    await page.route('**/*', (r) =>
      new URL(r.request().url()).origin === url ? r.continue() : r.abort(),
    )
    await page.addInitScript(probe, fallback)
    await page.goto(url)
    const total = await exercise(page, touch)
    console.log(
      viewport.width,
      scenes.length,
      'acts,',
      total,
      'reactions, porcelain, mute, camera and trio passed',
    )
    await page.close()
  }
  expect(errors).toEqual([])
} finally {
  await browser.close()
  await app.close()
}
