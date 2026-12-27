// Against dist. One held pointer must be enough to reach either end of a tall tree.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { growth } from '../src/tree/growth.js'
import { arrange } from '../src/tree/layout.js'
import { launchGraphics } from './graphics-browser.mjs'
import { pinchTree } from './camera-gestures.mjs'

const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
const browser = await launchGraphics({ args: ['--mute-audio'] })

function fixture() {
  const { store } = app
  const { id, token } = store.login().result
  const tree = () => store.me(id)
  const held = tree().items[0].id
  const item = () => tree().items.find((i) => i.id === held)
  store.reward(id, 10000)
  for (let h = tree().height; h < 880; h += 10) {
    store.act(id, { type: 'buy', key: 'food' })
    store.act(id, { type: 'feed' })
  }
  store.act(id, { type: 'place', id: held, shape: 'round', x: 0.5, y: 0.72 })
  return { token, tree, item }
}

async function exercise(url, mobile) {
  const { token, tree, item } = fixture()
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1152, height: 720 },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: 'no-preference',
  })
  const errors = [],
    sent = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('websocket', (ws) =>
    ws.on('framesent', ({ payload }) => {
      if (typeof payload === 'string' && /^42\d*\["act",/.test(payload))
        sent.push(JSON.parse(payload.slice(payload.indexOf('[')))[1])
    }),
  )
  page.setDefaultTimeout(7500)
  await page.context().addCookies([{ name: 'wlgtree', value: token, url, httpOnly: true }])
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === url ? r.continue() : r.abort()))
  await page.addInitScript(() => {
    localStorage.setItem('giftSound', 'off')
    localStorage.setItem('paradeMode', 'off')
  })
  await page.goto(url)
  const view = page.locator('.view[data-view=my]')
  const plant = view.locator('.plant')
  const ball = plant.locator('button.hanging[data-solid=round]')
  await expect(ball).toBeVisible()
  const horn = page.locator('.gramophone-body')
  const base = await horn.boundingBox()
  if (mobile) await pinchTree(page)
  else for (let i = 0; i < 4; i++) await view.press('+')
  const box = await view.boundingBox()
  const scale = async () => (await plant.boundingBox()).height / box.height
  await expect.poll(scale).toBeCloseTo(1.68, 2)
  const bottom = async () => {
    await view.press('PageDown')
    await expect(view).toHaveAttribute('data-page', '0')
    await expect
      .poll(async () => {
        const field = await plant.boundingBox()
        return (field.y + field.height - box.y) / box.height
      })
      .toBeCloseTo(0.983, 2)
  }
  await bottom()
  // A full close-up can crop the cabinet. It must remain on the same
  // patch of snow, and a player must be able to pan back to it.
  const panorama = page.locator('.village')
  const checkHorn = async () => {
    const ground = await panorama.boundingBox()
    const k = ground.width / page.viewportSize().width
    const cabinet = await horn.boundingBox()
    expect(cabinet.x).toBeCloseTo(ground.x + k * base.x, 0)
    expect(cabinet.y).toBeCloseTo(ground.y + k * base.y, 0)
    expect(cabinet.width).toBeCloseTo(k * base.width, 0)
  }
  await checkHorn()
  for (let i = 0; i < 6; i++) await view.press('ArrowLeft')
  await expect(horn).toBeInViewport({ ratio: 0.6 })
  await checkHorn()
  await bottom()
  const touch = mobile && (await page.context().newCDPSession(page))
  const send = (type, ...touchPoints) => touch.send('Input.dispatchTouchEvent', { type, touchPoints })
  const move = (x, y) => (touch ? send('touchMove', { id: 1, x, y }) : page.mouse.move(x, y))
  const release = () => (touch ? send('touchEnd') : page.mouse.up())
  const across = box.x + box.width / 2
  const edge = (up, inset = 0.03) => move(across, box.y + box.height * (up ? inset : 1 - inset))
  const position = async () => Number(await view.getAttribute('data-page'))
  await plant.evaluate((root) => {
    root.clicks = 0
    document.addEventListener('click', () => root.clicks++, true)
    root.addEventListener('pointerdown', (e) => (root.dragId = e.pointerId), true)
  })
  const begin = async () => {
    await expect(ball).toBeInViewport()
    const r = await ball.boundingBox()
    const grip = Math.floor(r.width * 0.27)
    const x = r.x + r.width / 2 + grip,
      y = r.y + r.height / 2
    if (touch) await send('touchStart', { x, y, id: 1 })
    else {
      await page.mouse.move(x, y)
      await page.mouse.down()
    }
    await expect(plant).toHaveAttribute('data-holding', '')
    return grip
  }
  const settled = async () => {
    await expect(
      page.locator('.drag-float,.view[data-dragging],.plant[data-holding],.game[data-modal]'),
    ).toHaveCount(0)
    await expect(plant).not.toHaveAttribute('data-steering')
    await expect(ball).toHaveCount(1)
    expect(await plant.evaluate((root) => root.clicks)).toBe(0)
    expect(errors).toEqual([])
  }
  const timing = []
  for (const up of [true, false]) {
    const before = item()
    const me = tree()
    const goal = arrange(me.items, me.height, before, growth(me)).nearest({
      x: 0.5,
      y: up ? 0.33 : 0.72,
    })
    const grip = await begin()
    await edge(up)
    // Sample actual layout on each paint, without injecting more pointer events.
    // A changed page number alone would miss lagging CSS and a drifting preview.
    const journey = await plant.evaluate(
      async (root, { up, grip }) => {
        const view = root.parentElement
        const frame = view.getBoundingClientRect()
        const x = frame.left + frame.width / 2 - grip
        const y = frame.top + frame.height * (up ? 0.03 : 0.97)
        const start = performance.now()
        let progress = 0,
          drift = 0,
          steps = 0
        while (performance.now() - start < 3000) {
          await new Promise(requestAnimationFrame)
          const preview =
            document.querySelector('.drag-float[data-visible]') || root.querySelector('.preview')
          if (!preview || !root.hasPointerCapture(root.dragId))
            throw Error('Lost glass or pointer capture')
          const field = root.getBoundingClientRect()
          const page =
            (field.bottom - frame.top - 0.983 * frame.height) / (field.height - 0.965 * frame.height)
          const next = up ? page : 1 - page
          if (next < progress - 0.005) throw Error('Unexpected camera reversal')
          if (next > progress + 0.001) steps++
          progress = next
          if (progress > 0.01) {
            const r = preview.getBoundingClientRect()
            drift = Math.max(drift, Math.hypot(r.left + r.width / 2 - x, r.top + r.height / 2 - y))
          }
          if (progress >= 0.998) break
        }
        return { progress, steps, drift, elapsed: Math.round(performance.now() - start) }
      },
      { up, grip },
    )
    expect(journey.progress, JSON.stringify(journey)).toBeGreaterThanOrEqual(0.998)
    expect(journey.steps).toBeGreaterThan(5)
    expect(journey.drift).toBeLessThan(3)
    expect(journey.elapsed).toBeGreaterThan(350)
    expect(journey.elapsed).toBeLessThan(2500)
    timing.push(journey.elapsed)
    expect(sent).toHaveLength(up ? 0 : 1)
    expect(item()).toEqual(before)
    const field = await plant.boundingBox()
    await move(field.x + field.width * goal.x + grip, field.y + field.height * goal.y)
    await expect(plant.locator('.preview[data-offered]')).toBeVisible()
    await release()
    await settled()
    const after = item()
    expect(after.shape).toBe('round')
    expect(Math.hypot(after.x - goal.x, after.y - goal.y)).toBeLessThan(0.02)
    expect(sent).toHaveLength(up ? 1 : 2)
    expect(sent.at(-1)).toMatchObject({ type: 'place', id: after.id })
    // Chromium and Node can project the same hook one floating point bit apart.
    expect(sent.at(-1).x).toBeCloseTo(after.x, 12)
    expect(sent.at(-1).y).toBeCloseTo(after.y, 12)
    expect(await scale()).toBeCloseTo(1.68, 2)
  }
  const before = tree().items
  const stable = async () => {
    const initial = await position()
    await page.waitForTimeout(300)
    expect(Math.abs((await position()) - initial)).toBeLessThan(0.025)
  }
  for (const cancel of [false, true]) {
    await bottom()
    await begin()
    if (!cancel) {
      await edge(true, 0.19)
      await stable()
      expect(await position()).toBeCloseTo(0, 3)
    }
    await edge(true, cancel ? 0.03 : 0.09)
    await expect.poll(position, { intervals: [20] }).toBeGreaterThan(0.12)
    await expect(plant).toHaveAttribute('data-steering', '')
    if (cancel) {
      if (touch) await send('touchCancel')
      else {
        await page.keyboard.press('Escape')
        await release()
      }
    } else {
      await move(across, box.y + box.height / 2)
      await expect(page.locator('.drag-float[data-visible]')).toHaveCount(0)
      await stable()
      const paused = await position()
      expect(paused).toBeLessThan(0.75)
      await edge(true)
      await expect.poll(position, { intervals: [20] }).toBeGreaterThan(paused + 0.1)
      const menu = await page.locator('.top .identity > button').first().boundingBox()
      await move(menu.x + menu.width / 2, menu.y + menu.height / 2)
      await expect(page.locator('.drag-float[data-visible][data-cancel]')).toBeVisible()
      await stable()
      await release()
    }
    await settled()
    expect(await position()).toBeLessThan(0.9)
    await stable()
    expect(tree().items).toEqual(before)
    expect(sent).toHaveLength(2)
  }
  if (touch) {
    // At full scale on a phone the canopy is wider than the screen. Pan
    // both ways, then bring in a second finger without releasing the first.
    await bottom()
    await begin()
    const mid = box.y + box.height * 0.52
    const left = box.x + box.width * 0.035,
      right = box.x + box.width * 0.965
    const middle = (await plant.boundingBox()).x
    const map = page.locator('.village')
    const initial = (await map.boundingBox()).x
    await move(right, mid)
    await expect.poll(async () => (await plant.boundingBox()).x).toBeLessThan(middle - 60)
    expect((await map.boundingBox()).x).toBeLessThan(initial)
    await move(left, mid)
    await expect.poll(async () => (await plant.boundingBox()).x).toBeGreaterThan(middle + 45)
    expect((await map.boundingBox()).x).toBeGreaterThan(initial)
    await expect(plant).toHaveAttribute('data-holding', '')
    const first = { id: 1, x: left, y: mid }
    await send('touchStart', first, { id: 2, x: right, y: mid })
    await send('touchMove', first, { id: 2, x: right - 90, y: mid })
    await release()
    await settled()
    await expect.poll(scale).toBeLessThan(1.45)
    const stop = await plant.boundingBox()
    await stable()
    expect(await plant.boundingBox()).toEqual(stop)
    expect(tree().items).toEqual(before)
    expect(sent).toHaveLength(2)
    await touch.detach()
  }
  await page.close()
  console.log(mobile ? 'Touch' : 'Mouse', 'up/down in ms', timing)
}

try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  await exercise(url, true)
  await exercise(url, false)
} finally {
  await browser.close()
  await app.close()
}
