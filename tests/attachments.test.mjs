import assert from 'node:assert/strict'
import { test } from 'node:test'
import { anchor, reach } from '../src/tree/attachments.js'
import { tiers } from '../src/tree/growth.js'
import { findRoom } from '../server/placement.mjs'

test('ornament keeps its branch tier and proportional reach as new tiers sprout', () => {
  const item = { x: 0.575, y: 0.36, placedHeight: 110 }
  for (const height of [110, 120, 130, 200, 600, 9000]) {
    const { x, y } = anchor(item, height)
    assert.ok(Math.abs((x - 0.5) / reach(y) - (item.x - 0.5) / reach(item.y)) < 1e-8)
    assert.ok(Math.abs((0.87 - y) * (tiers(height) - 1) - (0.87 - item.y) * (tiers(110) - 1)) < 1e-8)
  }
})
test('sharing 150 copies from the same branch distributes them across the tree', () => {
  const world = { items: [], height: 4000 }
  const input = { x: 0.5, y: 0.55 }
  for (let i = 0; i < 150; i++) {
    const p = findRoom(input, world)
    assert.ok(p.y >= 0.17 && p.y <= 0.87 && Math.abs(p.x - 0.5) <= reach(p.y))
    world.items.push({ ...p, placedHeight: world.height })
  }
  assert.deepEqual(world.items[0], { ...input, placedHeight: 4000 })
  assert.equal(world.items.filter((p) => p.x === 0.5 && p.y === 0.55).length, 1)
})
