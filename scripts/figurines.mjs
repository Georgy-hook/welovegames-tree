// Run against dist with node scripts/figurines.mjs.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { pinchTree } from './camera-gestures.mjs'
import { launchGraphics } from './graphics-browser.mjs'

const ids = ['tabula', 'welovegames', 'bigrussianmum', 'dmitry_bale', 'juice']
const field = '.game > .figure-field'
const buttons = field + ' button[data-figure]'

// Compare the feet on the unscaled snow, even when zoom carries them off screen.
function inspect({ field, buttons, base }) {
  const box = (el) => el.getBoundingClientRect()
  const map = box(document.querySelector('.game > .village'))
  const layer = box(document.querySelector(field))
  const scale = map.width / innerWidth
  const issues = []
  const feet = {}
  if (['x', 'y', 'width', 'height'].some((key) => Math.abs(map[key] - layer[key]) > 0.1))
    issues.push('field detached from village')
  const obstacles = [
    ...document.querySelectorAll('.plant button[data-present], .growth, .actions, .gramophone-body'),
  ]
  for (const button of document.querySelectorAll(buttons)) {
    const id = button.dataset.figure
    const img = button.querySelector('img')
    const r = box(img)
    const x = r.x + r.width / 2
    feet[id] = [(x - map.x) / scale, (r.bottom - map.y) / scale]
    if (base) {
      const [a, b] = base[id]
      const drift = Math.hypot(feet[id][0] - a, feet[id][1] - b)
      if (drift > 1.4) issues.push(id + ' drift ' + drift)
      continue
    }
    if (
      !img.naturalWidth ||
      !new URL(img.currentSrc).pathname.endsWith('.webp') ||
      !img.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
      r.left < 0 ||
      r.top < 0 ||
      r.right > innerWidth ||
      r.bottom > innerHeight ||
      !button.contains(document.elementFromPoint(x, r.y + r.height / 2))
    )
      issues.push(id + ' hidden or blocked')
    for (const other of obstacles) {
      const o = box(other)
      if (r.left < o.right && r.right > o.left && r.top < o.bottom && r.bottom > o.top)
        issues.push(
          id + ' overlaps ' + (other.closest('[data-figure]')?.dataset.figure ?? other.className),
        )
    }
    obstacles.push(img)
  }
  return { feet, issues }
}

async function exercise(page, touch) {
  const press = (el) => (touch ? el.tap() : el.click())
  const view = page.locator('.view')
  const spots = page.locator(buttons)
  const tabs = page.locator('.tree-tabs button')
  async function ready(tree, count) {
    await expect(view).toHaveAttribute('data-view', tree)
    await expect(view.locator('.winter-fir:not([data-waiting])')).toHaveAttribute(
      'data-presents',
      'solid',
      { timeout: 15000 },
    )
    await expect(spots).toHaveCount(count)
  }
  await press(page.locator('[data-duck-skip]'))
  await expect(page.locator('[data-duck-tip]')).toBeHidden()
  await ready('my', 0)
  await press(tabs.nth(1))
  await ready('world', 5)
  await expect(view.locator('.plant button[data-present]')).toHaveCount(5)
  await expect(page.locator(field)).toHaveCount(1)
  await expect(spots.locator('img')).toHaveCount(5)
  await spots.locator('img').evaluateAll((imgs) => Promise.all(imgs.map((img) => img.decode())))
  const { feet, issues } = await page.evaluate(inspect, { field, buttons })
  expect(Object.keys(feet).sort()).toEqual([...ids].sort())
  expect(issues).toEqual([])

  if (!touch) {
    await press(page.locator('.chat-button'))
    const chat = page.locator('.game > .chat-dock')
    await expect(chat).toBeVisible()
    await expect
      .poll(async () =>
        chat.evaluate((el) => {
          const last = el.parentElement.querySelector('.figure-field [data-figure=dmitry_bale]')
          return (
            el.offsetTop + el.offsetHeight <= last.offsetTop - last.offsetHeight ||
            el.offsetLeft >= last.offsetLeft + last.offsetWidth / 2
          )
        }),
      )
      .toBe(true)
    await press(chat.locator('header .close'))
    await expect(chat).toHaveCount(0)
  }

  const village = page.locator('.game > .village')
  const overview = await village.boundingBox()
  if (touch) await pinchTree(page)
  else {
    const box = await view.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.wheel(0, -240)
    await expect(view).toHaveAttribute('data-detail')
  }
  await expect(view).not.toHaveAttribute('data-camera')
  expect((await village.boundingBox()).width).toBeGreaterThan(overview.width + 1)
  const zoom = await page.evaluate(inspect, { field, buttons, base: feet })
  expect(Object.keys(zoom.feet).sort()).toEqual([...ids].sort())
  expect(zoom.issues).toEqual([])
  await view.press('0')
  await expect.poll(() => village.boundingBox()).toEqual(overview)

  const meshes = () =>
    page.evaluate(
      () =>
        performance
          .getEntriesByType('resource')
          .filter((entry) => new URL(entry.name).pathname.startsWith('/parade/porcelain.')).length,
    )
  expect(await meshes()).toBe(0)
  const modal = page.locator('.modal-figurines')
  const canvas = modal.locator('canvas[data-figure-ready=true]')
  for (const id of ids) {
    const r = await spots
      .and(page.locator('[data-figure="' + id + '"]'))
      .locator('img')
      .boundingBox()
    const x = r.x + r.width / 2
    const y = r.y + r.height / 2
    if (touch) await page.touchscreen.tap(x, y)
    else await page.mouse.click(x, y)
    await expect(canvas).toHaveAttribute('data-figure-id', id)
    await expect(canvas).toBeVisible()
    const size = await canvas.boundingBox()
    expect(Math.min(size.width, size.height)).toBeGreaterThan(150)
    if (id === ids[0]) {
      await expect(canvas).toHaveAttribute('data-angle', '0')
      const turns = modal.locator('.figure-angles button')
      await press(turns.last())
      await expect(canvas).toHaveAttribute('data-angle', '45')
      await press(turns.first())
      await expect(canvas).toHaveAttribute('data-angle', '0')
      await press(modal.locator('button[data-figure="' + ids[1] + '"]'))
      await expect(canvas).toHaveAttribute('data-figure-id', ids[1])
    }
    await press(modal.locator('.close'))
    await expect(modal).toBeHidden()
  }
  expect(await meshes()).toBe(1)
  await press(tabs.first())
  await ready('my', 0)
  const bag = page.locator('.modal-bag')
  const entry = bag.locator('[data-figurines-bag]')
  const toggle = modal.locator('.figure-toggle')
  const lamb = spots.and(page.locator('[data-figure=lamb]'))
  await press(page.locator('.rail .bag'))
  await press(entry)
  await expect(canvas).toHaveAttribute('data-figure-id', 'lamb')
  await expect(modal.locator('.figure-shelf button')).toHaveCount(6)
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await press(toggle)
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await press(modal.locator('.close'))
  await expect(entry).toBeFocused()
  await press(bag.locator('.close'))
  await ready('my', 1)
  await expect(lamb).toBeVisible()
  const seat = await lamb.boundingBox()
  const plant = await view.locator('.plant').boundingBox()
  // A single lamb belongs beside the sapling, even on a narrow phone.
  expect(Math.abs(seat.x + seat.width / 2 - plant.x - plant.width / 2)).toBeLessThan(plant.height * 0.55)
  await press(tabs.nth(1))
  await ready('world', 5)
  await expect(lamb).toHaveCount(0)
  await press(tabs.first())
  await ready('my', 1)
  await page.reload()
  await ready('my', 1)
  await press(lamb)
  await expect(canvas).toHaveAttribute('data-figure-id', 'lamb')
  await press(toggle)
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Escape')
  await ready('my', 0)
  await expect(bag).toHaveCount(0)
}

const browser = await launchGraphics({
  args: ['--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
})
const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
const errors = []
try {
  // Raise the shared fir to full size without feeding either fresh guest's sapling.
  for (let i = 0; i < 55; i++) {
    const { id } = app.store.login().result
    for (let j = 0; j < 3; j++) app.store.act(id, { type: 'feed' })
  }
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  for (const touch of [false, true]) {
    const viewport = touch ? { width: 390, height: 844 } : { width: 1366, height: 768 }
    const page = await browser.newPage({
      viewport,
      isMobile: touch,
      hasTouch: touch,
      serviceWorkers: 'block',
      reducedMotion: 'reduce',
    })
    page.on('pageerror', (err) => errors.push(err.message))
    page.setDefaultTimeout(7500)
    await page.route('**/*', (r) =>
      new URL(r.request().url()).origin === url ? r.continue() : r.abort(),
    )
    await page.addInitScript(() => localStorage.setItem('paradeMode', 'off'))
    await page.goto(url)
    await exercise(page, touch)
    await page.close()
    console.log(viewport.width, 'figurines passed')
  }
  expect(errors).toEqual([])
} finally {
  await browser.close()
  await app.close()
}
