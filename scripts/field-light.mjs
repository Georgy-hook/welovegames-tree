// Run node scripts/field-light.mjs after npm run build. In-memory players and samples only.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import sharp from 'sharp'
import { createGameServer } from '../server/app.mjs'
import { pinchTree } from './camera-gestures.mjs'
import { launchGraphics } from './graphics-browser.mjs'
import { joinSpectators } from './spectators.mjs'

// Measure actual coverage on the snow, independent of the canvas padding,
// resolution and camera scale.
function projection(canvas) {
  const { width, height } = canvas
  const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data
  let weight = 0,
    x = 0,
    y = 0
  for (let i = 0; i < width * height; i++) {
    const alpha = pixels[i * 4 + 3]
    weight += alpha
    x += alpha * ((i % width) + 0.5)
    y += alpha * (Math.floor(i / width) + 0.5)
  }
  if (!weight) throw new Error('Empty shadow on the snow')
  const rect = canvas.getBoundingClientRect()
  const tree = document.querySelector('.plant').getBoundingClientRect()
  return {
    x: (rect.left + (rect.width * x) / weight / width - tree.left - tree.width / 2) / tree.height,
    y: (rect.top + (rect.height * y) / weight / height - tree.top) / tree.height - 0.96,
  }
}

async function exercise(page, touch) {
  const q = (selector) => page.locator(selector)
  const press = (control) => (touch ? control.tap() : control.click())
  const view = q('.view')
  const fir = q('.winter-fir canvas')
  const shadow = q('.village > .fir-shadow')
  const rays = q('.village > .field-rays')
  async function ready(owner, theme) {
    await expect(view).toHaveAttribute('data-view', owner)
    await expect(q('.winter-star')).toHaveAttribute(
      'data-solid',
      owner === 'world' ? 'community' : 'gold',
    )
    await expect(shadow).toHaveAttribute('data-owner', owner)
    await expect(shadow).toHaveAttribute('data-light', theme)
    await expect(shadow).toHaveCSS('pointer-events', 'none')
    await expect(rays).toHaveCSS('pointer-events', 'none')
    await expect(q('.village > canvas.valley[data-ready]')).toHaveCSS('opacity', '1')
    await expect(rays).toHaveCSS('opacity', '0')
    await expect(fir).toBeVisible()
    await expect(q('.gramophone-body[data-render="3d"] canvas')).toHaveCount(1)
    await expect(q('.gramophone-shadow')).toHaveCount(0)
    // Closed cabinet, no personal statuettes. On the shared tree every
    // statue must cast its own silhouette and use the new light immediately.
    await expect(q('.figure-field > .figure-cast canvas[height]:not([height="0"])')).toHaveCount(
      owner === 'world' ? 5 : 0,
    )
    if (owner === 'world') {
      const figures = q(`.figure-field img[src*="/figurines/${theme}/"]`)
      await expect(figures).toHaveCount(5)
      await figures.evaluateAll((images) => Promise.all(images.map((image) => image.decode())))
    }
  }
  async function theme(name) {
    await press(q('.identity .square'))
    await press(page.getByRole('button', { name: name === 'day' ? 'День' : 'Ночь', exact: true }))
    await press(q('.modal-menu .close'))
    await expect(q('.game.' + name)).toBeVisible()
    await expect(view).not.toHaveAttribute('inert')
    await ready('world', name)
  }
  // Sample a small, dense patch after the growth/theme wave has left the tree.
  // The actual WebGL fir must relight, even in a crowded room on the worker.
  async function canopy() {
    if (!touch) await page.waitForTimeout(1120)
    const box = await fir.boundingBox()
    const clip = {
      x: box.x + box.width * 0.44,
      y: box.y + box.height * 0.46,
      width: box.width * 0.12,
      height: box.height * 0.22,
    }
    const { channels } = await sharp(await page.screenshot({ clip })).stats()
    return channels[0].mean + channels[1].mean
  }
  await ready('my', 'night')
  const personal = await shadow.boundingBox()
  await press(q('.tree-tabs button').last())
  await ready('world', 'night')
  expect(await fir.evaluate((el) => el.hasAttribute('data-worker'))).toBe(touch)
  const canvas = await fir.elementHandle()
  const player = await q('.gramophone-body canvas').elementHandle()
  const night = await shadow.evaluate(projection)
  const dark = await canopy()
  await theme('day')
  const day = await shadow.evaluate(projection)
  const bright = await canopy()
  expect(bright).toBeGreaterThan(dark + 5)
  expect(day.x).toBeLessThan(night.x)
  expect(night.x).toBeLessThan(-0.02)
  expect(night.y).toBeGreaterThan(0)
  expect(day.y).toBeGreaterThan(night.y)

  const base = await q('.village').boundingBox()
  const cast = await shadow.boundingBox()
  expect(cast.width).toBeGreaterThan(personal.width)
  const checkCamera = async () => {
    await expect(view).not.toHaveAttribute('data-camera')
    const sky = await q('.village').boundingBox()
    const k = sky.width / base.width
    expect(k).toBeGreaterThan(1.05)
    const actual = await shadow.boundingBox()
    const light = await rays.boundingBox()
    for (const axis of ['x', 'y', 'width', 'height']) {
      const expected =
        axis === 'x' || axis === 'y' ? sky[axis] + (cast[axis] - base[axis]) * k : cast[axis] * k
      expect(Math.abs(actual[axis] - expected), 'shadow ' + axis).toBeLessThan(1)
      expect(Math.abs(light[axis] - sky[axis]), 'rays ' + axis).toBeLessThan(1)
    }
    return sky.x
  }
  if (touch) await pinchTree(page)
  else {
    const box = await fir.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.wheel(0, -180)
    await expect(view).toHaveAttribute('data-detail')
  }
  const zoom = await checkCamera()
  await view.press('ArrowRight')
  expect(await checkCamera()).toBeLessThan(zoom - 5)
  await theme('night')
  await checkCamera()
  expect(await canvas.evaluate((el) => el.isConnected)).toBe(true)
  expect(await player.evaluate((el) => el.isConnected)).toBe(true)
  await view.press('0')
  await expect(view).not.toHaveAttribute('data-detail')
  const back = await shadow.evaluate(projection)
  expect(back.x).toBeCloseTo(night.x, 2)
  expect(back.y).toBeCloseTo(night.y, 2)
  await press(q('.tree-tabs button').first())
  await ready('my', 'night')
  expect((await shadow.boundingBox()).width).toBeCloseTo(personal.width, 0)
  // A feed scales the plant about the snow line before the larger crown
  // settles. Check intermediate frames too, including a motion-free jump.
  const ratio = personal.width / (await fir.boundingBox()).height
  await press(q('.actions .emerald'))
  await expect(q('.growth')).toContainText('120')
  const { drift, sampleError } = await shadow.evaluate(async (canvas, ratio) => {
    const tree = document.querySelector('.plant')
    const game = canvas.closest('.game')
    let drift = 0,
      sampleError
    const start = performance.now()
    do {
      await new Promise(requestAnimationFrame)
      const rect = canvas.getBoundingClientRect()
      drift = Math.max(drift, Math.abs(rect.width - tree.getBoundingClientRect().height * ratio))
      // Sample actual texel centres once. Passers-by should receive the
      // light at their current feet, even before the crown is fully grown.
      if (sampleError == null) {
        const { width, height } = canvas
        const { x, y } = game.getBoundingClientRect()
        const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data
        sampleError = 0
        for (let j = 5; j < height - 1; j += 9) {
          for (let i = 5; i < width - 1; i += 13) {
            const u = rect.left - x + ((i + 0.5) / width) * rect.width
            const v = rect.top - y + ((j + 0.5) / height) * rect.height
            const alpha = pixels[4 * (j * width + i) + 3] / 255
            sampleError = Math.max(sampleError, Math.abs(game.firShade(u, v) - alpha))
          }
        }
      }
    } while (tree.hasAttribute('data-growing') && performance.now() - start < 2000)
    return { drift, sampleError }
  }, ratio)
  expect(drift, 'shadow slipped during feeding').toBeLessThan(1)
  expect(sampleError, 'actor sampled a different part of the snow').toBeLessThan(0.1)
  expect((await shadow.boundingBox()).width).toBeGreaterThan(personal.width + 2)
  console.log(touch ? 'Phone / worker' : 'Desktop', { night, day, dark, bright, drift, sampleError })
}

const browser = await launchGraphics({
  args: ['--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
})
const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
const clients = []
const errors = []
try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  const visitors = Array.from({ length: 60 }, () => app.store.login().result)
  for (const { id } of visitors) app.store.act(id, { type: 'feed' })
  for (const touch of [false, true]) {
    if (touch) await joinSpectators(url, visitors, clients)
    const page = await browser.newPage({
      viewport: touch ? { width: 390, height: 844 } : { width: 1366, height: 768 },
      hasTouch: touch,
      isMobile: touch,
      serviceWorkers: 'block',
      reducedMotion: touch ? 'reduce' : 'no-preference',
    })
    page.setDefaultTimeout(7500)
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error' || /WebGL: INVALID|Shader Error/.test(msg.text()))
        errors.push(msg.text())
    })
    await page.route('**/*', (r) =>
      new URL(r.request().url()).origin === url ? r.continue() : r.abort(),
    )
    await page.addInitScript(() => {
      localStorage.setItem('lang', 'ru')
      localStorage.setItem('valley-time', 'manual:0')
      localStorage.setItem('paradeMode', 'off')
    })
    await page.goto(url)
    await page.locator('[data-duck-skip]').click()
    await exercise(page, touch)
    await page.close()
  }
  expect(errors).toEqual([])
} finally {
  for (const client of clients) client.disconnect()
  await browser.close()
  await app.close()
}
