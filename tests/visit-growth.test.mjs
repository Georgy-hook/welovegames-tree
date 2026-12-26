import test from 'node:test'
import assert from 'node:assert/strict'
import { projection } from '../src/tree/cameraMath.js'
import { glassMount } from '../src/tree/hitPose.js'
import { glassBounds, guidePosition, nextReading, visitChanged } from '../src/tree/growthGuide.js'

const guest = { id: 'ice', from: 110, to: 150, newIds: new Set() }

test('a guest pulse needs an actual change on exactly the tree in view', () => {
  assert.equal(visitChanged('ice', 150, guest), true)
  assert.equal(visitChanged('ice', 150, { ...guest, from: 150, newIds: new Set(['bauble']) }), true)
  assert.equal(visitChanged('ice', 150, { ...guest, from: 150 }), false)
  for (const key of ['my', 'world']) assert.equal(visitChanged(key, 150, { ...guest, id: key }), false)
  assert.equal(visitChanged('oak', 150, guest), false)
  assert.equal(visitChanged('ice', 140, guest), false)
  assert.equal(visitChanged('ice', 150, null), false)
  for (const from of [0, -1, 150.1, 170, NaN, '110']) {
    assert.equal(visitChanged('ice', 150, { ...guest, from, newIds: new Set(['toy']) }), false)
  }
})

test('the reading avoids the mobile and 3D glass mounts, including the new ornament star', () => {
  const frame = { left: 35, top: 98, width: 320, height: 400 }
  // The flat fallback exposes percentages. The same seat on the GPU
  // is stored from the hook in upward coordinates.
  const button = { style: { left: '62.5%', top: '25%', width: '10%' } }
  const seat = glassMount(button)
  const flat = glassBounds(frame, seat, false)
  const fresh = glassBounds(frame, { x: 10, y: 79, size: 8 }, true)
  assert.equal((flat.left + flat.right) / 2, 235)
  assert.equal((flat.top + flat.bottom) / 2, 198)
  assert.ok(
    fresh.left < flat.left &&
      fresh.right > flat.right &&
      fresh.top < flat.top &&
      fresh.bottom > flat.bottom,
  )
})

const labels = [
  { w: 117, h: 59, mid: 17 },
  { w: 91, h: 77, mid: 17, stacked: true },
  { w: 85, h: 32, mid: 17, compact: true },
]
const previous = { last: 110, visit: true }
function spot(frame, cm, obstacles) {
  const scale = projection(frame.width / frame.height, cm)
  const h = frame.height * scale.size
  const tree = {
    top: frame.top + scale.top * frame.height,
    left: frame.left + frame.width / 2 - h * 0.4,
    width: h * 0.8,
    height: h,
  }
  return guidePosition(frame, tree, previous, labels, obstacles)
}

test('return readings, including their moving tick, stay in the clearing and yield to the HUD', () => {
  for (const [width, height] of [
    [320, 239],
    [390, 484],
    [375, 576],
    [683, 235],
    [1006, 559],
    [1616, 817],
  ]) {
    const frame = { left: 27, top: 76, width, height }
    for (const cm of [120, 150, 440, 990, 1000, 1760, 14000]) {
      const chosen = spot(frame, cm, [])
      assert.ok(chosen)
      const { x, y, rise, side } = chosen
      const { w, h } = labels[chosen.compact ? 2 : chosen.stacked ? 1 : 0]
      const occupied = {
        left: x + frame.left - (side === 'right' ? 13 : 0),
        right: x + frame.left + w + (side === 'left' ? 13 : 0),
        top: y + frame.top,
        bottom: y + frame.top + h + rise,
      }
      assert.ok(occupied.left >= frame.left && occupied.right <= frame.left + width)
      assert.ok(occupied.top >= frame.top && occupied.bottom <= frame.top + height)
      const next = spot(frame, cm, [occupied])
      if (next) {
        const alt = labels[next.compact ? 2 : next.stacked ? 1 : 0]
        const l = frame.left + next.x,
          t = frame.top + next.y
        assert.ok(
          l >= occupied.right ||
            t >= occupied.bottom ||
            l + alt.w <= occupied.left ||
            t + alt.h + next.rise <= occupied.top,
        )
      }
    }
    assert.equal(spot(frame, 330, [{ left: 0, right: width + 80, top: 0, bottom: height + 140 }]), null)
  }
})

test('private taps and busy world batches keep their independent cadence', () => {
  const start = nextReading(null, 'my', 110, 0)
  const one = nextReading(start, 'my', 120, 200)
  const two = nextReading(one, 'my', 130, 550)
  assert.equal(two.reading.from, 110)
  assert.equal(two.reading.to, 130)
  assert.equal(two.reading.at, 550)
  const world = nextReading(two, 'world', 2200, 800, 130)
  assert.equal(world.reading, undefined)
  const first = nextReading(world, 'world', 2210, 1100, 130)
  const burst = nextReading(first, 'world', 2280, 1420, 130)
  assert.equal(burst.reading.at, first.reading.at)
  assert.equal(burst.reading.to, 2280)
  const quiet = nextReading(burst, 'world', 2290, first.reading.until + 50, 130)
  assert.equal(quiet.reading.at, first.reading.at)
  const personal = nextReading(quiet, 'world', 2300, first.reading.until + 200, 140)
  assert.equal(personal.reading.at, first.reading.until + 200)
})
