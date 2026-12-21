import { reach } from '../src/tree/attachments.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createStore } from '../server/store.mjs'
import { hybrid } from '../src/social/directory.js'
import { shapes } from '../shared/baubles.mjs'

function setup(t, rolls) {
  const store = createStore(':memory:', [], undefined, undefined, rolls && (() => rolls.shift()))
  t.after(() => store.close())
  return { store, a: store.login().result.id, b: store.login().result.id }
}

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
  store.act(a, { type: 'offer', target: b, price: 0 })
  const [offer] = store.me(b).offers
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
  assert.deepEqual(store.me(b).offers, [offer])
  const before = store.tree(b)
  const preview = hybrid(before, offer)
  store.act(b, { type: 'accept', id: offer.id })
  const after = store.tree(b)
  assert.deepEqual(after, { ...preview, treeRevision: after.treeRevision })
  assert.equal(after.species, donor.species)
  assert.equal(after.secondary, before.color === donor.color ? null : donor.color)
  assert.equal(store.world().height, 140)
})

test('legacy edges stay on branches and a full world retires exactly one copy per contribution', (t) => {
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
  const oldest = store.world().items[0]
  for (let n = 0; n < 50; n++) {
    const player = store.login().result.id
    for (const ornament of store.me(player).items) store.act(player, { type: 'share', id: ornament.id })
  }
  const world = store.world()
  assert.equal(world.contribution, 151)
  assert.equal(world.height, 110)
  assert.equal(world.items.length, 150)
  assert.equal(new Set(world.items.map((i) => i.id)).size, 150)
  assert.ok(!world.items.some((i) => i.id === oldest.id))
  assert.throws(() => store.act(a, { type: 'share', id }), /SHARED/)
  assert.deepEqual(store.world(), world)
})
