import { test } from 'node:test'
import assert from 'node:assert/strict'
import { intervalFor, size } from '../shared/snake.mjs'
import { finishTime, swallowTime } from '../src/games/arcadeProgress.js'
import { carryFace, swallowPose, swell } from '../src/games/snakeBite.js'
import { delta, makeTrail, sampleTrail, steps } from '../src/games/snakePath.js'

// Two corners on the outside of the board cross both seams. Compare with
// the actual curved trail at sub-cell resolution, even mid-glide.
const bend = { tick: 5, body: [12, 0, 11, 143, 142, 141], dir: 2, previousTail: 140 }
const meal = { last: (bend.body.length - 1) * steps, dx: 0, dy: 1, duration: 570 }

test('a meal follows painted links around both seams without cutting across the rink', () => {
  const path = makeTrail(bend)
  let acrossX = false,
    acrossY = false
  for (const phase of [0, 0.3, 0.95, 1]) {
    const samples = path.pieces.map(({ i }) => sampleTrail(path, i, phase))
    let previous
    for (let time = 0; time < meal.duration; time += 4) {
      const pose = swallowPose(meal, time, samples, 0, 0)
      const { x, y, wx, wy, index, intake } = pose
      assert(x >= 0 && x < size && y >= 0 && y < size)
      if (wx) acrossX = true
      if (wy) acrossY = true
      if (intake) continue
      const joint = samples[Math.round(index)]
      assert(Math.hypot(delta(x, joint.x + 0.5), delta(y, joint.y + 0.5)) < 0.18)
      if (previous) {
        assert(index > previous.index)
        assert(Math.hypot(delta(previous.x, x), delta(previous.y, y)) < 0.06)
      }
      previous = pose
    }
    assert(previous.index > meal.last - 0.2 && previous.opacity < 0.1)
    assert.equal(swallowPose(meal, meal.duration, samples, 0, 0), undefined)
  }
  assert(acrossX && acrossY)
})

test('a moving carriage and a stationary trail show the same bite, including a split at a corner', () => {
  const samples = Array.from({ length: meal.last + 1 }, (_, i) => ({ x: 10 - i / steps, y: 0 }))
  const shifted = samples.map(({ x, y }) => ({ x: x + 0.8, y: y - 0.4 }))
  const layer = { style: {}, children: Array.from({ length: 4 }, () => ({ style: {}, hidden: false })) }
  for (let t = 0; t < meal.duration; t += 10) {
    const a = swallowPose(meal, t, samples, 0.8, -0.4)
    const b = swallowPose(meal, t, shifted, 0, 0)
    assert(Math.abs(a.x + 0.8 - b.x) < 1e-8)
    assert(Math.abs(a.y - 0.4 - b.y) < 1e-8)
    assert.deepEqual([a.wx, a.wy], [b.wx, b.wy])
    carryFace(layer, a)
    assert.equal(layer.children.filter((c) => !c.hidden).length, (a.wx ? 2 : 1) * (a.wy ? 2 : 1))
  }
})

test('a leaf or a shield cut never pulls the swelling back or leaves a stretched link', () => {
  const path = makeTrail(bend)
  const samples = path.pieces.map(({ i }) => sampleTrail(path, i, 1))
  const trimmed = samples.slice(0, 3 * steps + 1)
  const before = swallowPose(meal, 280, samples, 0, 0)
  const after = swallowPose(meal, 281, trimmed, 0, 0)
  assert(after.index > before.index)
  assert.equal(swallowPose(meal, 410, trimmed, 0, 0), undefined)
  const parts = path.pieces.map(({ copies, part }) => ({
    part,
    nodes: copies.map(() => ({ node: { firstElementChild: { style: {} } } })),
  }))
  swell(parts, 3, 3)
  assert(parts[3].nodes.every(({ node }) => node.firstElementChild.style.transform))
  swell(parts, 11, 3)
  assert(parts[3].nodes.every(({ node }) => !node.firstElementChild.style.transform))
  swell(parts, null, 11)
  assert(parts.every((p) => p.nodes.every(({ node }) => !node.firstElementChild.style.transform)))
})

test('the last meal can reach the tip before the result, with a shorter hold for reduced motion', (t) => {
  globalThis.document = { documentElement: { dataset: {} } }
  globalThis.window = { matchMedia: () => ({ matches: false }) }
  t.after(() => {
    delete globalThis.window
    delete globalThis.document
  })
  for (const medal of [true, false]) {
    for (const length of [5, 10, 15]) {
      const final = {
        kind: 'snake',
        grew: true,
        body: Array(length),
        interval: intervalFor(medal, 10, 0),
      }
      const duration = swallowTime(final)
      assert(duration < 3 * final.interval)
      assert(finishTime(final, 123) >= duration + 123)
      document.documentElement.dataset.motion = 'off'
      assert(finishTime(final, 123) < duration)
      document.documentElement.dataset.motion = 'on'
    }
  }
})
