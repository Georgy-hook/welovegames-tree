import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clearing } from '../src/parade/clearing.js'
import { visitorStop } from '../src/parade/visitorStop.js'

// Measured in the game's coordinate space. The left bank stays put with
// pinned chat, while both the crown and the gramophone depend on growth.
const screens = [
  [1100, 768, 92, 529, 132, 358, 276, 395, 460],
  [1100, 768, 92, 529, 132, 304, 285, 404, 460],
  [1366, 768, 92, 529, 139, 408, 207, 326, 516],
  [390, 844, 202, 501, 0, 324, 21, 88, 489],
  [320, 568, 178, 270, 0, 182, 18, 72, 330],
  [844, 390, 55, 245, 81, 166, 132, 193, 275],
  [568, 320, 56, 175, 81, 118, 96, 145, 215],
].map(([width, height, top, h, rail, treeWidth, left, right, bottom]) => {
  const room = {
    width,
    height,
    w: width,
    h,
    top,
    rail,
    treeWidth,
    portrait: width * 1.5 <= height,
    gramophone: { left, right, bottom, top: bottom - (right - left) },
  }
  return { ...room, ...clearing(room) }
})

test('Stationary guests fit between the rail, the crown and the horn', () => {
  for (const layout of screens) {
    const { w, h, top, gramophone: g, treeWidth, rail } = layout
    for (const [id, left, right, tall] of [
      ['keeper-hello', 0.32, 0.53, 1.42],
      ['keeper-tea', 0.28, 0.59, 1.42],
      ['keeper-window', 0.8, 0.58, 1.42],
      ['fox-hide', 0.756, 0.756, 1.174],
      ['fox-star', 0.66, 0.34, 1.17],
    ]) {
      const stage = { ...layout }
      Object.assign(stage, visitorStop(id, 'left', stage, { ...layout, dock: 785 }))
      const { size, stop, floor, slope } = stage
      const a = stop - left * size,
        b = stop + right * size
      const feet = floor + slope(stop)
      const label = id + ' at ' + w
      assert.ok(size > layout.size * 0.5 && size <= layout.size, label)
      assert.ok(a >= rail && b < w / 2 - treeWidth * (rail ? 0.4 : 0.33), label)
      assert.ok(feet >= layout.floor && feet < h, label)
      assert.ok(b < g.left || a > g.right || top + feet - tall * size > g.bottom, label)
      if (rail) assert.ok(Math.abs(floor + slope(0) - layout.floor - layout.slope(0)) < 1e-6, label)
    }
  }
})

test('The lantern bends only near the instrument in physical screen coordinates', () => {
  const layout = screens[0]
  for (const side of ['left', 'right']) {
    const stage = { ...layout }
    Object.assign(stage, visitorStop('fox-lantern', side, stage, layout))
    const { gramophone: g, top, floor, size, w, slope } = stage
    assert.ok(top + floor + slope((g.left + g.right) / 2) - size * 0.91 > g.bottom)
    for (const x of [0, w * 0.098, w * 0.8, w]) assert.equal(slope(x), layout.slope(x))
  }
})

test('A right entrance accounts for chat without mirroring the gramophone', () => {
  const layout = screens[2]
  const dock = layout.w - 304
  const { stop, size } = visitorStop('keeper-hello', 'right', layout, { ...layout, dock })
  assert.ok(layout.w - stop + 0.55 * size < dock)
  const plain = visitorStop('keeper-hello', 'right', layout, { ...layout, gramophone: null })
  assert.deepEqual(visitorStop('keeper-hello', 'right', layout, layout), plain)
  const { stop: x, size: s, floor: y } = layout
  assert.deepEqual(visitorStop('georgy-nod', 'left', layout, layout), { stop: x, size: s, floor: y })
})

test('The high jump clears the horn on phones, including mirrored races', () => {
  for (const layout of screens.filter((screen) => screen.portrait)) {
    const { gramophone, top, h } = layout
    for (const [id, side, height] of [
      ['cat-ambush', 'left', 1.53],
      ['rabbit-hurdles', 'left', 1.51],
      ['rabbit-hurdles', 'right', 1.72],
      ['penguin-race', 'right', 2.03],
      ['penguin-avalanche', 'right', 1.97],
    ]) {
      const { floor, size } = visitorStop(id, side, layout, layout)
      assert.ok(size >= layout.size * 0.78 && size <= layout.size, id)
      assert.ok(floor < h, id)
      assert.ok(top + floor - size * height > gramophone.bottom, id)
    }
    const away = visitorStop('cat-ambush', 'right', layout, layout)
    assert.equal(away.floor, layout.floor)
    assert.equal(away.size, layout.size)
  }
})
