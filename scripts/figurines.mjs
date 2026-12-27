// Run against dist with node scripts/figurines.mjs.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { pinchTree } from './camera-gestures.mjs'
import { launchGraphics } from './graphics-browser.mjs'
import { figureIds, figureType, gnomeIds, gnomeColors, gnomeColor } from '../shared/figurines.mjs'
import { figureRevision } from '../src/tree/figureAssets.js'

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
    const art = button.querySelector('canvas[data-figure-angle]') ?? img
    const r = box(art)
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
      !art.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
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
    obstacles.push(art)
  }
  return { feet, issues }
}

// Drive a single real pointer all the way through capture and release.
// Aim at the base of the model, keeping the original grab offset.
async function moveFigure(page, touch, button, target, editable = true) {
  const box = await button.boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  const session = touch && (await page.context().newCDPSession(page))
  const send = (type, ...touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints })
  try {
    if (touch) await send('touchStart', { x, y, id: 1 })
    else {
      await page.mouse.move(x, y)
      await page.mouse.down()
    }
    const tools = page.locator('.figure-tools')
    if (editable) {
      await expect(button).toHaveAttribute('data-holding')
      await expect(tools).toHaveAttribute('data-edit-figure', await button.getAttribute('data-figure'))
    } else {
      // Exceed the hold threshold on the shared tree before trying to drag.
      await page.waitForTimeout(500)
      await expect(tools).toHaveCount(0)
    }
    const endY = target.y - box.height / 2
    if (touch) {
      await send('touchMove', { x: target.x, y: endY, id: 1 })
      await send('touchEnd')
    } else {
      await page.mouse.move(target.x, endY, { steps: 4 })
      await page.mouse.up()
    }
    if (editable) await expect(tools).toHaveAttribute('aria-busy', 'false')
    else await expect(tools).toHaveCount(0)
    await expect(page.locator('.modal-figurines')).toHaveCount(0)
  } finally {
    if (session) await session.detach()
  }
}

// Inspect the actual 2D copy. A ready flag can survive an empty WebGL readback
// or a stale frame, and the WebP underneath can otherwise mask both failures.
async function frameAt(button, angle) {
  const model = button.locator('canvas[data-figure-angle="' + angle + '"]')
  await expect(model).toBeVisible()
  await expect(button.locator('img')).toHaveCSS('opacity', '0')
  const frame = await model.evaluate((canvas) => {
    const { width, height } = canvas
    const { data } = canvas.getContext('2d').getImageData(0, 0, width, height)
    let clear = 0,
      solid = 0,
      bottom = 0,
      hash = 0
    let left = width,
      right = -1,
      top = height,
      base = -1
    for (let i = 0; i < width * height; i++) {
      const alpha = data[4 * i + 3]
      if (!alpha) clear++
      if (alpha < 240) continue
      const x = i % width
      const y = Math.floor(i / width)
      solid++
      if (y === height - 1) bottom++
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      base = Math.max(base, y)
      hash = Math.imul(hash ^ i, 31) + data[4 * i + 1]
    }
    const area = width * height
    return {
      clear: clear / area,
      solid: solid / area,
      margin: Math.min(left, width - 1 - right, top),
      baseGap: height - 1 - base,
      bottom: bottom / width,
      hash,
    }
  })
  const label = angle + '° ' + JSON.stringify(frame)
  expect(frame.clear, label).toBeGreaterThan(0.1)
  expect(frame.solid, label).toBeGreaterThan(0.1)
  expect(frame.margin, label).toBeGreaterThan(0)
  // The rounded pedestal rests on the last row. A wide flat cut does not.
  expect(frame.baseGap, label).toBeLessThan(5)
  expect(frame.bottom, label).toBeLessThan(0.2)
  return frame.hash
}

async function zoomIn(page, touch, gifts = false) {
  const view = page.locator('.view')
  if (touch) await pinchTree(page)
  else {
    const box = await view.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.wheel(0, -240)
    await expect(view).toHaveAttribute('data-detail')
    if (gifts) await page.mouse.wheel(0, -240)
  }
  await expect(view).not.toHaveAttribute('data-camera')
  if (gifts) {
    await view.press('PageDown')
    await expect(view).toHaveAttribute('data-page', '0')
    await expect(view).not.toHaveAttribute('data-camera')
  }
}

async function checkSpacing(lamb, neighbour, gift) {
  const rects = await Promise.all([lamb, neighbour, gift].map((el) => el.boundingBox()))
  for (const [i, j] of [
    [0, 1],
    [0, 2],
    [1, 2],
  ]) {
    const a = rects[i],
      b = rects[j]
    const dx = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
    const dy = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
    expect(Math.min(dx, dy), 'lamb, neighbour, gift: ' + JSON.stringify(rects)).toBeLessThan(1)
  }
}

async function personal(page, touch, press, lamb, ready) {
  const token = (await page.context().cookies()).find((c) => c.name === 'wlgtree').value
  const owner = app.store.session(token)
  const me = () => app.store.me(owner)
  const pose = () => me().figurePoses?.lamb
  // Keep the original sapling and inventory checks, then unlock the first present.
  app.store.act(owner, { type: 'buy', key: 'food' })
  for (let i = 0; i < 4; i++) app.store.act(owner, { type: 'feed' })
  app.store.act(owner, { type: 'figurine', id: 'welovegames', visible: true })
  await page.reload()
  await ready('my', 2)
  const gift = page.locator('.view .plant button[data-present]')
  const neighbour = page.locator(field + ' [data-figure=welovegames]')
  const tools = page.locator('.figure-tools')
  const map = await page.locator('.game > .village').boundingBox()
  const view = await page.locator('.view').boundingBox()
  const original = await lamb.boundingBox()
  const target = { x: map.x + map.width * 0.27, y: view.y + view.height * 0.94 }
  await expect(gift).toBeVisible()
  await moveFigure(page, touch, lamb, target)
  await expect.poll(pose).toBeDefined()
  const first = await lamb.boundingBox()
  expect(Math.hypot(first.x - original.x, first.y - original.y)).toBeGreaterThan(10)
  for (const obstacle of [neighbour, gift]) {
    const rect = await obstacle.boundingBox()
    await moveFigure(page, touch, lamb, { x: rect.x + rect.width / 2, y: rect.y + rect.height })
    await checkSpacing(lamb, neighbour, gift)
  }

  // Free movement only needs the baked view. After a reload this test
  // has a fresh resource list with no cabinet requests.
  const meshRequests = () =>
    page.evaluate(
      () =>
        performance
          .getEntriesByType('resource')
          .filter((entry) => new URL(entry.name).pathname.startsWith('/parade/porcelain.')).length,
    )
  expect(await meshRequests()).toBe(0)
  // Leave the lamb next to the parcel so zoom can bring them into contact.
  const slider = tools.locator('input[type=range]')
  await press(slider)
  await expect.poll(() => pose()?.angle).toBeGreaterThan(0)
  await expect(tools).toHaveAttribute('aria-busy', 'false')
  const back = await frameAt(lamb, pose().angle)
  await slider.press('Home')
  await expect.poll(() => pose()?.angle).toBe(0)
  await expect(tools).toHaveAttribute('aria-busy', 'false')
  // Verify wraparound at the front rather than clamping the model to zero.
  await slider.press('ArrowLeft')
  await expect.poll(() => pose()?.angle).toBe(359)
  await expect(tools).toHaveAttribute('aria-busy', 'false')
  await press(tools.locator('.figure-done'))
  await expect(tools).toHaveCount(0)
  const saved = pose()
  const model = lamb.locator('canvas[data-figure-angle="359"]')
  async function checkSaved() {
    await expect(model).toBeVisible()
    const r = await lamb.boundingBox()
    expect(Math.abs(r.x + r.width / 2 - map.x - saved.x * map.width)).toBeLessThan(1.4)
    expect(Math.abs(r.y + r.height - map.y - saved.y * map.height)).toBeLessThan(1.4)
  }
  await checkSaved()
  expect(await frameAt(lamb, 359)).not.toBe(back)
  expect(await meshRequests()).toBe(1)
  await zoomIn(page, touch, true)
  await expect(gift).toBeInViewport()
  await checkSpacing(lamb, neighbour, gift)
  await page.locator('.view').press('0')
  await expect.poll(() => page.locator('.game > .village').boundingBox()).toEqual(map)
  await checkSaved()
  expect(pose()).toEqual(saved)
  await page.reload()
  await ready('my', 2)
  await checkSaved()
  await frameAt(lamb, 359)

  await lamb.press('F2')
  await press(tools.locator('.figure-reset'))
  await expect.poll(pose).toBeUndefined()
  await expect(lamb).not.toHaveAttribute('data-angle')
  await expect(lamb.locator('canvas')).toHaveCount(0)
  await expect(lamb.locator('img')).toHaveCSS('opacity', '1')
  await expect.poll(() => lamb.boundingBox()).toEqual(original)
  await press(tools.locator('.figure-done'))
  await expect(tools).toHaveCount(0)
  // Removing a manually positioned model must discard the pose as well.
  await lamb.press('F2')
  await lamb.press('Shift+ArrowRight')
  await expect.poll(() => pose()?.angle).toBe(10)
  await expect(tools).toHaveAttribute('aria-busy', 'false')
  await page.keyboard.press('Escape')
  await expect(tools).toHaveCount(0)
  return me
}

// The shelf groups all gnomes under a single model. The clearing and the
// server must still distinguish two identical copies after edits and reloads.
async function company(page, touch, press, ready, me) {
  const modal = page.locator('.modal-figurines')
  const cabinet = modal.locator('.figure-cabinet')
  const canvas = cabinet.locator('canvas[data-figure-ready=true]')
  const toggle = cabinet.locator('.figure-toggle')
  const add = cabinet.locator('.gnome-add')
  const shelf = (id) => cabinet.locator('.figure-shelf [data-figure="' + id + '"]')
  const slot = (id) => cabinet.locator('button[data-gnome-id="' + id + '"]')
  const onSnow = (id) => page.locator(buttons + '[data-figure="' + id + '"]')
  const close = () => press(modal.locator('.close'))
  const placed = (id) => gnomeColor(id, me().gnomeColors)
  const petite = () =>
    page.evaluate(
      () =>
        performance
          .getEntriesByType('resource')
          .filter((e) => new URL(e.name).pathname === '/parade/petite.meshopt.glb').length,
    )
  async function choose(color) {
    const paint = cabinet.locator('button[data-gnome-color="' + color + '"]')
    await press(paint)
    await expect(paint).toHaveAttribute('aria-pressed', 'true')
    await expect(canvas).toHaveAttribute('data-gnome-color', color)
  }
  async function active(id) {
    await expect(slot(id)).toHaveAttribute('aria-pressed', 'true')
    await expect(canvas).toHaveAttribute('data-figure-id', id)
    await expect(cabinet).toHaveAttribute('aria-busy', 'false')
  }
  async function place(id) {
    await press(shelf(id))
    await expect(canvas).toHaveAttribute('data-figure-id', id)
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await press(toggle)
    await expect(toggle).toHaveAttribute('aria-pressed', 'true')
    await expect(cabinet).toHaveAttribute('aria-busy', 'false')
  }

  expect(await petite()).toBe(0)
  await press(onSnow('welovegames'))
  await expect(shelf('frog')).toHaveAccessibleName('Лягушка')
  await expect(shelf('gnome').locator('img')).toHaveCSS('object-fit', 'contain')
  await place('frog')
  await press(shelf('gnome'))
  await expect(cabinet.locator('.gnome-palette button')).toHaveCount(gnomeColors.length)
  await choose('blue')
  await press(toggle)
  await active('gnome')
  await press(add)
  await active('gnome2')
  await choose('pine')
  expect(placed('gnome2')).toBe('blue')
  await press(add)
  await active('gnome3')
  expect(await petite()).toBe(1)
  await close()
  await ready('my', 5)
  await expect(onSnow('frog')).toBeVisible()
  expect(gnomeIds.slice(0, 3).map(placed)).toEqual(['blue', 'blue', 'pine'])
  const photo = (id) => onSnow(id).locator('img').getAttribute('src')
  expect(await photo('gnome2')).toBe(await photo('gnome'))
  expect(await photo('gnome3')).not.toBe(await photo('gnome'))

  const second = onSnow('gnome2')
  const view = await page.locator('.view').boundingBox()
  const old = await second.boundingBox()
  await moveFigure(page, touch, second, {
    x: page.viewportSize().width * 0.27,
    y: view.y + view.height * 0.94,
  })
  const moved = await second.boundingBox()
  expect(Math.hypot(moved.x - old.x, moved.y - old.y)).toBeGreaterThan(10)
  await second.press('Shift+ArrowRight')
  await expect.poll(() => me().figurePoses?.gnome2?.angle).toBe(10)
  await expect(page.locator('.figure-tools')).toHaveAttribute('aria-busy', 'false')
  await press(page.locator('.figure-done'))
  const saved = me().figurePoses.gnome2
  expect(me().figurePoses).toEqual({ gnome2: saved })
  const model = second.locator('canvas[data-figure-angle="10"]')
  // Changing the paint at the same angle must invalidate the cached pixels.
  const pixels = () =>
    model.evaluate((canvas) => {
      const { width, height } = canvas
      const { data } = canvas.getContext('2d').getImageData(0, 0, width, height)
      return data.reduce((hash, byte) => Math.imul(hash, 31) ^ byte, 0)
    })
  await expect(model).toHaveAttribute('data-gnome-color', 'blue')
  await frameAt(second, 10)
  const blue = await pixels()
  expect(blue).not.toBe(0)
  await press(second)
  await active('gnome2')
  await choose('violet')
  await press(cabinet.locator('.gnome-apply'))
  await expect.poll(() => placed('gnome2')).toBe('violet')
  await expect(model).toHaveAttribute('data-gnome-color', 'violet')
  const violet = await pixels()
  expect(violet).not.toBe(0)
  expect(violet).not.toBe(blue)
  await press(slot('gnome'))
  await active('gnome')
  await expect(canvas).toHaveAttribute('data-gnome-color', 'blue')
  await press(toggle)
  await expect(slot('gnome')).toHaveCount(0)
  await close()
  await page.reload()
  await ready('my', 4)
  await expect(onSnow('gnome')).toHaveCount(0)
  await expect(onSnow('gnome3')).toHaveAttribute('data-gnome-color', 'pine')
  await expect(model).toHaveAttribute('data-gnome-color', 'violet')
  expect(me().figurePoses).toEqual({ gnome2: saved })
  expect(me().gnomeColors?.gnome).toBeUndefined()
  expect(await second.boundingBox()).toEqual(moved)

  // Reuse the gap before filling the higher slots. The two existing gnomes
  // keep their numbers, poses and colours even at maximum capacity.
  await press(second)
  await active('gnome2')
  const existing = me().figurines
  const remaining = gnomeColors.filter((c) => c !== 'violet' && c !== 'pine')
  for (const id of gnomeIds.filter((key) => !existing.includes(key))) {
    await choose(remaining.shift())
    await press(add)
    await active(id)
  }
  await expect(add).toHaveCount(0)
  await expect(cabinet.locator('button[data-gnome-id]')).toHaveCount(8)
  await expect(slot('gnome8')).toBeInViewport({ ratio: 0.98 })
  if (touch) {
    const original = page.viewportSize()
    for (const [width, height] of [
      [320, 568],
      [568, 320],
      [480, 280],
    ]) {
      await page.setViewportSize({ width, height })
      await expect
        .poll(() =>
          cabinet.evaluate((box) =>
            [...box.querySelectorAll('button')].every((button) => {
              const r = button.getBoundingClientRect()
              return (
                r.width > 0 &&
                r.left >= 0 &&
                r.top >= 0 &&
                r.right <= innerWidth &&
                r.bottom <= innerHeight &&
                button.scrollWidth <= button.clientWidth + 1
              )
            }),
          ),
        )
        .toBe(true)
    }
    await page.setViewportSize(original)
  }
  const selected = me().figurines
  for (const id of figureIds.filter((key) => !selected.includes(key))) await place(id)
  await close()
  await ready('my', 15)
  await page.reload()
  await ready('my', 15)
  await expect(model).toHaveAttribute('data-gnome-color', 'violet')
  const all = page.locator(buttons)
  await all.locator('img').evaluateAll((imgs) => Promise.all(imgs.map((img) => img.decode())))
  const { feet, issues } = await page.evaluate(inspect, { field, buttons })
  expect(Object.keys(feet).sort()).toEqual([...figureIds].sort())
  expect(issues).toEqual([])
  expect(me().figurePoses).toEqual({ gnome2: saved })
  expect(gnomeIds.map(placed).sort()).toEqual([...gnomeColors].sort())
  expect(new Set(await Promise.all(gnomeIds.map(photo))).size).toBe(gnomeColors.length)
  for (const id of gnomeIds) await expect(onSnow(id)).toHaveAttribute('data-gnome-color', placed(id))
  await press(onSnow('gnome8'))
  await active('gnome8')
  await expect(add).toHaveCount(0)
  await close()
  const frog = onSnow('frog')
  await frog.press('F2')
  await expect(page.locator('.figure-tools')).toHaveAttribute('data-edit-figure', 'frog')
  const slider = page.locator('.figure-tools input[type=range]')
  for (const degrees of [25, 55, 180, 310]) {
    await slider.fill(String(degrees))
    await frameAt(frog, degrees)
    await expect(page.locator('.figure-tools')).toHaveAttribute('aria-busy', 'false')
  }
  await press(page.locator('.figure-reset'))
  await expect(frog.locator('canvas')).toHaveCount(0)
  await expect(model).toHaveAttribute('data-gnome-color', 'violet')
  await press(page.locator('.figure-done'))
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
  await zoomIn(page, touch)
  expect((await village.boundingBox()).width).toBeGreaterThan(overview.width + 1)
  const zoom = await page.evaluate(inspect, { field, buttons, base: feet })
  expect(Object.keys(zoom.feet).sort()).toEqual([...ids].sort())
  expect(zoom.issues).toEqual([])
  await view.press('0')
  await expect.poll(() => village.boundingBox()).toEqual(overview)

  const shared = page.locator(field + ' [data-figure=tabula]')
  const before = await shared.boundingBox()
  await moveFigure(page, touch, shared, { x: before.x - 55, y: before.y + before.height }, false)
  expect(await shared.boundingBox()).toEqual(before)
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
  const entry = bag.locator('[data-bag-figure=lamb]')
  const toggle = modal.locator('.figure-toggle')
  const lamb = spots.and(page.locator('[data-figure=lamb]'))
  await press(page.locator('.rail .bag'))
  await press(bag.locator('[data-shelf=figurines]'))
  await expect(bag.locator('[data-bag-figure]')).toHaveCount(new Set(figureIds.map(figureType)).size)
  await press(entry)
  await expect(canvas).toHaveAttribute('data-figure-id', 'lamb')
  await expect(modal.locator('.figure-shelf button')).toHaveCount(
    new Set(figureIds.map(figureType)).size,
  )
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
  const me = await personal(page, touch, press, lamb, ready)
  await press(lamb)
  await expect(canvas).toHaveAttribute('data-figure-id', 'lamb')
  await press(toggle)
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Escape')
  await ready('my', 1)
  await expect(lamb).toHaveCount(0)
  expect(me().figurePoses?.lamb).toBeUndefined()
  await expect(bag).toHaveCount(0)
  await company(page, touch, press, ready, me)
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
      locale: 'ru-RU',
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
    await page.addInitScript(() => {
      localStorage.setItem('lang', 'ru')
      localStorage.setItem('paradeMode', 'off')
    })
    await page.goto(url)
    const models = []
    page.on('response', (res) => {
      const url = new URL(res.url())
      if (url.pathname.startsWith('/parade/porcelain.'))
        models.push([url.pathname, url.searchParams.get('v'), res.status()])
    })
    await exercise(page, touch)
    // The exercise reloads the field. Each document may request the mesh once.
    expect(models.length).toBeGreaterThan(0)
    for (const result of models)
      expect(result).toEqual(['/parade/porcelain.meshopt.glb', String(figureRevision), 200])
    await page.close()
    console.log(viewport.width, 'figurines passed')
  }
  expect(errors).toEqual([])
} finally {
  await browser.close()
  await app.close()
}
