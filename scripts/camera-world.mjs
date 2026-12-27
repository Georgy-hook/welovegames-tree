// Run against dist with node scripts/camera-world.mjs.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { pinchTree } from './camera-gestures.mjs'
import { launchGraphics } from './graphics-browser.mjs'

// Read one frame atomically. Use the visible panorama as the reference,
// independently of how the camera is applied to individual layers.
function measure() {
  const game = document.querySelector('.game')
  const area = game.getBoundingClientRect()
  const { x, y, scale } = game.fieldCamera
  const boxes = (selectors) =>
    Object.fromEntries(
      selectors.map((selector) => {
        const r = document.querySelector(selector).getBoundingClientRect()
        if (!r.width || !r.height) throw Error('Empty bounds: ' + selector)
        return [selector, [r.x - area.x, r.y - area.y, r.width, r.height]]
      }),
    )
  const personal = document.querySelector('.view').dataset.view === 'my'
  return {
    camera: [x, y, area.width * scale, area.height * scale],
    world: boxes([
      '.village',
      '.falling-snow',
      '.parade[data-scene]',
      '.plant',
      '.gramophone-body',
      '.gramophone',
      ...(personal ? ['.clearing-art', '[data-figure=lamb]'] : ['[data-figure=juice]']),
    ]),
    hud: boxes(['.top .square', '.tree-tabs', '.rail .bag', '.avatar']),
    size: [0, 0, area.width, area.height],
  }
}

const errors = []
let worst = 0
function check(label, base, shot) {
  const sky = shot.world['.village']
  const [x, y, width] = sky
  const k = width / base.size[2]
  const near = (name, actual, expected) => {
    const delta = actual.map((n, i) => Math.abs(n - expected[i]))
    const drift = Math.max(...delta)
    worst = Math.max(worst, drift)
    if (!(drift <= 1)) {
      const axis = ['x', 'y', 'width', 'height'][delta.indexOf(drift)]
      errors.push(`${label} ${name} ${axis} drift ${drift.toFixed(2)}px`)
    }
  }
  near('overview', base.world['.village'], base.size)
  near('camera', shot.camera, sky)
  for (const [name, [left, top, w, h]] of Object.entries(base.world)) {
    near(name, shot.world[name], [x + left * k, y + top * k, w * k, h * k])
  }
  for (const [name, rect] of Object.entries(base.hud)) near(name, shot.hud[name], rect)
  return k
}

async function exercise(page, touch) {
  const view = page.locator('.view')
  const scene = page.locator('.parade[data-scene=fox-hide]')
  await page.locator('[data-duck-skip]').click()
  async function startScene() {
    await page.locator('.winter-fir[data-presents=solid]').waitFor()
    await page.locator('.top .square').click()
    await page.locator('[data-parade]').click()
    await page.locator('button[data-scene=fox-hide]').click()
  }
  const read = async () => {
    await expect(scene).toBeVisible()
    await expect(view).not.toHaveAttribute('data-camera')
    // Wait for the responsive layout and its ResizeObserver callbacks.
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    return page.evaluate(measure)
  }
  await startScene()
  const base = await read()
  if (touch) await pinchTree(page)
  else {
    const box = await view.boundingBox()
    await page.mouse.move(box.x + box.width * 0.58, box.y + box.height * 0.6)
    await page.mouse.wheel(0, -180)
    await expect(view).toHaveAttribute('data-detail')
  }
  const label = touch ? 'pinch' : 'wheel'
  const zoom = check(label, base, await read())
  expect(zoom).toBeGreaterThan(1.01)

  // Compare to an overview measured at the *new* size. A responsive layout
  // may legitimately change every single initial anchor, including the HUD.
  await page.setViewportSize(touch ? { width: 360, height: 800 } : { width: 1160, height: 720 })
  const resized = await read()
  await view.press('0')
  await expect(view).not.toHaveAttribute('data-detail')
  const reset = await read()
  const scale = check(label + ' resized', reset, resized)
  if (Math.abs(zoom - scale) > 0.005)
    errors.push(label + ' zoom changed on resize: ' + zoom + ' to ' + scale)
  await page.setViewportSize({ width: base.size[2], height: base.size[3] })
  const restored = await read()
  check(label + ' restored', base, restored)
  expect(restored.world['.village']).toEqual(base.size)

  // The shared fir has its own rendering path. Start with a fresh overview
  // and a different input source. Changing trees ends the first scene.
  await page.locator('.tree-tabs button').nth(1).click()
  await expect(view).toHaveAttribute('data-view', 'world')
  await startScene()
  const shared = await read()
  await view.press('=')
  await expect(view).toHaveAttribute('data-detail')
  const step = check(label + ' shared', shared, await read())
  expect(step).toBeGreaterThan(1.01)

  // Both the bare panorama and the tree are draggable. The top toolbar
  // is deliberately excluded even where it covers the same panorama.
  const pan = await page.evaluate(() => {
    for (let y = 24; y < innerHeight - 20; y += 16) {
      for (let x = 45; x < innerWidth - 45; x += 26) {
        if (document.elementFromPoint(x, y)?.matches('.village')) return { x, y }
      }
    }
    throw Error('There is no unobstructed snow outside the tree frame')
  })
  if (touch) {
    const session = await page.context().newCDPSession(page)
    for (const [i, dx] of [0, 14, 30].entries())
      await session.send('Input.dispatchTouchEvent', {
        type: i ? 'touchMove' : 'touchStart',
        touchPoints: [{ x: pan.x + dx, y: pan.y, id: 1 }],
      })
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await session.detach()
  } else {
    await page.mouse.move(pan.x, pan.y)
    await page.mouse.down()
    await page.mouse.move(pan.x + 30, pan.y, { steps: 4 })
    await page.mouse.up()
  }
  const panned = await read()
  expect(check(label + ' bank', shared, panned)).toBeCloseTo(step, 2)
  expect(panned.world['.village'][0]).toBeGreaterThan(((1 - step) * shared.size[2]) / 2 + 5)
  await page.locator('.top .square').hover()
  await page.mouse.wheel(0, -120)
  await page.waitForTimeout(100)
  expect((await read()).world['.village']).toEqual(panned.world['.village'])

  // Cross the portrait breakpoint or expand to ultrawide while zoomed.
  await page.setViewportSize(touch ? { width: 844, height: 390 } : { width: 1920, height: 840 })
  const turned = await read()
  await view.press('0')
  await expect(view).not.toHaveAttribute('data-detail')
  expect(check(label + ' landscape', await read(), turned)).toBeCloseTo(step, 2)
}

const browser = await launchGraphics({ args: ['--mute-audio'] })
const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  for (const touch of [false, true]) {
    const viewport = touch ? { width: 390, height: 844 } : { width: 1366, height: 768 }
    const page = await browser.newPage({
      viewport,
      hasTouch: touch,
      isMobile: touch,
      reducedMotion: 'no-preference',
      serviceWorkers: 'block',
    })
    page.setDefaultTimeout(7500)
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', (r) =>
      new URL(r.request().url()).origin === url ? r.continue() : r.abort(),
    )
    await page.addInitScript(() => localStorage.setItem('paradeMode', 'off'))
    const { me } = await (await page.request.post(url + '/api/session')).json()
    app.store.act(me.id, { type: 'figurine', id: 'lamb', visible: true })
    await page.goto(url)
    await exercise(page, touch)
    await page.close()
  }
  expect(errors).toEqual([])
  console.log(
    `World, scene and HUD aligned through wheel, pinch, resize and reset. Worst drift ${worst.toFixed(3)}px.`,
  )
} finally {
  await browser.close()
  await app.close()
}
