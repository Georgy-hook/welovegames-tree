import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { scenes } from '../src/parade/catalog.js'
import { parcel, playSky } from '../src/parade/sky.js'
import { snowTracks } from '../src/parade/snow.js'

const layouts = [
  { w: 390, h: 484, floor: 325, size: 78, stop: 51, skyRoom: 191 },
  { w: 844, h: 174, floor: 151, size: 44, stop: 154 },
  { w: 1366, h: 529, floor: 458, size: 135, stop: 441, sideControls: true },
]

function delivery(id, layout, side) {
  const scene = scenes.find((entry) => entry.id === id)
  const frame = {}
  const stage = {
    ...scene,
    ...layout,
    side,
    cue(type, p) {
      frame.at = (p * scene.duration) / 1000
    },
    sprite() {},
    model() {},
    ground(key, x, y, width, lift, opacity, origin) {
      Object.assign(frame, { key, x, y, width, lift, opacity, origin })
    },
    prop(key, art, x, y, width, angle, opacity, origin) {
      Object.assign(frame, { art, bodyY: y, diameter: width, angle, bodyOrigin: origin })
    },
  }
  return (time) => {
    stage.time = time
    stage.p = (time * 1000) / scene.duration
    playSky(stage)
    return frame
  }
}

// Treat the lower edge of each opaque pixel as the visible silhouette.
// The stage flips both spin and artwork on a right-hand entrance, except
// for the middle parcel of the elf's tower which keeps its original face.
async function silhouette(art) {
  const path = fileURLToPath(new URL('../public/art/' + art + '.webp', import.meta.url))
  const {
    data,
    info: { width: w, height: h },
  } = await sharp(path).extractChannel(3).raw().toBuffer({ resolveWithObject: true })
  const points = []
  for (let x = 0; x < w; x++) {
    let first = h,
      last = -1
    for (let y = 0; y < h; y++)
      if (data[y * w + x] >= 128) {
        first = Math.min(first, y)
        last = y
      }
    if (last >= 0) points.push([x + 0.5 - w / 2, first - h / 2], [x + 0.5 - w / 2, last + 1 - h / 2])
  }
  return (angle, side) => {
    const rad = ((angle * Math.PI) / 180) * (side === 'right' ? -1 : 1)
    const flip = side === 'right' && art !== 'box' ? -1 : 1
    const c = Math.cos(rad),
      s = Math.sin(rad) * flip
    let bottom = -Infinity
    for (const [x, y] of points) bottom = Math.max(bottom, x * s + y * c)
    return bottom / Math.max(w, h)
  }
}

test('Both edges of a delivery meet the actual alpha contour at impact and after settling', async () => {
  for (const [id, art] of [
    ['santa-gift', 'gift'],
    ['airmail-letter', 'mail'],
  ]) {
    const extent = await silhouette(art)
    for (const side of ['left', 'right']) {
      const sample = delivery(id, layouts[2], side)
      const { at } = sample(0)
      for (const dt of [0, 0.064, 0.47, 0.77, 1.2]) {
        const { origin, bodyOrigin, y, bodyY, angle, diameter, lift } = sample(at + dt)
        const gap = y - bodyY - diameter * extent(angle, side)
        assert.ok(Math.abs(gap - lift) < 0.25, id + ' ' + side + ' ' + dt + 's')
        assert.equal(bodyOrigin, origin, 'same bank and slope')
      }
    }
  }
  const extent = await silhouette('box')
  for (const side of ['left', 'right']) {
    const floor = 430,
      diameter = 68
    const stage = {
      side,
      floor,
      prop(key, art, x, y, d, angle) {
        assert.ok(Math.abs(floor - y - d * extent(angle, side)) < 0.32, side + ' ' + angle)
      },
    }
    for (const angle of [270, 354, 360, 366])
      parcel(stage, 'parcel1', 'box', 58, floor - 0.43 * diameter, diameter, angle)
  }
})

test('The first landing and rebound cannot fall between frames at 12 to 60 Hz', () => {
  for (const layout of layouts)
    for (const side of ['left', 'right'])
      for (const id of ['santa-gift', 'airmail-letter']) {
        const sample = delivery(id, layout, side)
        const { at } = sample(0)
        for (const fps of [12, 15, 24, 30, 60])
          for (const phase of [0.05, 0.36, 0.63, 0.94]) {
            const contacts = []
            let delta
            const tracks = snowTracks(() => contacts.push(delta))
            for (let i = -fps; i < 1.3 * fps; i++) {
              delta = (i + phase) / fps
              const time = at + delta
              const { key, x, y, width, lift, opacity } = sample(time)
              tracks.touch(key, time, side === 'left' ? x : layout.w - x, y, width, lift, opacity)
            }
            const label = [id, layout.w, side, fps, phase, contacts].join(' ')
            assert.ok(Math.abs(contacts[0]) <= 1 / fps + 0.012, label)
            if (id === 'santa-gift') {
              assert.ok(Math.abs(contacts[1] - 0.089 * 8.6) <= 1 / fps + 0.025, label)
              const first = sample(at + 0.4).lift
              const next = sample(at + 0.97).lift
              assert.ok(first > next && next > 0, label)
            } else assert.equal(contacts.length, 1, label)
            assert.ok(sample(at + 1.23).lift < 1e-6, label)
          }
      }
})
