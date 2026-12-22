import assert from 'node:assert/strict'
import { test } from 'node:test'
import { anchor, reach } from '../src/tree/attachments.js'
import { tiers } from '../src/tree/growth.js'
import { branchPoint, findRoom } from '../server/placement.mjs'
import { treeLimit, WORLD_TREE } from '../shared/ornaments.mjs'
import { growth } from '../src/tree/growth.js'
import { arrange } from '../src/tree/layout.js'
import { distance2 } from '../src/tree/perches.js'

test('ornament keeps its branch tier and proportional reach as new tiers sprout', () => {
  const item = { x: 0.575, y: 0.36, placedHeight: 110 }
  for (const height of [110, 120, 130, 200, 600, 9000]) {
    const { x, y } = anchor(item, height)
    assert.ok(Math.abs((x - 0.5) / reach(y) - (item.x - 0.5) / reach(item.y)) < 1e-8)
    assert.ok(Math.abs((0.87 - y) * (tiers(height) - 1) - (0.87 - item.y) * (tiers(110) - 1)) < 1e-8)
  }
})
test('sharing 150 copies spreads them over real front branches as new tiers open', () => {
  const world = { ...WORLD_TREE, items: [], height: 110 }
  for (let i = 0; i < 150; i++) {
    while (treeLimit(world.height) <= i) world.height += 10
    const p = findRoom(world)
    assert.ok(p.y >= 0.17 && p.y <= 0.87 && Math.abs(p.x - 0.5) <= reach(p.y))
    world.items.push({ ...p, id: i, placedHeight: world.height })
    const { positions } = arrange(world.items, world.height, null, growth(world))
    assert.ok(distance2(positions.at(-1).point, p) < 1e-16)
    assert.ok(positions.at(-1).point.branchIndex != null)
    if (i === 11) {
      for (const side of [-1, 1])
        for (const half of [-1, 1])
          assert.ok(
            positions.some(({ point }) => (point.x - 0.5) * side > 0 && (point.y - 0.55) * half > 0),
          )
    }
  }
  assert.equal(new Set(world.items.map(({ x, y }) => x + '/' + y)).size, 150)
})

test('every under-limit tree has a usable suggestion even when the same branch is requested repeatedly', () => {
  const aim = { x: 0.5, y: 0.4 }
  for (const species of ['fir', 'spruce', 'pine']) {
    for (const seed of [0, 1, 3, 4]) {
      const tree = { items: [], seed, species }
      for (const height of [110, 150, 220, 440, 880, 1760, 3960]) {
        tree.height = height
        const model = growth(tree)
        while (tree.items.length < treeLimit(height)) {
          const item = { id: tree.items.length, x: null, y: null }
          const layout = arrange(tree.items, height, item, model)
          const p = layout.nearest(aim)
          assert.equal(layout.blocked(p), false)
          assert.ok(p.branchIndex != null)
          if (tree.items.length === treeLimit(height) - 1) {
            assert.deepEqual(branchPoint(tree, item, p), { x: p.x, y: p.y, repairs: [] })
            assert.ok(layout.blocked(layout.positions[0].point))
            const hint = layout.alternative(layout.positions[0].point)
            assert.equal(layout.blocked(hint), false)
            assert.deepEqual(branchPoint(tree, item, hint), { x: hint.x, y: hint.y, repairs: [] })
          }
          tree.items.push({ ...item, x: p.x, y: p.y, placedHeight: height })
          const result = arrange(tree.items, height, null, model)
          assert.ok(distance2(result.positions.at(-1).point, p) < 1e-16)
        }
      }
    }
  }
})
