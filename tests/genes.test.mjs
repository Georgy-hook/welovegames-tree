import test from 'node:test'
import assert from 'node:assert/strict'
import { createStore } from '../server/store.mjs'
import {
  CROWN_IDS,
  donorTraits,
  graftCount,
  graftPreview,
  graftStatus,
  hybrid,
} from '../shared/genes.mjs'
import { packRoster, unpackRoster } from '../shared/live-tree.mjs'

const tree = {
  seed: 3,
  crown: 'bell',
  species: 'spruce',
  color: 'green',
  secondary: 'orange',
  tips: 'ruby',
  grafts: 1,
}
const donor = { seed: 4, crown: 'lantern', species: 'fir', color: 'violet', tips: 'amber' }

test('one selected trait preserves the rest, with identical previews for the sender and recipient', () => {
  for (const [trait, changes] of Object.entries({
    color: { secondary: 'violet' },
    species: { species: 'fir' },
    crown: { crown: 'lantern' },
    tips: { tips: 'amber' },
    all: { species: 'fir', secondary: 'violet', crown: 'lantern', tips: 'amber' },
  })) {
    const offer = donorTraits(donor)
    assert.equal(graftPreview(tree, donor, trait), graftPreview(tree, offer, trait))
    assert.deepEqual(hybrid(tree, offer, trait), { ...tree, ...changes, grafts: 2 })
    assert.equal(graftStatus(hybrid(tree, offer, trait), offer, trait), 'GRAFT_SAME')
  }
  assert.equal(graftCount({ secondary: 'orange' }), 1)
  assert.equal(graftCount({ secondary: null }), 0)
  assert.deepEqual(hybrid(tree, { species: 'fir', color: 'blue' }), {
    ...tree,
    grafts: 2,
    species: 'fir',
    secondary: 'blue',
  })
  assert.equal(graftStatus({ ...tree, grafts: 3 }, donor), 'GRAFT_FULL')
})

function create(t) {
  const store = createStore(':memory:')
  t.after(() => store.close())
  const id = store.login().result.id
  function send(price = 0) {
    const seller = store.login().result.id
    store.act(seller, { type: 'buy', key: 'syringe' })
    store.act(seller, { type: 'offer', target: id, price })
    return store.me(seller).offers[0]
  }
  return { store, id, send }
}

test('the third graft settles one sale and refunds every other syringe, even on an ack retry', (t) => {
  const { store, id, send } = create(t)
  // All offers are possible before a first graft. Keep three traits distinct
  // regardless of the randomly generated donor trees.
  const offers = Array.from({ length: 5 }, () => send(10))
  const selected = []
  for (const trait of ['tips', 'crown', 'species']) {
    let offer = offers.find((o) => !selected.includes(o) && !graftStatus(store.me(id), o, trait))
    // Use a fresh donor only if none of the five carries this trait.
    for (let n = 0; !offer && n < 100; n++) {
      const other = store.login().result.id
      if (graftStatus(store.me(id), store.me(other), trait)) continue
      store.act(other, { type: 'buy', key: 'syringe' })
      store.act(other, { type: 'offer', target: id, price: 10 })
      offer = store.me(other).offers[0]
      offers.push(offer)
    }
    assert.ok(offer)
    selected.push(offer)
    const preview = graftPreview(store.me(id), offer, trait)
    const action = { type: 'accept', id: offer.id, trait, preview, requestId: 'accept-' + trait }
    const result = store.act(id, action)
    assert.equal(result.soldTo, offer.from)
    assert.equal(store.act(id, action).soldTo, undefined)
    assert.throws(() => store.act(id, { ...action, trait: 'all' }), /INVALID/)
    assert.equal(store.me(id)[trait], offer[trait])
    assert.equal(store.me(id).grafts, selected.length)
  }
  assert.equal(store.me(id).coins, 120)
  assert.equal(store.me(id).offers.length, 0)
  assert.equal(store.tree(id).grafts, 3)
  for (const o of offers) {
    const seller = store.me(o.from)
    assert.equal(seller.syringes, selected.includes(o) ? 0 : 1)
    assert.equal(seller.coins, selected.includes(o) ? 85 : 75)
    assert.equal(seller.offers.length, 0)
    if (!selected.includes(o)) {
      assert.throws(() => store.act(o.from, { type: 'offer', target: id, price: 0 }), /GRAFT_FULL/)
      assert.equal(store.me(o.from).syringes, 1)
      assert.throws(() => store.act(id, { type: 'accept', id: o.id }), /OFFER/)
    }
  }
})

test('stale preview, fabricated trait and unchanged trait leave the money and offer intact', (t) => {
  const { store, id, send } = create(t)
  const offer = send(17)
  const before = store.me(id)
  const action = { type: 'accept', id: offer.id }
  assert.throws(() => store.act(id, { ...action, preview: 'earlier' }), /GRAFT_CHANGED/)
  assert.throws(() => store.act(id, { ...action, trait: 'rare' }), /INVALID/)
  assert.deepEqual(store.me(id), before)
  store.act(id, { ...action, trait: 'all' })
  const buyer = store.me(id)
  const seller = offer.from
  store.act(seller, { type: 'buy', key: 'syringe' })
  assert.throws(() => store.act(seller, { type: 'offer', target: id, price: 17 }), /GRAFT_SAME/)
  assert.equal(store.me(seller).syringes, 1)
  assert.deepEqual(store.me(id), buyer)
})

test('pins use integer tree coordinates, stable route order and independent request receipts', (t) => {
  const { store, id } = create(t)
  const first = { slot: 1, x: 5, y: 15 }
  const last = { slot: 359, x: 95, y: 88 }
  const style = { turns: 5, phase: 145, sag: 60 }
  const act = (pins, extra = {}) => store.act(id, { type: 'tinsel', ...style, pins, ...extra })
  const request = { requestId: 'ornament-pins' }
  const pins = [first, last]
  const before = store.world()
  const changed = act([last, first], request)
  assert.equal(changed.public, true)
  const rev = store.player(id).treeRevision
  assert.deepEqual(store.me(id).tinsel, { ...style, pins })
  assert.equal(act([first, { y: 88, x: 95, slot: 359 }], request).public, false)
  assert.equal(act(pins).public, false)
  assert.throws(() => act([first], request), /INVALID/)
  assert.throws(() => act([{ ...first, x: 6 }, last], request), /INVALID/)
  assert.throws(() => act([{ ...first, slot: 2 }, last], request), /INVALID/)
  for (const card of [
    store.me(id),
    store.player(id),
    store.tree(id),
    store.players()[0],
    changed.changed.get(id),
  ]) {
    card.tinsel.pins[0].x = 0
    card.tinsel.pins.pop()
    assert.deepEqual(store.tree(id).tinsel.pins, pins)
  }
  assert.equal(store.tree(id).treeRevision, rev)
  assert.equal(act([{ ...first, y: 16 }, last]).public, true)
  assert.equal(store.tree(id).treeRevision, rev + 1)
  assert.equal(act(pins, request).public, false)
  assert.equal(store.tree(id).tinsel.pins[0].y, 16)
  assert.equal(act([]).public, true)
  assert.deepEqual(store.tree(id).tinsel, style)
  assert.equal(act(undefined).public, false)
  assert.equal(act(pins).public, true)
  assert.equal(act(pins, { turns: 0 }).public, true)
  assert.deepEqual(store.tree(id).tinsel, { ...style, turns: 0 })
  assert.deepEqual(store.world(), before)
})

test('the route excludes both endpoints, duplicate pins, out-of-bounds positions and oversized payloads', (t) => {
  const { store, id } = create(t)
  const pin = { slot: 71, x: 50, y: 45 }
  const act = (pins, turns = 1) => store.act(id, { type: 'tinsel', turns, phase: 0, sag: 25, pins })
  const all = Array.from({ length: 15 }, (_, i) => ({ ...pin, slot: i + 1 }))
  act(all)
  const before = store.tree(id)
  for (const pins of [
    null,
    1,
    '1',
    {},
    [null],
    [[]],
    [false],
    [pin, pin],
    [...all, pin],
    [{ ...pin, text: 'repeat'.repeat(100) }],
    [{ x: 40, y: 25 }],
  ]) {
    assert.throws(() => act(pins), /INVALID/)
  }
  for (const [key, low, high] of [
    ['slot', 1, 71],
    ['x', 5, 95],
    ['y', 15, 88],
  ]) {
    for (const n of [low - 1, high + 1, 21.3, '24', null, undefined, true, NaN, Infinity])
      assert.throws(() => act([{ ...pin, [key]: n }]), /INVALID/)
  }
  assert.deepEqual(store.tree(id), before)
  assert.equal(act([pin]).public, true)
  const rows = Array.from({ length: 300 }, (_, i) => ({
    ...store.player(id),
    id: String(i),
    tinsel: before.tinsel,
  }))
  const packed = JSON.stringify(packRoster(rows))
  assert.ok(packed.length < JSON.stringify(rows).length / 2)
  assert.deepEqual(unpackRoster(JSON.parse(packed)), JSON.parse(JSON.stringify(rows)))
})

test('validated personal tinsel survives public reads, compact roster and retries without shared-tree writes', (t) => {
  const { store, id } = create(t)
  const data = { turns: 5, phase: 359, sag: 100 }
  const action = { type: 'tinsel', ...data, requestId: 'gold' }
  const before = store.world()
  const changed = store.act(id, action)
  assert.equal(changed.public, true)
  const rev = store.me(id).treeRevision
  assert.deepEqual(store.me(id).tinsel, data)
  store.act(id, action)
  assert.throws(() => store.act(id, { ...action, phase: 222 }), /INVALID/)
  assert.equal(store.act(id, { type: 'tinsel', ...data }).public, false)
  assert.equal(store.act(id, { type: 'buy', key: 'syringe' }).public, false)
  assert.equal(store.me(id).treeRevision, rev)
  assert.deepEqual(store.world(), before)
  const rows = JSON.parse(JSON.stringify(store.players()))
  const packed = packRoster(rows)
  assert.ok(Array.isArray(packed[0]))
  assert.deepEqual(unpackRoster(JSON.parse(JSON.stringify(packed))), rows)
  for (const card of [store.player(id), store.players()[0], store.tree(id)]) {
    card.tinsel.sag = -1
    assert.deepEqual(store.tree(id).tinsel, data)
  }
  for (const [name, max] of Object.entries(data)) {
    for (const bad of [null, undefined, '1', true, 1.1, -1, max + 1, Infinity]) {
      assert.throws(() => store.act(id, { type: 'tinsel', ...data, [name]: bad }), /INVALID/)
    }
  }
  assert.deepEqual(store.me(id).tinsel, data)
  store.act(id, { type: 'tinsel', turns: 0, phase: 0, sag: 0 })
  assert.equal(store.tree(id).tinsel.turns, 0)
  assert.ok(CROWN_IDS.includes(store.tree(id).crown))
})
