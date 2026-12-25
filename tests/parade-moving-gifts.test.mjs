import assert from 'node:assert/strict'
import { test } from 'node:test'
import { WORLD_TREE } from '../shared/ornaments.mjs'
import { growthBand, passParcels } from '../src/parade/giftLane.js'
import { maxSize, projection } from '../src/tree/cameraMath.js'
import { fieldProjection } from '../src/tree/fieldCamera.js'
import { packages, pitch, presentLayout } from '../src/tree/presentLayout.js'
import { createRock } from '../src/tree/presentMotion.js'

const screens = [
  [390, 844, 219, 484, 0],
  [480, 280, 56, 135, 81],
  [640, 360, 56, 215, 81],
  [1024, 768, 92, 551, 106],
  [1366, 768, 93, 529, 139],
  [3440, 1440, 109, 1168, 154],
]

function frame([width, height, top, h, rail]) {
  const map = { left: 18, top: 26, width, height }
  const view = { left: map.left + rail, top: map.top + top, width: width - 2 * rail, height: h }
  const controls = { width: rail || width * 0.73, right: map.left + (rail || width * 0.76) }
  return { map, view, controls }
}

// Project the tilted lid corners and the knot independently of the lane.
function envelope({ shape, x, width, top, yaw }) {
  const { lid, depth, height } = packages[shape]
  const round = shape === 'Round'
  const half = round ? 0.5 : 0.5 * (Math.cos(yaw) + depth * Math.abs(Math.sin(yaw)))
  let left = x - width * half,
    right = x + width * half,
    high = top
  for (const direction of [-1, 1]) {
    const rock = createRock()
    rock.tap(0, direction)
    rock.tap(35, direction)
    for (const time of [65, 87, 100, 145]) {
      const pose = rock.sample(time, yaw, depth / 0.95, round)
      const center = x + width * (0.95 * pose.x - lid * Math.sin(pose.angle))
      const span = width * half * Math.cos(pose.angle)
      left = Math.min(left, center - span)
      right = Math.max(right, center + span)
      const rise = 0.95 * pose.y + height * (Math.cos(pose.angle) - 1)
      high = Math.max(high, top + width * rise * Math.cos(pitch))
    }
  }
  return { left, right, high }
}

test('One lane covers an instant five-gift unlock, growth, mutation and continuous camera travel', () => {
  for (const screen of screens) {
    const { map, view, controls } = frame(screen)
    const ratio = view.width / view.height
    for (const seed of [WORLD_TREE.seed, 1, 42]) {
      const band = growthBand(view, map, controls, seed)
      const rows = [0.76, 0.89, 1].map((spread) => presentLayout(seed, 5, spread).map(envelope))
      const stage = { size: 55, floor: view.height, slope: () => 0 }
      passParcels(stage, 'cat-chase', 'right', band)
      for (const cm of [110, 150, 220, 350, 540, 880, 1200, 1760, Infinity]) {
        for (let i = 0; i <= 23; i++) {
          const size = (maxSize * i) / 23
          for (const side of [-1, 0, 1]) {
            const page = side ? 0 : i / 23
            const camera = projection(ratio, cm, { size, side, page })
            const field = fieldProjection(camera, view, map, controls)
            const unit = field.plant.height / (100 * field.scale)
            const center = (field.plant.left + field.plant.width / 2 - field.x) / field.scale
            const base =
              (field.plant.top + field.plant.height - field.y) / field.scale - (view.top - map.top)
            for (const row of rows) {
              for (let j = 0; j < row.length; j++) {
                const left = center + unit * row[j].left
                const right = center + unit * row[j].right
                const high = base - unit * row[j].high
                const box = band[j]
                if (left < box.left || right > box.right || high < box.ceiling)
                  assert.fail([map.width, seed, cm, size, side, j].join(' '))
                // Both paws must clear even the leading edge, regardless of direction.
                const foot = 0.7 * stage.size
                assert.ok(stage.floor + stage.slope(left - foot) <= high - 2 + 1e-6)
                assert.ok(stage.floor + stage.slope(right + foot) <= high - 2 + 1e-6)
              }
            }
          }
        }
      }
    }
  }
})

test('World gifts use the shared seed even before any gift is mounted', () => {
  const { view, map, controls } = frame(screens[0])
  const band = growthBand(view, map, controls)
  assert.equal(band.length, 5)
  assert.deepEqual(band, growthBand(view, map, controls, WORLD_TREE.seed))
  assert.notDeepEqual(band, growthBand(view, map, controls, 42))
  assert.equal(growthBand({ ...view, height: 0 }, map, controls), undefined)
})
