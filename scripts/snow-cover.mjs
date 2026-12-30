// After npm run build: node scripts/snow-cover.mjs [--capture]
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { expect } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import { pinchTree } from './camera-gestures.mjs'
import { createGameServer } from '../server/app.mjs'

const dir = process.argv.includes('--capture') && 'work/snow-cover/' + Date.now()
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
}
async function chooseWeather(page, touch, mode) {
  const press = (selector) => (touch ? page.locator(selector).tap() : page.locator(selector).click())
  if (touch) await press('.time-open')
  await press('.time-caption')
  await press('[data-weather-choice="' + mode + '"]')
  await expect(page.locator('canvas.valley')).toHaveAttribute('data-weather', mode)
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
  const snap = (suffix) => dir && page.screenshot({ path: dir + '/' + name + '-' + suffix + '.png' })
  const hit = (target) => (touch ? target.tap() : target.click())
  const cover = (key) => page.locator('.game').evaluate((game, key) => game.snowCover.level(key), key)
  const burst = (key) => page.locator('.snow-release[data-source="' + key + '"]')
  const press = async (target, key, other) => {
    await hit(target)
    await expect(burst(key)).toHaveCount(1, { timeout: 1400 })
    expect(await cover(key)).toBe(0)
    expect(await cover(other)).toBe(1)
    console.log(name, key, 'released')
  }

  await chooseWeather(page, touch, 'clear')
  await page.waitForTimeout(600)
  await snap('clear')
  await chooseWeather(page, touch, 'blizzard')
  await page.waitForTimeout(1550)
  expect(await cover('gramophone')).toBeGreaterThan(0)
  expect(await cover('gramophone')).toBeLessThan(0.5)
  await snap('start')
  await expect.poll(() => cover('fir:2'), { timeout: 19000 }).toBe(1)
  await page.waitForTimeout(260)
  await snap('full')
  await press(page.locator('.gramophone'), 'gramophone', 'lamp:ice')
  await expect(page.locator('.gramophone')).toHaveAttribute('aria-pressed', 'true')
  await page.waitForTimeout(160)
  await snap('cabinet')
  await hit(page.locator('.gramophone'))
  await press(page.locator(selectors.gift).nth(1), 'gift:1', 'gift:0')
  await press(page.locator(selectors.figure + '[data-figure="lamb"]'), 'figure:lamb', 'figure:frog')
  await snap('parcels')
  await press(page.locator('.clearing-open'), 'lamp:ice', 'lamp:berry')
  await expect(page.locator('.lamplight')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.lamplight')).toHaveCount(0)
  await page.waitForTimeout(350)
  const view = page.locator('.view')
  if (touch) await pinchTree(page, true, [28, 32, 36, 39])
  else {
    await page.mouse.move(viewport.width / 2, viewport.height / 2)
    await page.mouse.wheel(0, -195)
  }
  await expect(view).toHaveAttribute('data-detail')
  await expect(view).not.toHaveAttribute('data-camera')
  const plant = page.locator('.view .plant')
  const rect = await plant.boundingBox()
  const x = rect.x + rect.width * 0.51
  const y = rect.y + rect.height * 0.58
  if (touch) await page.touchscreen.tap(x, y)
  else await page.mouse.click(x, y)
  await expect(burst('fir')).toHaveCount(1, { timeout: 1700 })
  const origin = await burst('fir').evaluate((layer) => {
    const cloud = layer.lastElementChild
    const frames = cloud.getAnimations()[0].effect.getKeyframes()
    const offset = new DOMMatrix(frames[0].transform.split(')')[0] + ')')
    const box = layer.getBoundingClientRect()
    const scale = layer.closest('.game').fieldCamera.scale
    return { x: box.x + offset.m41 * scale, y: box.y + offset.m42 * scale }
  })
  expect(Math.hypot(origin.x - x, origin.y - y)).toBeLessThan(3)
  expect(await cover('fir:3')).toBe(0)
  expect(await cover('fir:0')).toBe(1)
  await page.waitForTimeout(230)
  await snap('bough')
  await page.waitForTimeout(1450)
  await expect(page.locator('.snow-release')).toHaveCount(0)
  expect(await cover('gramophone')).toBeGreaterThan(0)
  expect(await cover('gramophone')).toBeLessThan(1)
  await view.press('0')
  await expect(view).not.toHaveAttribute('data-detail')
  await expect(view).not.toHaveAttribute('data-camera')
  await chooseWeather(page, touch, 'clear')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await hit(page.locator(selectors.gift).first())
  expect(await cover('gift:0')).toBe(0)
  await expect(page.locator('.snow-release')).toHaveCount(0)
  await expect.poll(() => cover('fir:0'), { timeout: 11000 }).toBe(0)
  console.log(name, 'snow melted and prior weather left no bursts')
  expect(errors).toEqual([])
  await page.close()
}
try {
  if (dir) {
    await mkdir(dir, { recursive: true })
    console.log(dir)
  }
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  for (const touch of [false, true]) await test(url, touch)
} finally {
  await browser.close()
  await app.close()
}
