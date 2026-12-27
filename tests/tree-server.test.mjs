import { reach } from '../src/tree/attachments.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createStore } from '../server/store.mjs'
import { hybrid } from '../src/social/directory.js'
import { graftPreview } from '../shared/genes.mjs'
import { shapes } from '../shared/baubles.mjs'
import { treeLimit, treeSpace } from '../shared/ornaments.mjs'
import { arrange } from '../src/tree/layout.js'
import { growth } from '../src/tree/growth.js'

function setup(t, rolls) {
  const store = createStore(':memory:', [], undefined, undefined, rolls && (() => rolls.shift()))
  t.after(() => store.close())
  return { store, a: store.login().result.id, b: store.login().result.id }
}

test('stage limits count only hanging decorations and keep growing past the final stage', () => {
  const tiers = [
    [110, 12],
    [150, 20],
    [220, 32],
    [440, 48],
    [880, 72],
    [1760, 100],
    [2200, 110],
    [2640, 120],
    [3080, 130],
    [3520, 140],
    [3960, 150],
  ]
  for (const [i, [from, limit]] of tiers.entries()) {
    const next = tiers[i + 1]?.[0] ?? null
    for (const height of [from, next ? next - 1 : Number.MAX_SAFE_INTEGER]) {
      const items = Array.from({ length: limit }, () => ({ x: 0.5, y: 0.5 }))
      items.push({ x: null, y: null })
      assert.equal(treeLimit(height), limit)
      assert.deepEqual(treeSpace({ height, items }), { count: limit, limit, full: true, next })
      items.shift()
      assert.deepEqual(treeSpace({ height, items }), { count: limit - 1, limit, full: false, next })
    }
  }
})

test('shapes belong to individual ornaments, survive transfers and never change earlier copies', (t) => {
  const { store, a, b } = setup(t)
  const [{ id, key }, ...rest] = store.me(a).items
  const place = { type: 'place', id, x: 0.5, y: 0.55 }
  const initial = store.me(a)
  for (const shape of [null, '', 'not-a-shape', 1, ['star'], {}, '__proto__'])
    assert.throws(() => store.act(a, { ...place, shape }), /INVALID/)
  assert.deepEqual(store.me(a), initial)

  store.act(a, place)
  assert.equal(store.tree(a).items[0].shape ?? 'classic', 'classic')
  for (const shape of shapes) {
    const events = store.act(a, { ...place, shape })
    assert.ok(events.publicIds.has(a))
    assert.equal(store.tree(a).items[0].shape, shape)
    assert.equal(store.me(a, events).items[0].shape, shape)
  }
  const action = { ...place, shape: 'drop', requestId: 'reshape' }
  store.act(a, action)
  assert.equal(store.act(a, action).ids.size, 0)
  assert.throws(() => store.act(a, { ...action, shape: 'round' }), /INVALID/)
  assert.throws(() => store.act(a, { ...place, requestId: action.requestId }), /INVALID/)
  store.act(a, { ...place, y: 0.6 })
  store.act(a, { type: 'share', id })
  const [copy] = store.world().items
  assert.notEqual(copy.id, id)
  assert.equal(copy.key, key)
  assert.equal(copy.shape, 'drop')
  store.act(a, { ...place, shape: 'classic' })
  assert.equal(store.tree(a).items[0].shape, 'classic')
  store.act(a, { ...place, shape: 'star' })
  store.act(a, { type: 'remove', id })
  assert.equal(store.me(a).items[0].shape, 'star')
  assert.deepEqual(store.me(a).items.slice(1), rest)
  for (const other of rest) store.act(a, { type: 'sell', id: other.id })
  store.act(a, place)
  const stolen = store.act(b, { type: 'steal', target: a }).result
  assert.equal(stolen.shape, 'star')
  store.act(b, place)
  store.act(b, { type: 'give', id, target: a })
  assert.equal(store.me(a).items[0].shape, 'star')
  assert.throws(() => store.act(a, { type: 'share', id }), /SHARED/)
  assert.deepEqual(store.world().items, [copy])
})

test('mutation thresholds and graft preview use frozen donor genes and current recipient', (t) => {
  const rolls = [12, 4, 11, 3, 11, 3]
  const { store, a, b } = setup(t, rolls)
  const donor = store.tree(a)
  store.act(a, { type: 'buy', key: 'syringe' })
  store.act(a, { type: 'sendGene', to: b })
  const [offer] = store.me(b).geneVials
  store.act(a, { type: 'feed' })
  assert.equal(store.tree(a).color, donor.color)
  assert.equal(store.tree(a).species, donor.species)
  for (const player of [a, b]) {
    const before = store.tree(player)
    store.act(player, { type: 'feed' })
    assert.notEqual(store.tree(player).color, before.color)
    assert.notEqual(store.tree(player).species, before.species)
  }
  assert.equal(rolls.length, 0)
  assert.deepEqual(store.me(b).geneVials, [offer])
  const before = store.tree(b)
  const preview = hybrid(before, offer)
  store.act(b, {
    type: 'graft',
    id: offer.id,
    trait: 'all',
    preview: graftPreview(before, offer, 'all'),
  })
  const after = store.tree(b)
  assert.deepEqual(after, { ...preview, treeRevision: after.treeRevision })
  assert.equal(after.species, donor.species)
  assert.equal(after.secondary, before.color === donor.color ? null : donor.color)
  assert.equal(store.world().height, 140)
})

test('legacy edges stay on branches and a full world keeps every copy until more hooks grow', (t) => {
  const { store, a } = setup(t)
  const { id } = store.me(a).items[0]
  for (const [x, y] of [
    [0.37, 0.14],
    [0.97, 0.9],
  ]) {
    store.act(a, { type: 'place', id, x, y })
    const [item] = store.tree(a).items
    assert.ok(item.y >= 0.17 && item.y <= 0.87)
    assert.ok(Math.abs(item.x - 0.5) <= reach(item.y) + 1e-10)
  }
  store.act(a, { type: 'share', id })
  const [oldest] = store.world().items
  const limit = treeLimit(store.world().height)
  for (let n = 1; n < limit; n++) {
    const player = store.login().result.id
    store.act(player, { type: 'share', id: store.me(player).items[0].id })
  }
  const world = store.world()
  assert.equal(world.contribution, limit)
  assert.equal(world.height, 110)
  assert.equal(world.items.length, limit)
  assert.equal(new Set(world.items.map((i) => i.id)).size, limit)
  assert.deepEqual(world.items[0], oldest)
  const me = store.me(a)
  const pending = { type: 'share', id: me.items[1].id, requestId: 'wait-for-growth' }
  assert.throws(() => store.act(a, pending), /WORLD_FULL/)
  assert.deepEqual(store.me(a), me)
  assert.deepEqual(store.world(), world)
  store.act(a, { type: 'place', id: pending.id, x: 0.5, y: 0.31 })
  for (let i = 0; i < 3; i++) store.act(a, { type: 'feed' })
  assert.throws(() => store.act(a, pending), /WORLD_FULL/)
  store.act(a, { type: 'buy', key: 'food' })
  store.act(a, { type: 'feed' })
  assert.equal(store.world().height, 150)
  assert.equal(treeSpace(store.world()).full, false)
  store.act(a, pending)
  assert.deepEqual(store.world().items.slice(0, -1), world.items)
  assert.equal(store.world().items.length, limit + 1)
  assert.equal(store.world().items.at(-1).placedHeight, 150)
  assert.equal(store.me(a).items[1].shared, true)
  assert.throws(() => store.act(a, { type: 'share', id }), /SHARED/)
})

test('the server credits the sender of a gifted item even after renames, resale and retries', (t) => {
  const { store, a, b } = setup(t)
  const [{ id, key }] = store.me(a).items
  store.act(a, { type: 'give', id, target: b })
  store.act(b, { type: 'profile', name: 'Лиса' })
  const request = {
    type: 'share',
    id,
    requestId: 'shared-gift',
    authorId: a,
    authorName: store.me(a).name,
  }
  const events = store.act(b, request)
  const [copy] = events.worldSnapshot.items
  assert.equal(copy.key, key)
  assert.equal(copy.authorId, b)
  assert.equal(copy.authorName, 'Лиса')
  assert.equal(store.me(a).contribution, 0)
  assert.equal(store.me(b).contribution, 1)
  assert.ok(!('authorId' in store.me(b).items.at(-1)))
  store.act(b, { type: 'profile', name: 'Заяц' })
  store.act(a, { type: 'profile', name: 'Лиса' })
  store.act(b, { type: 'sell', id })
  assert.equal(store.act(b, request).ids.size, 0)
  assert.equal(store.player(copy.authorId).name, 'Заяц')
  assert.deepEqual(store.world().items, [copy])
  assert.equal(store.world().contribution, 1)
})

// Exercise the actual browser suggestion, including growth and the footprint
// released by an ornament being moved on a completely full tree.
function suggested(me, item, target) {
  const layout = arrange(me.items, me.height, item, growth(me))
  const { x, y } = layout.nearest(target)
  return { type: 'place', id: item.id, x, y }
}

test('a crowded hook has a usable alternative, but a full tree takes priority for new items', (t) => {
  const { store, a } = setup(t)
  const limit = treeLimit(store.me(a).height)
  store.reward(a, 32 * limit)
  while (store.me(a).items.length <= limit) store.act(a, { type: 'buy', key: 'toy1' })
  assert.equal(treeSpace(store.me(a)).count, 0)
  const [first, second] = store.me(a).items
  const middle = { x: 0.5, y: 0.55 }
  store.act(a, suggested(store.me(a), first, middle))
  const before = store.me(a)
  const { x, y } = store.tree(a).items[0]
  const blocked = { type: 'place', id: second.id, x, y, shape: 'star' }
  assert.throws(() => store.act(a, blocked), /BRANCH_BUSY/)
  assert.deepEqual(store.me(a), before)
  for (const item of before.items.slice(1, limit)) {
    const request = suggested(store.me(a), item, { x, y })
    store.act(a, request)
    assert.ok(store.tree(a).items.some((i) => i.id === item.id))
  }
  const full = store.me(a)
  assert.equal(treeSpace(full).full, true)
  const extra = full.items.at(-1)
  const taken = arrange(full.items, full.height, full.items[0], growth(full)).positions[0].point
  const attempt = { ...blocked, id: extra.id, x: taken.x, y: taken.y, requestId: 'one-too-many' }
  assert.throws(() => store.act(a, attempt), /TREE_FULL/)
  assert.throws(() => store.act(a, { ...attempt, id: first.id }), /BRANCH_BUSY/)
  assert.deepEqual(store.me(a), full)
  assert.equal(store.tree(a).items.length, limit)
  const move = suggested(full, full.items[0], { x: 0.5, y: 0.22 })
  store.act(a, { ...move, shape: 'heart' })
  assert.equal(store.tree(a).items[0].shape, 'heart')
  assert.equal(store.tree(a).items.length, limit)
  store.act(a, { type: 'share', id: extra.id })
  assert.equal(store.world().items.length, 1)
  store.act(a, { type: 'remove', id: first.id })
  const retry = suggested(store.me(a), extra, middle)
  const request = { ...retry, requestId: attempt.requestId }
  store.act(a, request)
  assert.equal(store.act(a, request).ids.size, 0)
  assert.equal(store.tree(a).items.length, limit)
  assert.equal(store.me(a).items.at(-1).shared, true)
  store.act(a, { type: 'buy', key: 'food' })
  for (let i = 0; i < 4; i++) store.act(a, { type: 'feed' })
  const grown = store.me(a)
  assert.equal(treeSpace(grown).full, false)
  store.act(a, suggested(grown, grown.items[0], middle))
  assert.equal(store.tree(a).items.length, limit + 1)
  assert.equal(store.tree(a).items[0].placedHeight, grown.height)
})
