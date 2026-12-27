// Against dist. One pearl travels up in the editor and back down on the live tree.
import crypto from 'node:crypto'
import { once } from 'node:events'
import { syncBuiltinESMExports } from 'node:module'
import { mock } from 'node:test'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { launchGraphics } from './graphics-browser.mjs'
import { pinchTree } from './camera-gestures.mjs'

const browser = await launchGraphics({ args: ['--mute-audio'] })
const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
const { store } = app
const slot = 108
const pattern = { turns: 2, phase: 0, sag: 30, pins: [{ slot, x: 50, y: 73 }] }

// Use the same seed and crown as the strand contact scenario. Only the
// synchronous creation of this one player has deterministic random picks.
function fixture() {
  const pick = mock.method(crypto, 'randomInt', (min, max) => (max == null ? 0 : min))
  syncBuiltinESMExports()
  try {
    return store.login().result
  } finally {
    pick.mock.restore()
    syncBuiltinESMExports()
  }
}

const { id, token } = fixture()
const owner = () => store.me(id)
const act = (action) => store.act(id, action)

async function exercise(url, editor) {
  const before = owner()
  const page = await browser.newPage({
    viewport: editor ? { width: 1152, height: 720 } : { width: 390, height: 844 },
    hasTouch: !editor,
    isMobile: !editor,
    reducedMotion: editor ? 'reduce' : 'no-preference',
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
  const view = page.locator('.view[data-view=my]')
  const plant = view.locator('.plant')
  const canvas = plant.locator('.winter-fir canvas')
  const anchor = plant.locator('.tinsel-anchor[data-fixed][data-slot="' + slot + '"]')
  const panel = page.locator('.tinsel-editor')
  const position = async () => Number(await view.getAttribute('data-page'))
  const knot = () =>
    canvas.evaluate((el, i) => {
      const p = el.tinselPath?.[i]
      return p?.front && { x: 50 + p.x / 0.8, y: 100 - p.y }
    }, slot)
  async function ready() {
    await expect(canvas).toHaveAttribute('data-tinsel-key', 'pearl')
    await expect(canvas).toHaveAttribute('data-tinsel-fitted', String(before.height))
    await expect(canvas).not.toHaveAttribute('data-tinsel-physics')
  }
  async function fitted(pin) {
    await expect
      .poll(async () => {
        const p = await knot()
        return p ? Math.hypot(p.x - pin.x, p.y - pin.y) : Infinity
      })
      .toBeLessThan(0.1)
  }

  await page.goto(url)
  await ready()
  if (editor) {
    // The branch already in focus should survive opening the tools, and
    // resetting the editor must not overwrite the regular field's camera.
    await view.press('+')
    await view.press('PageDown')
    const original = await plant.boundingBox()
    await page.locator('.growth').click()
    await page.locator('.modal-tree .tinsel-open').click()
    await expect(anchor).toBeInViewport()
    await expect(view).toHaveAttribute('data-detail')
    await view.press('0')
    await expect(view).not.toHaveAttribute('data-detail')
    await page.locator('.tinsel-cancel').click()
    await expect.poll(() => plant.boundingBox()).toEqual(original)
    await view.press('0')
    await page.locator('.growth').click()
    await page.locator('.modal-tree .tinsel-open').click()
    await expect(anchor).toBeVisible()
    await view.hover()
    for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -240)
  } else {
    await fitted(before.tinsel.pins[0])
    await pinchTree(page)
  }
  const box = await view.boundingBox()
  const scale = async () => (await plant.boundingBox()).height / box.height
  await expect(view).toHaveAttribute('data-detail')
  await expect.poll(scale).toBeCloseTo(1.68, 2)
  const start = editor ? 0 : 1
  const touch = !editor && (await page.context().newCDPSession(page))
  const send = (type, ...touchPoints) => touch.send('Input.dispatchTouchEvent', { type, touchPoints })
  const move = (x, y) => (touch ? send('touchMove', { id: 1, x, y }) : page.mouse.move(x, y))
  const release = () => (touch ? send('touchEnd') : page.mouse.up())
  const startKnot = await knot()
  await plant.evaluate((root) => {
    root.clicks = 0
    root.addEventListener('click', () => root.clicks++, true)
    root.addEventListener('pointerdown', (e) => (root.dragId = e.pointerId), true)
  })
  async function begin() {
    await view.press(editor ? 'PageDown' : 'PageUp')
    await expect(view).toHaveAttribute('data-page', String(start))
    await expect
      .poll(async () => {
        const field = await plant.boundingBox()
        return (
          Math.abs(editor ? box.y + box.height - field.y - field.height : field.y - box.y) / box.height
        )
      })
      .toBeLessThan(0.04)
    const field = await plant.boundingBox()
    const x = field.x + (field.width * startKnot.x) / 100
    const y = field.y + (field.height * startKnot.y) / 100
    if (touch) await send('touchStart', { id: 1, x, y })
    else {
      await page.mouse.move(x, y)
      await page.mouse.down()
    }
    await expect(plant).toHaveAttribute('data-holding', '')
    if (editor) await expect(anchor).toHaveAttribute('data-pulling')
    await expect(page.locator('.duck-tip:visible')).toHaveCount(0)
    await move(box.x + box.width / 2, box.y + box.height * (editor ? 0.03 : 0.97))
  }
  async function settled() {
    await expect(plant).not.toHaveAttribute('data-holding')
    await expect(plant.locator('[data-pulling],.tinsel-guide,.tinsel-hook[data-match]')).toHaveCount(0)
    await expect(panel).toHaveCount(editor ? 1 : 0)
    expect(await plant.evaluate((root) => root.clicks)).toBe(0)
    expect(errors).toEqual([])
  }

  // Interrupt a partial pan, keep the same zoom and pick the original knot again.
  await begin()
  await expect
    .poll(async () => Math.abs((await position()) - start), { intervals: [20] })
    .toBeGreaterThan(0.1)
  if (touch) await send('touchCancel')
  else {
    await page.keyboard.press('Escape')
    await release()
  }
  await settled()
  const stopped = await position()
  expect(Math.abs(stopped - start)).toBeLessThan(0.9)
  await page.waitForTimeout(250)
  expect(Math.abs((await position()) - stopped)).toBeLessThan(0.025)
  expect(await scale()).toBeCloseTo(1.68, 2)
  await fitted(startKnot)
  expect(owner().tinsel).toEqual(before.tinsel)
  expect(sent).toEqual([])

  // No pointer events between the first edge move and reaching the far tier.
  await begin()
  const journey = await plant.evaluate(async (root, up) => {
    const frame = root.parentElement
    const time = performance.now()
    const initial = root.getBoundingClientRect().top
    let last = initial,
      steps = 0
    while (performance.now() - time < 3000) {
      await new Promise(requestAnimationFrame)
      if (!root.hasPointerCapture(root.dragId)) throw Error('Lost strand capture')
      const y = root.getBoundingClientRect().top
      const delta = (y - last) * (up ? 1 : -1)
      if (delta < -1) throw Error('Camera reversed during a stationary hold')
      if (delta > 0.1) steps++
      last = y
      if (frame.dataset.page === (up ? '1' : '0')) break
    }
    return { steps, elapsed: Math.round(performance.now() - time), travel: Math.abs(last - initial) }
  }, editor)
  await expect(view).toHaveAttribute('data-page', String(1 - start))
  expect(journey.steps).toBeGreaterThan(5)
  expect(journey.travel).toBeGreaterThan(box.height * 0.55)
  expect(journey.elapsed).toBeGreaterThan(350)
  expect(journey.elapsed).toBeLessThan(2500)
  const targetY = editor ? 24 : 76
  const field = await plant.boundingBox()
  await move(field.x + field.width / 2, field.y + (field.height * targetY) / 100)
  const match = plant.locator((editor ? '.tinsel-hook' : '.tinsel-guide') + '[data-match]')
  await expect(match).toBeInViewport()
  const pin = {
    slot,
    ...(await match.evaluate((el) => ({ x: parseFloat(el.style.left), y: parseFloat(el.style.top) }))),
  }
  expect(Math.hypot((pin.x - 50) * 0.8, pin.y - targetY)).toBeLessThan(7)
  expect(Math.abs(startKnot.y - pin.y)).toBeGreaterThan(35)
  await fitted(pin)
  expect(sent).toEqual([])
  await release()
  await settled()
  if (editor) {
    await expect(anchor).toBeInViewport()
    await fitted(pin)
    expect(owner().tinsel).toEqual(before.tinsel)
    expect(sent).toEqual([])
    await page.locator('.tinsel-save').click()
    await expect(panel).toHaveCount(0)
    await expect(view).not.toHaveAttribute('data-detail')
  }
  const saved = { ...before.tinsel, pins: [pin] }
  await expect.poll(() => owner().tinsel).toEqual(saved)
  await ready()
  await fitted(pin)
  expect(owner().items).toEqual(before.items)
  if (touch) await touch.detach()
  await page.reload()
  await ready()
  await fitted(pin)
  expect(owner().tinsel).toEqual(saved)
  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({ type: 'tinsel', ...saved })
  expect(errors).toEqual([])
  console.log(editor ? 'Mouse editor to tip' : 'Touch field to base', journey, pin)
  await page.close()
}

try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  store.reward(id, 10000)
  for (let h = owner().height; h < 880; h += 10) {
    act({ type: 'buy', key: 'food' })
    act({ type: 'feed' })
  }
  act({ type: 'buyTinsel', key: 'pearl' })
  act({ type: 'tinsel', key: 'pearl', ...pattern })
  await exercise(url, true)
  await exercise(url, false)
} finally {
  await browser.close()
  await app.close()
}
