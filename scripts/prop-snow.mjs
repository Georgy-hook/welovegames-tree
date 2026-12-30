// Run node scripts/prop-snow.mjs after npm run build. All images are exact crops of live browser frames.
import { once } from 'node:events'
import { mkdir, writeFile } from 'node:fs/promises'
import { expect } from '@playwright/test'
import sharp from 'sharp'
import { launchGraphics } from './graphics-browser.mjs'
import { pinchTree } from './camera-gestures.mjs'
import { createGameServer } from '../server/app.mjs'

const dir = 'work/prop-snow/' + Date.now()
const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
// Fix the canopy and wrapping seed so the same snow is sampled in every run.
const me = app.store.me
app.store.me = (...args) => ({
  ...me(...args),
  species: 'fir',
  seed: 7,
  crown: 'pagoda',
  color: 'green',
})
const browser = await launchGraphics({ args: ['--mute-audio'] })
const selectors = {
  figure: '.figure-field button[data-figure]',
  cabinet: '.gramophone-body[data-render="3d"]',
  gift: '.view .present-target',
  lantern: '.clearing-post',
}
const trail = (page) => page.evaluate(() => document.querySelector('.game').snowBed.trail)
const contacts = (page) => page.evaluate(() => document.querySelector('.game').snowBed?.contacts() ?? [])

async function bases(page) {
  return page.evaluate((selectors) => {
    const map = document.querySelector('.village').getBoundingClientRect()
    const scale = map.width / innerWidth
    return Object.entries(selectors).flatMap(([kind, selector]) =>
      [...document.querySelectorAll(selector)].map((e) => {
        const r = e.getBoundingClientRect()
        return {
          kind,
          x: (r.x + r.width / 2 - map.x) / scale,
          y: (r.bottom - map.y) / scale,
          width: r.width / scale,
          height: r.height / scale,
        }
      }),
    )
  }, selectors)
}

async function verify(page) {
  // Compare projected contacts against the visible models.
  const boxes = await bases(page)
  const all = await contacts(page)
  for (const kind of Object.keys(selectors)) {
    const props = boxes.filter((b) => b.kind === kind)
    const points = all.filter((p) => p.kind === kind)
    expect(props.length, kind).toBeGreaterThan(0)
    if (kind === 'cabinet') {
      // The camera looks down on the plinth. The rear right foot meets
      // the snow at 77% of the frame height, well above the near edge.
      // Compare all four bases to the projected GLB / snow-plane cuts.
      const [box] = props
      const feet = points.filter((p) => p.width < box.width * 0.2)
      expect(points.length).toBe(5)
      expect(feet.length).toBe(4)
      for (const [u, v] of [
        [0.24, 0.806],
        [0.708, 0.77],
        [0.303, 0.938],
        [0.771, 0.902],
      ]) {
        const x = box.x + (u - 0.5) * box.width,
          y = box.y + (v - 1) * box.height
        const error = Math.min(...feet.map((p) => Math.hypot(p.x - x, p.y - y)))
        expect(error, 'cabinet foot').toBeLessThan(box.height * 0.012 + 0.45)
      }
      const plinth = points.find((p) => p.width > box.width * 0.2)
      expect(Math.abs(plinth.x - box.x)).toBeLessThan(box.width * 0.03)
      expect(Math.abs(plinth.y - box.y + box.height * 0.1)).toBeLessThan(box.height * 0.03)
      continue
    }
    expect(points.length, kind).toBe(props.length)
    for (const point of points) {
      expect(point.width).toBeGreaterThan(0)
      expect(point.depth).toBeGreaterThan(0)
      const match = props.find(
        ({ x, y, width, height }) =>
          Math.abs(x - point.x) < width * 0.36 + 2 && Math.abs(y - point.y) < height * 0.2 + 3,
      )
      expect(
        match,
        kind + ' misplaced at ' + Math.round(point.x) + ',' + Math.round(point.y),
      ).toBeDefined()
      props.splice(props.indexOf(match), 1)
    }
  }
  return all.sort((a, b) => a.kind.localeCompare(b.kind) || a.x - b.x)
}

function clip(boxes) {
  const x = Math.max(0, Math.floor(Math.min(...boxes.map((b) => b.x)) - 8))
  const y = Math.floor(Math.min(...boxes.map((b) => b.y)) - 8)
  const width = Math.ceil(Math.max(...boxes.map((b) => b.x + b.width)) + 8) - x
  const height = Math.ceil(Math.max(...boxes.map((b) => b.y + b.height)) + 12) - y
  return { x, y, width, height }
}

// Pack unequal crops edge to edge, without extending either scene.
async function pack(a, b, across) {
  const offset = across ? { left: a.info.width, top: 0 } : { left: 0, top: a.info.height }
  return sharp(a.data)
    .extend({ right: across ? b.info.width : 0, bottom: across ? 0 : b.info.height })
    .composite([{ input: b.data, ...offset }])
    .png()
    .toBuffer({ resolveWithObject: true })
}

async function supports(page, name) {
  const frame = await page.screenshot()
  const crop = async (selector) => {
    const rects = await page
      .locator(selector)
      .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()))
    const { x, y, width, height } = clip(rects)
    const { width: w, height: h } = page.viewportSize()
    return sharp(frame).extract({
      left: 2 * x,
      top: 2 * y,
      width: 2 * Math.min(width, w - x),
      height: 2 * Math.min(height, h - y),
    })
  }
  const lamp = await crop(selectors.lantern)
  const horn = await crop(selectors.cabinet)
  const props = await crop(selectors.figure + ',' + selectors.gift)
  const [left, right] = await Promise.all(
    [horn, lamp].map((p) => p.resize({ height: 230 }).png().toBuffer({ resolveWithObject: true })),
  )
  const top = await pack(left, right, true)
  const bottom = await props
    .resize({ width: top.info.width })
    .png()
    .toBuffer({ resolveWithObject: true })
  const result = await pack(top, bottom, false)
  await writeFile(dir + '/' + name + '-bases.png', result.data)
}

async function chooseWeather(page, touch, mode) {
  const press = (selector) => (touch ? page.locator(selector).tap() : page.locator(selector).click())
  if (touch) await press('.time-open')
  await press('.time-caption')
  await press('[data-weather-choice="' + mode + '"]')
  await expect(page.locator('canvas.valley')).toHaveAttribute('data-weather', mode)
}

async function drag(page, touch, name) {
  const button = page.locator(selectors.figure + '[data-figure=lamb]')
  const box = await button.boundingBox()
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2
  const session = touch && (await page.context().newCDPSession(page))
  const send = (type, ...touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints })
  const start = async (x, y) => {
    if (touch) return send('touchStart', { x, y, id: 1 })
    await page.mouse.move(x, y)
    await page.mouse.down()
  }
  const move = (x, y) => (touch ? send('touchMove', { x, y, id: 1 }) : page.mouse.move(x, y))
  try {
    await start(x, y)
    await move(x + 19, y)
    await move(x + 56, y)
    await expect(button).toHaveAttribute('data-rotating')
    expect(await trail(page)).toBe(0)
    if (touch) await send('touchCancel')
    else {
      await page.keyboard.press('Escape')
      await page.mouse.up()
    }
    await expect(button).not.toHaveAttribute('data-rotating')
    expect(await trail(page)).toBe(0)
    await start(x, y)
    await expect(button).toHaveAttribute('data-holding')
    await move(x, y - 16)
    for (let i = 1; i <= 12; i++) {
      await move(x - ((touch ? 58 : 177) * i) / 12, y - 16 - i * 3)
      await page.waitForTimeout(22)
    }
    const end = await button.boundingBox()
    expect(Math.hypot(box.x - end.x, box.y - end.y)).toBeGreaterThan(25)
    await expect.poll(() => trail(page)).toBeGreaterThan(1)
    await verify(page)
    const peak = await trail(page)
    const bounds = clip([box, end])
    const snapshot = () => page.screenshot({ clip: bounds })
    if (touch) await send('touchEnd')
    else await page.mouse.up()
    const released = performance.now()
    await expect(page.locator('.figure-tools')).toHaveAttribute('aria-busy', 'false')
    expect(await trail(page)).toBeGreaterThan(0)
    if (touch) await page.touchscreen.tap(x, y)
    else await page.mouse.click(x, y)
    await expect(page.locator('.figure-tools')).toHaveCount(0)
    await page.waitForTimeout(280)
    const placed = await snapshot()
    await verify(page)
    // Let the same groove age well beyond the old fixed lifetime. A change
    // in the weather must accelerate filling without clearing it on the spot.
    await page.waitForTimeout(Math.max(0, 5000 - (performance.now() - released)))
    const settling = await snapshot()
    expect(await trail(page), 'still visible in clear weather').toBeGreaterThan(0)
    const clearMs = Math.round(performance.now() - released)
    await chooseWeather(page, touch, 'blizzard')
    const switched = performance.now()
    await page.waitForTimeout(120)
    expect(await trail(page), 'survives the weather switch').toBeGreaterThan(0)
    const storm = await snapshot()
    // Five seconds of clear weather have already filled over 40% of the
    // groove. Restarting a fresh 1.8 s lifetime here would miss this window.
    await expect.poll(() => trail(page), { timeout: 1300, intervals: [75] }).toBe(0)
    const blizzardMs = Math.round(performance.now() - switched)
    const buried = await snapshot()
    // Return to the original light for pixel comparisons. A buried groove
    // must not reappear when the sky clears.
    await chooseWeather(page, touch, 'clear')
    await page.waitForTimeout(600)
    const clear = await snapshot()
    expect(await trail(page)).toBe(0)
    await verify(page)
    // Compare the middle of the path, clear of the model, editor and previous foot.
    // Submitted geometry can be occluded by an opaque background or a stale canvas.
    const midX = Math.floor((box.x + end.x + box.width) / 2 - bounds.x)
    const midY = Math.floor((box.y + end.y) / 2 + box.height - bounds.y - 8)
    const patch = { left: 2 * midX - 16, top: 2 * midY - 22, width: 32, height: 44 }
    const pixels = (frame) => sharp(frame).extract(patch).greyscale().raw().toBuffer()
    const [cut, aged, snow, blowing, covered] = await Promise.all(
      [placed, settling, clear, storm, buried].map(pixels),
    )
    // The groove occupies a minority of this patch. Subtract the median
    // change in illumination to exclude the glow of the lamps at night.
    const contrast = (frame, base) => {
      const delta = Array.from(base, (v, i) => v - frame[i]).sort((a, b) => a - b)
      const ambient = delta[Math.floor(delta.length / 2)]
      return delta.map((v) => Math.max(0, v - ambient - 2))
    }
    const fresh = contrast(cut, snow)
    const relief = fresh.filter((v) => v >= 2).length
    expect(relief, 'visible furrow').toBeGreaterThan(snow.length * 0.04)
    const sum = (values) => values.reduce((a, b) => a + b, 0)
    const remaining = sum(contrast(aged, snow)) / sum(fresh)
    expect(remaining, 'partly filled groove still visible').toBeGreaterThan(0.1)
    expect(remaining, 'groove gradually softens').toBeLessThan(0.9)
    expect(sum(contrast(blowing, covered)), 'still visible in the storm').toBeGreaterThan(
      sum(fresh) * 0.04,
    )
    await sharp([placed, settling, storm, buried], { join: { across: 2 } }).toFile(
      dir + '/' + name + '-trail.png',
    )
    console.log(name, { peak, relief, remaining, clearMs, blizzardMs })
    // The local trail must disappear immediately on another tree.
    const u = end.x + end.width / 2,
      v = end.y + end.height / 2
    await start(u, v)
    await expect(button).toHaveAttribute('data-holding')
    await move(u, v + 16)
    await move(u + 30, v + 35)
    if (touch) await send('touchEnd')
    else await page.mouse.up()
    await expect(page.locator('.figure-tools')).toHaveAttribute('aria-busy', 'false')
    await expect.poll(() => trail(page)).toBeGreaterThan(0)
    // A quick slide used to swallow the following tap on Chromium.
    const world = page.locator('.tree-tabs button').nth(1)
    if (touch) {
      await page.waitForTimeout(300)
      await world.tap()
    } else await world.click()
    await expect(page.locator(selectors.figure)).toHaveCount(5)
    await expect.poll(() => trail(page), { timeout: 1000 }).toBe(0)
    await expect
      .poll(async () => (await contacts(page)).filter((p) => p.kind === 'figure').length)
      .toBe(5)
  } finally {
    if (session) await session.detach()
  }
}

async function test(url, touch) {
  const name = touch ? 'mobile-night' : 'desktop-day'
  const viewport = touch ? { width: 390, height: 844 } : { width: 1366, height: 768 }
  const { store } = app
  const { id, token } = store.login().result
  store.reward(id, 2860)
  for (let i = 0; i < 32; i++) {
    if (i >= 3) store.act(id, { type: 'buy', key: 'food' })
    store.act(id, { type: 'feed' })
  }
  store.act(id, { type: 'kindle', key: 'berry', before: 0 })
  for (const fig of ['lamb', 'frog']) store.act(id, { type: 'figurine', id: fig, visible: true })
  const page = await browser.newPage({
    viewport,
    isMobile: touch,
    hasTouch: touch,
    deviceScaleFactor: 2,
    reducedMotion: 'no-preference',
    serviceWorkers: 'block',
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (msg) => {
    if (/Snow contacts use the fallback|WebGL: INVALID|CONTEXT_LOST_WEBGL/.test(msg.text()))
      errors.push(msg.text())
  })
  await page.context().addCookies([{ url, name: 'wlgtree', value: token }])
  await page.addInitScript(
    ({ id, touch }) => {
      localStorage.setItem('lang', 'ru')
      localStorage.setItem('guide-' + id, '1')
      localStorage.setItem('motion', 'on')
      localStorage.setItem('paradeMode', 'off')
      localStorage.setItem('valley-time', 'manual:' + (touch ? 0 : 720))
    },
    { id, touch },
  )
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === url ? r.continue() : r.abort()))
  await page.goto(url)
  await page.locator('.view .winter-fir[data-presents=solid]').waitFor()
  await page.locator('canvas.valley[data-ready]').waitFor()
  await page.locator(selectors.cabinet).waitFor()
  await expect(page.locator(selectors.figure)).toHaveCount(2)
  await chooseWeather(page, touch, 'clear')
  await page.waitForTimeout(600)
  // Four gramophone feet and the plinth, three lanterns, three parcels, two figures.
  await expect.poll(async () => (await contacts(page)).length).toBe(13)
  const before = await verify(page)
  await supports(page, name)
  if (touch) await pinchTree(page)
  else {
    await page.mouse.move(viewport.width / 2, viewport.height / 2)
    await page.mouse.wheel(0, -240)
  }
  const view = page.locator('.view')
  await expect(view).toHaveAttribute('data-detail')
  await expect(view).not.toHaveAttribute('data-camera')
  expect(await trail(page)).toBe(0)
  await verify(page)
  if (touch) {
    await view.press('0')
    await expect(view).not.toHaveAttribute('data-detail')
  } else {
    await view.press('PageDown')
    await expect(view).toHaveAttribute('data-page', '0')
  }
  await expect(view).not.toHaveAttribute('data-camera')
  const after = await verify(page)
  expect(after.length).toBe(before.length)
  for (const [i, p] of after.entries())
    expect(Math.hypot(p.x - before[i].x, p.y - before[i].y), p.kind).toBeLessThan(2)
  expect(await trail(page)).toBe(0)
  await drag(page, touch, name)
  await expect.poll(() => store.me(id).figurePoses?.lamb?.x).toBeDefined()
  expect(errors).toEqual([])
  await page.close()
}

try {
  await mkdir(dir, { recursive: true })
  console.log(dir)
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  for (const touch of [false, true]) await test(url, touch)
} finally {
  await browser.close()
  await app.close()
}
