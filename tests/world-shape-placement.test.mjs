import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findRoom } from '../server/placement.mjs'
import { treeLimit, WORLD_TREE } from '../shared/ornaments.mjs'
import { mutations } from '../shared/world-lab.mjs'
import { growth } from '../src/tree/growth.js'
import { arrange, arrangeView } from '../src/tree/layout.js'

function check(world) {
  const { items, height, genome } = world
  const model = growth({ ...WORLD_TREE, ...genome, seed: WORLD_TREE.seed, height })
  const { x, y } = arrange(items, height, { id: 'incoming' }, model).suggest()
  const place = findRoom(world)
  assert.deepEqual(place, { x, y })
  return place
}

test('A vote can change the hooks at the same height, even with partial or recycled genomes', () => {
  const world = { height: 440, items: [] }
  const initial = check(world)
  const genome = { species: 'pine' }
  world.genome = genome
  const pine = check(world)
  assert.notDeepEqual(pine, initial)
  genome.crown = 'bell'
  const bell = check(world)
  assert.notDeepEqual(bell, pine)
  Object.assign(genome, { color: 'blue', secondary: 'orange', tips: 'ruby', seed: 1, height: 110 })
  assert.deepEqual(check(world), bell)
  world.genome = { crown: 'bell' }
  check(world)
  world.genome = { color: 'violet' }
  assert.deepEqual(check(world), initial)
  delete world.genome
  assert.deepEqual(check(world), initial)
})

test('Mixed historical hooks survive a new silhouette and leave the last shared slot usable', () => {
  const height = 3960
  const count = treeLimit(height) - 1
  const items = []
  // Create three batches of real saved hooks without replaying every share.
  for (const [cm, genome, total] of [
    [110, {}, 12],
    [880, { species: 'pine', crown: 'bell' }, 72],
    [height, { species: 'spruce', crown: 'cushion' }, count],
  ]) {
    const model = growth({ ...WORLD_TREE, ...genome, height: cm })
    const batch = Array.from({ length: total - items.length }, (_, i) => ({
      id: String(items.length + i),
      x: 0.5,
      y: 0.55,
      placedHeight: cm,
    }))
    const { positions } = arrange([...items, ...batch], cm, null, model)
    for (const { item, point } of positions.slice(items.length))
      items.push(Object.freeze({ ...item, x: point.x, y: point.y }))
  }
  const world = { height, items: Object.freeze(items), genome: { species: 'spruce', crown: 'cushion' } }
  check(world)
  world.genome = { species: 'pine', crown: 'spire', color: 'orange', tips: 'frost', secondary: 'blue' }
  const hook = check(world)
  assert.deepEqual(check(world), hook)
  const incoming = { id: 'incoming', placedHeight: height, ...hook }
  const model = growth({ ...WORLD_TREE, ...world.genome, height })
  const { positions } = arrangeView([...items, incoming], model)
  assert.equal(positions.length, count + 1)
  assert.ok(positions.every(({ point }) => point.branchIndex != null))
  assert.equal(new Set(positions.map(({ point }) => point.x + '/' + point.y)).size, count + 1)
  const { x, y } = positions.at(-1).point
  assert.deepEqual({ x, y }, hook)
  check({ ...world, height: height + 10 })
  const full = [...items, incoming]
  for (const { genome, key } of mutations) {
    const changed = growth({ ...WORLD_TREE, ...genome, height })
    const slots = arrangeView(full, changed).positions
    assert.deepEqual(
      slots.map(({ item }) => item.id),
      full.map((item) => item.id),
      key,
    )
    assert.ok(
      slots.every(({ point }) => point.branchIndex != null),
      key,
    )
    assert.equal(new Set(slots.map(({ point }) => point.x + '/' + point.y)).size, full.length, key)
  }
})

test('A legacy item called copy still occupies its hook', () => {
  const world = { height: 110, items: [] }
  const first = check(world)
  world.items.push({ id: 'copy', ...first, placedHeight: world.height })
  assert.notDeepEqual(check(world), first)
})
