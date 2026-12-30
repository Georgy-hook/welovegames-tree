import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { clearing, dockEntrance } from '../src/parade/clearing.js'
import { visitorStop, standingSpace } from '../src/parade/visitorStop.js'
import { growthBand, snowRoute } from '../src/parade/giftLane.js'
import { projection } from '../src/tree/cameraMath.js'
import { fieldProjection } from '../src/tree/fieldCamera.js'
import { packedSnow } from '../src/parade/forestMotion.js'
import { snowTracks } from '../src/parade/snow.js'
import { bearing, snowHistory } from '../src/parade/snowPressure.js'
import { fillSeconds } from '../src/valley/snowFill.js'
import { cloudFlight } from '../src/parade/cloudFlight.js'
import { playCat } from '../src/parade/cat.js'
import { playForest } from '../src/parade/forest.js'

const panorama = (name) => fileURLToPath(new URL('../public/' + name + '.webp', import.meta.url))

test('Docked chat leaves the wave, pass and jump in view while flights keep their direction', () => {
  const stage = { w: 1280, stop: 409, size: 123 }
  assert.equal(dockEntrance('keeper-hello', 'right', stage, 920), 'left')
  assert.equal(dockEntrance('penguin-race', 'left', stage, 920), 'right')
  assert.equal(dockEntrance('penguin-avalanche', 'left', stage, 920), 'right')
  assert.equal(dockEntrance('flamingo-glide', 'right', stage, 920), 'right')
  assert.equal(dockEntrance('keeper-hello', 'right', stage, 1024), 'right')
})

test('Day and night share the same unobstructed path and the same foreground silhouette', async () => {
  const mask = sharp(panorama('parade/clearing'))
  const { width, height } = await mask.metadata()
  for (const name of ['day', 'night']) {
    const wide = await sharp(panorama('hud/' + name + '-wide')).metadata()
    assert.equal(wide.width, width)
    assert.equal(wide.height, height)
    const phone = await sharp(panorama('hud/' + name)).metadata()
    assert.equal(phone.width, 628)
    assert.equal(phone.height, height)
  }
  const pixels = await mask.extractChannel('alpha').raw().toBuffer()
  const at = (x, y) => pixels[y * width + x]
  assert.equal(at(20, 686), 0)
  assert.equal(at(1640, 664), 0)
  assert.equal(at(20, 516), 255)
  assert.equal(at(1640, 516), 255)
  assert.equal(at(790, 830), 255)
})

test('Boots passing the horn stay behind the bough, above the strip of snow beneath it', async () => {
  const { data, info } = await sharp(panorama('parade/clearing'))
    .extractChannel('alpha')
    .raw()
    .toBuffer({ resolveWithObject: true })
  for (const [width, height, top, h, rail] of [
    [844, 390, 56, 245, 81],
    [1280, 720, 91, 484, 137],
    [1366, 768, 93, 529, 139],
    [1920, 1080, 101, 821, 152],
  ]) {
    const area = { left: 0, top: 0, width, height }
    const view = { left: rail, top, width: width - 2 * rail, height: h }
    const camera = projection(view.width / h, 880, { size: 1.68, page: 0.5 })
    const { treeWidth, horn } = fieldProjection(camera, view, area, { width: rail, right: rail })
    const gramophone = {
      left: horn.x - horn.size / 2,
      right: horn.x + horn.size / 2,
      bottom: horn.y + horn.size / 2,
    }
    const base = { width, height, mapHeight: height, w: width, top, h, rail, treeWidth, gramophone }
    const room = { ...base, ...clearing(base) }
    // The mask and tracks are both in panorama space before the zoom.
    const scale = Math.max(width / info.width, height / info.height)
    const x = width / 2 + (260 - info.width / 2) * scale
    for (const id of ['keeper-hello', 'rabbit-hurdles']) {
      const path = { ...room, ...visitorStop(id, 'left', room, room) }
      const feet = top + path.floor + path.slope(x)
      const row = Math.floor(info.height / 2 + (feet - height / 2) / scale)
      for (let y = row - 16; y <= row; y++)
        assert.ok(data[y * info.width + 260] < 16, id + ' at ' + width + ', y=' + y)
    }
  }
})

test('Stationary guests fit the side openings as aspect, tree and chat width change', () => {
  for (const [width, height, w, top, h, treeWidth, rail] of [
    [320, 568, 320, 177, 270, 205, 0],
    [390, 844, 390, 202, 501, 370, 0],
    [844, 390, 844, 59, 234, 181, 89],
    [1280, 720, 1280, 91, 484, 374, 137],
    [1280, 720, 904, 91, 484, 374, 137],
    [1100, 768, 754, 92, 529, 408, 132],
    [1920, 1080, 1920, 101, 821, 632, 152],
    [3440, 1440, 3440, 109, 1168, 906, 154],
  ]) {
    const portrait = width / height <= 2 / 3
    const { size, stop, floor, slope } = clearing({
      width,
      height,
      w,
      top,
      h,
      treeWidth,
      rail,
      portrait,
    })
    assert.ok(stop > size * 0.6 && stop < w * 0.35)
    assert.ok(stop - size * 0.6 >= rail)
    assert.ok(stop + size * 0.62 < w / 2 - treeWidth * (rail ? 0.365 : 0.325))
    assert.ok(floor > 0.6 * h && floor <= 0.92 * h)
    const scale = Math.max(width / (portrait ? 628 : 1672), height / 941)
    const paintedY = 941 / 2 + (top + floor - height / 2) / scale
    assert.ok(paintedY > 560 && paintedY <= 675.01)
    assert.ok(slope(0) >= slope(stop) && slope(stop) >= 0)
    assert.equal(slope(width / 2), 0)
    if (portrait) assert.equal(slope(0), 0)
    else {
      const lamp = width / 2 - 397 * Math.max(width / 1672, height / 941)
      assert.ok(Math.abs(lamp - stop) >= 0.55 * size)
    }
  }
})

test('A right-hand gesture keeps its scale if a resize closes the gap beside pinned chat', () => {
  const width = 1080,
    height = 860,
    h = 616,
    rail = 132
  const treeWidth = projection((width - 2 * rail) / h, 1760).fit * h * 0.8
  const base = {
    width,
    height,
    w: width,
    top: 95,
    h,
    rail,
    treeWidth,
    mapWidth: width,
    mapHeight: height,
  }
  const layout = { ...base, ...clearing(base) }
  const dock = 766
  for (const id of ['keeper-window', 'keeper-hello', 'fox-hide', 'fox-star']) {
    assert.equal(dockEntrance(id, 'right', layout, dock), 'left')
    // An actor already on the right cannot switch banks or disappear.
    const space = standingSpace(id, 'right', layout)
    const { stop, size } = visitorStop(id, 'right', layout, { ...layout, space, dock })
    assert.ok(size >= 0.77 * layout.size, id)
    assert.ok(stop + 0.5 * size < space.crown, id)
  }
})

test('The first zoom leaves the tower, fox, crouching kitten and rider visible on a tall phone', () => {
  for (const [w, height, top, h] of [
    [320, 568, 178, 270],
    [360, 740, 206, 402],
    [390, 844, 219, 484],
    [430, 932, 232, 548],
  ]) {
    const view = { left: 0, top, width: w, height: h }
    const area = { left: 0, top: 0, width: w, height }
    const fit = projection(w / h, 1760).fit
    const { x, y, scale, treeWidth, horn } = fieldProjection(
      projection(w / h, 1760, { size: fit * 1.18, page: 0 }),
      view,
      area,
      { width: w, right: w },
    )
    const gramophone = {
      left: horn.x - horn.size / 2,
      right: horn.x + horn.size / 2,
      top: horn.y - horn.size / 2,
      bottom: horn.y + horn.size / 2,
    }
    const base = {
      width: w,
      height,
      w,
      h,
      top,
      rail: 0,
      treeWidth,
      mapHeight: height,
      mapWidth: w,
      portrait: true,
      gramophone,
    }
    const room = { ...base, ...clearing(base) }
    for (const side of ['left', 'right']) {
      for (const [id, p] of [
        ['fox-star', 0.48],
        ['fox-hide', 0.35],
        ['elf-gifts', 0.42],
        ['cat-ambush', 0.46],
      ]) {
        const space = standingSpace(id, side, room)
        const route = snowRoute(room, id, side, { ...room, space }, growthBand(view, area))
        const shown = []
        const stage = {
          ...route,
          id,
          p,
          time: p * 10,
          side,
          ground() {},
          cue() {},
          prop() {},
          sprite(key, actor, pose, at, cy, width = route.size) {
            const u = x + at * scale
            shown.push(u)
            assert.ok(u >= Math.max(14, 0.28 * width * scale), [id, w, side, u, width].join(' '))
          },
        }
        if (id === 'cat-ambush') playCat(stage)
        else playForest(stage)
        assert.ok(shown.length, id)
      }
      const skyRoom = gramophone.top - top - Math.min(14, h * 0.028)
      for (const time of [2.4, 3.8, 5.1]) {
        const pose = cloudFlight({ ...room, side, skyRoom, time, duration: 8100, size: room.airSize })
        const head = y + (top + pose.y - 0.42 * pose.width) * scale
        assert.ok(head > top - 12, [w, side, head, top].join(' '))
      }
    }
  }
})

test('Safe insets move the tree without displacing the painted banks', () => {
  const view = { mapWidth: 1672, mapHeight: 941, h: 700, rail: 120, treeWidth: 480 }
  for (const w of [1620, 1672, 1724]) {
    const left = standingSpace('fox-hide', 'left', { ...view, w })
    const right = standingSpace('fox-hide', 'right', { ...view, w })
    assert.equal(left.edge, 354)
    assert.equal(w - right.edge, 1672 - 340)
    assert.equal(left.crown + 0.42 * view.treeWidth, w / 2)
    assert.equal(right.crown, left.crown)
  }
})

test('The keeper clears the controls and boughs at fit and through a gentle zoom', () => {
  const w = 734,
    h = 650,
    rail = 87.2
  const map = { left: 0, top: 0, width: w, height: 806 }
  const view = { left: rail, width: w - 2 * rail, top: 59, height: h }
  const buttons = { width: 74, right: rail }
  const project = (size) =>
    fieldProjection(projection(view.width / h, 140, { size }), view, map, buttons)
  const field = project()
  const { treeWidth, horn } = field
  const gramophone = {
    left: horn.x - horn.size / 2,
    right: horn.x + horn.size / 2,
    top: horn.y - horn.size / 2,
    bottom: horn.y + horn.size / 2,
  }
  const buttonsBottom = 479
  const base = {
    ...map,
    mapWidth: map.width,
    mapHeight: map.height,
    top: view.top,
    w,
    h,
    rail,
    treeWidth,
    gramophone,
    buttonsBottom,
    buttonClearance: Math.max(0, buttonsBottom + 0.07 * h - gramophone.bottom),
    growth: { left: 257, right: 477, top: 715 },
  }
  const layout = { ...base, ...clearing(base) }
  for (const side of ['left', 'right']) {
    const id = 'keeper-hello'
    const space = standingSpace(id, side, layout)
    const { stop, size, floor, slope } = snowRoute(
      layout,
      id,
      side,
      { ...layout, space },
      growthBand(view, map),
    )
    assert.ok(size >= 0.85 * layout.size)
    const left = side === 'left'
    const x = left ? stop : w - stop
    const fit = treeWidth / (h * 0.8)
    const offset = (stop - (w / 2 - 0.42 * treeWidth)) / size
    for (const zoom of [fit, fit * 1.1, fit * 1.2, fit * 1.25, 0.72, 0.96, 1.067, 1.68]) {
      const f = project(zoom)
      const mark = f.x + x * f.scale
      const feet = f.y + f.scale * (view.top + floor + slope(x))
      const reach = size * f.scale
      const edge = left ? f.plant.left + 0.08 * f.plant.width : w - (f.plant.left + 0.92 * f.plant.width)
      const centre = left ? mark : w - mark
      // Even if a close-up crops this bank, the guest and branch must
      // keep exactly the same spacing in units of the actor's height.
      assert.ok(Math.abs((centre - edge) / reach - offset) < 1e-8)
      assert.ok(centre + 0.53 * reach < edge, side + ' mitten at ' + zoom)
      if (zoom > fit * 1.25) continue
      assert.ok(centre > 0.23 * reach, side + ' face at ' + zoom)
      if (left)
        assert.ok(
          feet - 1.42 * reach > buttonsBottom || mark - 0.26 * reach > rail,
          'cap clear of the last button',
        )
      assert.ok(feet < base.growth.top, 'boots above the growth bar')
    }
  }
})

test('Rolling snow and running paws cannot move each other’s live prints', () => {
  const history = snowHistory('cat', 'left')
  const track = snowTracks(undefined, history)
  const previous = new Map()
  for (let i = 0; i < 60; i++) {
    const time = i * 0.11
    for (const [j, key] of ['kitten', 'snow'].entries()) {
      // The rolling snowball cuts a continuous furrow between impulses.
      const x = i * (j ? 6 : 19)
      track.touch(key, time, x, 301 + j, 20, 0, 1)
      history.glide(key, { x, y: 301 + j, width: 20, lift: 0, opacity: 1, profile: bearing(key) }, time)
    }
    const visible = new Map()
    track.paint(time, (id, texture, x, y) => {
      if (texture === 'hollow') visible.set(id, { x, y })
    })
    for (const [id, mark] of previous) {
      if (time - mark.born < fillSeconds.snow - 1e-6)
        assert.deepEqual(visible.get(id), { x: mark.x, y: mark.y })
      else previous.delete(id)
    }
    for (const [id, mark] of visible) if (!previous.has(id)) previous.set(id, { ...mark, born: time })
    if (i === 8) assert.equal(visible.size, 8)
    assert.ok(visible.size <= 46)
  }
  track.clear()
})

test('Powder appears at impact, stays on the snow, fades, and resets on rotation', () => {
  const track = snowTracks()
  const feet = (t, x, height) => track.touch('bunny', t, x, 240, 40, height, 1)
  const show = (time) => {
    const rendered = []
    track.paint(time, (...args) => rendered.push(args))
    return rendered
  }
  for (let i = 0; i < 6; i++) feet(i / 20, 55 + i * 3, 15)
  assert.deepEqual(show(0.26), [])
  feet(0.3, 74, 0)
  assert.equal(show(0.3).length, 2)
  feet(0.41, 105, 4)
  const mark = show(0.75)
  assert.equal(mark.length, 1)
  assert.deepEqual(mark[0].slice(1, 4), ['hollow', 74, 240])
  assert.ok(show(1.25)[0][5] < mark[0][5])
  assert.deepEqual(show(0.31 + fillSeconds.snow), [])
  track.clear()
  assert.deepEqual(show(0.3), [])
  // A skate impact without blade movement throws dust but never stamps
  // a second hollow on top of the continuous groove.
  for (let i = 0; i < 75; i++) track.touch('skater', i / 30, i * 5, 220, 35, 0, 1)
  assert.ok(show(2.5).length > 0 && show(2.5).every((item) => item[1] === 'powder'))
  track.clear()
  assert.deepEqual(show(2.5), [])
})

test('A planted boot settles once. A lifted boot and cane cannot repeat its footprint', () => {
  const track = snowTracks()
  const touch = (key, t, lift) => track.touch(key, t, 80, 207, 18, lift, 1)
  for (const t of [0, 0.1, 0.2, 0.3]) {
    assert.equal(touch('model-left', t, 4), 0)
    assert.equal(touch('model-right', t, 0), 0)
    assert.equal(touch('model-cane', t, 3), 0)
  }
  const peak = touch('model-left', 0.34, 0)
  assert.ok(peak > 0)
  assert.equal(touch('model-cane', 0.34, 0), 0)
  assert.ok(touch('model-left', 0.46, 0) < peak)
  assert.equal(touch('model-left', 0.6, 0), 0)
  const marks = []
  track.paint(0.6, (_, texture) => marks.push(texture))
  assert.deepEqual(marks, ['powder', 'hollow'])
})

test('The rolling snowball bears on the snow through both directions of rotation', async () => {
  const {
    data,
    info: { width, height },
  } = await sharp(panorama('art/snowball'))
    .extractChannel('alpha')
    .raw()
    .toBuffer({ resolveWithObject: true })
  // Measure only the contour. CSS centres the non-square art with object-fit: contain.
  const contour = []
  for (let i = 0; i < data.length; i++) {
    if (data[i] < 128 || [i - 1, i + 1, i - width, i + width].every((j) => data[j] >= 128)) continue
    contour.push([(i % width) + 0.5 - width / 2, Math.floor(i / width) + 0.5 - height / 2])
  }
  const stage = {
    floor: 400,
    ground(key, x, y, d, lift, opacity, origin) {
      this.pad = { x, d }
      assert.equal(origin, 100)
      assert.equal(lift, 0)
    },
    prop(key, art, x, y, d, angle) {
      assert.equal(art, 'snowball')
      const r = (angle * Math.PI) / 180
      const sin = Math.sin(r),
        cos = Math.cos(r)
      const low = Math.max(...contour.map(([u, v]) => u * sin + v * cos))
      assert.ok(Math.abs(y + ((low + 0.5) * d) / width - this.floor) < 0.65)
      assert.ok(
        contour.some(
          ([u, v]) =>
            u * sin + v * cos > low - 1 &&
            Math.abs(x + ((u * cos - v * sin) * d) / width - this.pad.x) < this.pad.d / 2,
        ),
      )
    },
  }
  for (let deg = -360; deg <= 360; deg += 5) packedSnow(stage, 'drift', 100, 115, deg)
})
