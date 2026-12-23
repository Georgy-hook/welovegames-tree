import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { clearing } from '../src/parade/clearing.js'
import { visitorStop } from '../src/parade/visitorStop.js'
import { playForest } from '../src/parade/forest.js'
import { playCat } from '../src/parade/cat.js'
import { scenes } from '../src/parade/catalog.js'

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

// Coordinates from the playfield, including the margin above the HUD.
const bendScreens = [
  [360, 740, 208, 401, 0, 270, 20, 81, 429, 80, 625],
  [480, 280, 56, 135, 81, 91, 147, 192, 168, 122, 197],
  [568, 320, 56, 175, 81, 118, 96, 145, 215, 166, 237],
  [844, 390, 56, 245, 81, 165, 132, 193, 275, 304, 307],
  [1024, 768, 92, 551, 106, 371, 238, 357, 460, 371, 652],
  [1366, 768, 93, 529, 139, 356, 207, 326, 516, 536, 633],
  [1500, 650, 76, 452, 96, 304, 218, 319, 467, 619, 536],
].map(measureBank)
const playlistScreens = [
  [1366, 768, 92.5, 529, 139, 408, 207, 326, 516, 504, 628],
  [960, 640, 76, 443, 96, 342, 246, 345, 383, 301, 522],
  [640, 360, 56, 215, 81, 166, 104, 159, 242, 150, 274],
].map(measureBank)
function measureBank([width, height, top, h, rail, treeWidth, left, right, bottom, badgeX, badgeY]) {
  const room = {
    width,
    height,
    w: width,
    h,
    top,
    rail,
    treeWidth,
    mapHeight: height,
    portrait: width * 1.5 <= height,
    gramophone: { left, right, bottom, top: bottom - (right - left) },
    growth: { left: badgeX, right: width - badgeX, top: badgeY },
  }
  return { ...room, ...clearing(room) }
}

test('Growing the community fir never sends a performance across the lamp into the bushes', () => {
  const layout = playlistScreens[0]
  for (const id of [
    'elf-gifts',
    'elf-juggle',
    'elf-mail',
    'keeper-window',
    'fox-hide',
    'rabbit-leaf',
    'rabbit-hurdles',
    'penguin-avalanche',
    'penguin-race',
  ]) {
    let previous
    for (let treeWidth = 356; treeWidth <= 409; treeWidth++) {
      const room = { ...layout, treeWidth, ...clearing({ ...layout, treeWidth }) }
      const side = id.startsWith('penguin-') ? 'right' : 'left'
      const { stop, size } = visitorStop(id, side, room, room)
      assert.ok(stop - size * 0.8 > room.gramophone.right, id)
      assert.ok(size > 0.76 * room.size, id)
      if (previous != null) assert.ok(Math.abs(stop - previous) < 1, id)
      previous = stop
    }
  }
})

test('Both banks keep their props when the streamer pins chat', () => {
  const room = playlistScreens[0]
  const dock = 964
  for (const id of ['fox-lantern', 'cat-chase', 'rabbit-hurdles', 'penguin-bells']) {
    for (const side of ['left', 'right']) {
      const scene = scenes.find((scene) => scene.id === id)
      const place = visitorStop(id, side, room, { ...room, dock })
      const s = { ...scene, ...room, ...place, side, cue() {}, sprite() {} }
      const seen = new Set()
      s.prop = (key, art, x, y, d, angle, opacity = 1) => {
        if (opacity < 0.25 || (id === 'cat-chase' && s.p !== 0.24 && s.p !== 0.76)) return
        const px = side === 'right' ? s.w - x : x
        assert.ok(px + d / 2 < dock, id + ' ' + side + ' ' + key)
        seen.add(px < s.w / 2 ? 'left' : 'right')
      }
      for (let i = 1; i < 200; i++) {
        s.p = i / 200
        s.time = (s.p * s.duration) / 1000
        if (id === 'cat-chase') playCat(s)
        else playForest(s)
      }
      assert.equal(seen.size, 2, id)
    }
  }
})

test('The elf, boots and parcels stay inside the painted clearing throughout the tower trick', async () => {
  const mask = fileURLToPath(new URL('../public/parade/clearing.webp', import.meta.url))
  const { data, info } = await sharp(mask)
    .extractChannel('alpha')
    .raw()
    .toBuffer({ resolveWithObject: true })
  for (const room of playlistScreens) {
    const { width, height, top } = room
    const scale = Math.max(width / info.width, height / info.height)
    for (const side of ['left', 'right']) {
      const id = 'elf-gifts'
      const s = { ...room, ...visitorStop(id, side, room, room), side, id, cue() {} }
      const screen = (x) => (side === 'left' ? x : width - x)
      assert.ok(s.size >= room.size * 0.68)
      function check(x, y, d, origin) {
        const base = top + y + s.slope(screen(origin))
        // Check a conservative envelope down to the soles, not only
        // the sprite pivot. The long bough is well above the clock.
        for (let dx = -0.4; dx <= 0.4; dx += 0.1)
          for (let dy = -0.4; dy <= 0.4; dy += 0.1) {
            const u = Math.floor((screen(x + dx * d) - width / 2) / scale + info.width / 2)
            const v = Math.floor((base + dy * d - height / 2) / scale + info.height / 2)
            assert.ok(data[v * info.width + u] > 245, width + ' ' + side + ' ' + s.p)
          }
      }
      s.sprite = (key, actor, frame, x, y, d, angle, alpha, face, origin = x) => check(x, y, d, origin)
      s.prop = (key, art, x, y, d, angle, alpha, origin = x) => {
        if (y > 0) check(x, y, d, origin)
      }
      for (let i = 18; i <= 62; i++) {
        s.p = i / 100
        playForest(s)
      }
    }
  }
})

test('Running feet, passes and deliveries stay clear of both the horn and the growth badge', () => {
  const acts = [
    'rabbit-hurdles',
    'rabbit-leaf',
    'penguin-avalanche',
    'penguin-race',
    'cat-ambush',
    'cat-paw',
    'fox-hide',
    'elf-gifts',
    'elf-mail',
  ]
  for (const room of bendScreens)
    for (const side of ['left', 'right'])
      for (const id of acts) {
        const { w, top, gramophone: horn, growth } = room
        const screen = (x) => (side === 'left' ? x : w - x)
        const scene = scenes.find((scene) => scene.id === id)
        const stage = { ...scene, ...room, ...visitorStop(id, side, room, room), side, cue() {} }
        const height = (y, origin) => y + top + stage.slope(screen(origin))
        let stack
        const label = id + ' ' + side + ' ' + w
        function check(x, y, origin) {
          const px = screen(x)
          const py = height(y, origin)
          if (px >= growth.left && px <= growth.right) assert.ok(py < growth.top, label)
          if (px >= horn.left && px <= horn.right) assert.ok(py < horn.top || py > horn.bottom, label)
        }
        stage.sprite = (key, actor, frame, x, y, d, angle, opacity, face, origin = x) =>
          check(x, y, origin)
        stage.prop = (key, art, x, y, d, angle, opacity, origin = x) => {
          if (opacity > 0.1) check(x, y, origin)
        }
        stage.ground = (key, x, y, width, lift, opacity, origin = x) => {
          if (lift > 0) return
          if (key === 'parcel0' && stage.p < 0.626) stack = height(y, origin)
          if (key === 'hero' && stack != null) assert.equal(height(y, origin), stack, label)
          if (screen(x) > growth.left && screen(x) < growth.right)
            assert.ok(height(y, origin) <= growth.top, label)
        }
        for (let i = 1; i < 250; i++) {
          stage.p = i / 250
          stack = undefined
          if (id.startsWith('cat-')) playCat(stage)
          else playForest(stage)
        }
      }
})
