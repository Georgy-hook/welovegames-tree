import test from 'node:test'
import assert from 'node:assert/strict'
import { WORLD_TREE } from '../shared/ornaments.mjs'
import { growth } from '../src/tree/growth.js'
import { arrange, arrangeView } from '../src/tree/layout.js'
import {
  clearance,
  distance2,
  growthTargets,
  minGap,
  neighbourhood,
  seats,
} from '../src/tree/perches.js'
import { snowExposure } from '../src/tree/needles.js'

// Straight-line reference without whorl or angular pruning.
function allPairs(branches) {
  const tips = branches.map(({ yaw, pitch, length, needles, origin }) => ({
    x: Math.sin(yaw),
    z: Math.cos(yaw),
    span: (length + needles * 0.62) * Math.sin(pitch),
    slope: pitch > 1 ? 1 / Math.tan(pitch) : 0,
    height: pitch > 1 ? origin : origin + length,
    width2: (needles * 0.68) ** 2,
    needles,
  }))
  return tips.map((tip) => {
    const x = tip.span * tip.x
    const z = tip.span * tip.z
    const y = tip.height + tip.span * tip.slope
    let cover = 0
    for (const other of tips) {
      if (other === tip) continue
      const along = Math.max(0, Math.min(other.span, x * other.x + z * other.z))
      const distance = (x - along * other.x) ** 2 + (z - along * other.z) ** 2
      const above = (other.height + other.slope * along - y) / other.needles
      if (distance < other.width2 && above > 0) {
        cover = Math.max(cover, Math.min(1, above * 2) * (1 - distance / other.width2))
      }
    }
    return 1 - cover
  })
}

test('snow coverage equals all-pairs interception after growth, mutation and near the trunk', () => {
  for (const tree of [
    { ...WORLD_TREE, height: 110 },
    { ...WORLD_TREE, height: 3960 },
    { ...WORLD_TREE, height: 12960 },
    { species: 'pine', crown: 'spire', height: 3960 },
    { species: 'spruce', crown: 'cushion', height: 12960 },
  ]) {
    const { branches } = growth(tree)
    assert.deepEqual(snowExposure(branches), allPairs(branches))
  }
  // An opposing branch can still shade a short shoot near the axis.
  const short = { yaw: 0, pitch: Math.PI / 2, length: 1, needles: 1, origin: 1 }
  const opposing = { ...short, yaw: Math.PI, needles: 3, origin: 4 }
  const overlap = [short, opposing]
  assert.deepEqual(snowExposure(overlap), allPairs(overlap))
  assert.ok(snowExposure(overlap)[0] < 1)
})

test('crowded repairs match a full nearest-hook search at cell boundaries and beyond the first neighbours', () => {
  const tree = growth({ ...WORLD_TREE, height: 3960 })
  const items = Array.from({ length: 48 }, (_, id) => ({
    id,
    x: id % 3 === 0 ? 0.375 : 0.5,
    y: id % 3 === 0 ? 0.4 : 0.55,
    placedHeight: tree.height,
  }))
  const { diameter, positions } = arrangeView(items, tree)
  const target = growthTargets(items, tree, diameter)
  assert.ok(target.every((p) => p.branchIndex === undefined))
  const hooks = seats(tree, diameter)
  const taken = []
  const clear = clearance(taken, minGap(diameter) ** 2, neighbourhood(diameter) ** 2)
  const distances = []
  for (const [i, p] of target.entries()) {
    let closest,
      score = Infinity
    for (const hook of hooks) {
      const d = distance2(hook, p)
      if (d < score && clear(hook)) {
        closest = hook
        score = d
      }
    }
    assert.deepEqual(positions[i].point, closest)
    taken.push(closest)
    distances.push(score)
  }
  assert.ok(Math.min(...distances) < 0.05 ** 2)
  assert.ok(Math.max(...distances) > 0.05 ** 2)
  assert.deepEqual(arrange(items, tree.height, null, tree).positions, positions)
})
