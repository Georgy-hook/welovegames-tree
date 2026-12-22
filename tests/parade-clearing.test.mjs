import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { clearing, dockEntrance } from '../src/parade/clearing.js'
import { packedSnow } from '../src/parade/forestMotion.js'
import { snowTracks } from '../src/parade/snow.js'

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
  assert.deepEqual(show(1.25), [])
  track.clear()
  assert.deepEqual(show(0.3), [])
  for (let i = 0; i < 75; i++) track.touch('skater', i / 30, i * 5, 220, 35, 0, 1)
  assert.ok(show(2.5).length <= 8)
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
