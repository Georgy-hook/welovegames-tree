import test from 'node:test'
import assert from 'node:assert/strict'
import { createStore } from '../server/store.mjs'
import {
  CROWN_IDS,
  GENE_VIAL_LIMIT,
  GENE_SEND_LIMIT,
  FRIEND_LIMIT,
  donorTraits,
  graftCount,
  graftChanges,
  latestDonors,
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
  // Missing legacy fields and explicit front-end defaults are visually identical.
  const legacy = { seed: 9, species: 'fir', color: 'green', tips: 'amber' }
  const same = donorTraits(legacy)
  for (const trait of ['all', 'color', 'species', 'crown', 'tips'])
    assert.equal(graftStatus(legacy, same, trait), 'GRAFT_SAME')
  assert.equal(graftStatus({ ...legacy, secondary: 'blue' }, same, 'color'), undefined)
  assert.equal(graftStatus({ ...legacy, tips: undefined }, same, 'tips'), undefined)
})

test('combined grafts credit only changed traits and later grafts replace just their own trait', () => {
  const first = hybrid(tree, donor, 'species')
  const changed = graftChanges(first, donor)
  assert.deepEqual(changed, ['color', 'crown', 'tips'])
  const history = [
    { id: 'a', trait: 'species' },
    { id: 'b', trait: 'all', changed: changed.join(',') },
    { id: 'c', trait: 'color' },
  ]
  assert.deepEqual(Object.fromEntries(latestDonors(history)), {
    species: 'a',
    color: 'c',
    crown: 'b',
    tips: 'b',
  })
  assert.deepEqual(graftChanges(hybrid(first, donor), donor), [])
})

function create(t) {
  const store = createStore(':memory:')
  t.after(() => store.close())
  const id = store.login().result.id
  function send(from = store.login().result.id) {
    store.act(from, { type: 'buy', key: 'syringe' })
    store.act(from, { type: 'sendGene', to: id })
    return store.me(id).geneVials.at(-1)
  }
  return { store, id, send }
}

function graft(tree, vial, trait) {
  return { type: 'graft', id: vial.id, trait, preview: graftPreview(tree, vial, trait) }
}

test('direct gifts freeze the donor without exposing a relationship or granting a graft', (t) => {
  const { store, id } = create(t)
  const from = store.login().result.id
  const other = store.login().result.id
  const before = store.me(id)
  const action = { type: 'sendGene', to: id, requestId: 'send' }
  assert.throws(() => store.act(from, action), /SYRINGE/)
  store.act(from, { type: 'buy', key: 'syringe' })
  for (const patch of [{ price: 12 }, { trait: 'all' }, { name: 'fake' }, { from: other }])
    assert.throws(() => store.act(from, { ...action, ...patch }), /INVALID/)
  for (const to of [from, 'world', '', null])
    assert.throws(() => store.act(from, { ...action, to }), /TARGET/)
  const donor = store.me(from)
  const sent = store.act(from, action)
  assert.equal(sent.public, false)
  assert.deepEqual(sent.ids, new Set([id, from]))
  assert.equal(sent.geneSentTo, id)
  assert.equal(store.act(from, action).geneSentTo, undefined)
  assert.throws(() => store.act(from, { ...action, to: other }), /INVALID/)
  const [vial] = store.me(id).geneVials
  assert.ok(vial.id && Number.isSafeInteger(vial.createdAt))
  assert.deepEqual(vial, {
    id: vial.id,
    createdAt: vial.createdAt,
    from,
    name: donor.name,
    ...donorTraits(donor),
  })
  assert.deepEqual(store.me(id), { ...before, geneVials: [vial] })
  assert.deepEqual(store.me(from), { ...donor, syringes: 0 })
  store.act(from, { type: 'profile', name: 'Fresh' })
  assert.deepEqual(store.me(id).geneVials, [vial])
  for (const card of [store.player(id), store.tree(id), ...store.players()]) {
    for (const key of ['friends', 'geneVials', 'geneSends', 'geneHistory', 'geneAuction'])
      assert.ok(!(key in card))
  }
})

test('three selected grafts consume one vial each and leave unused gifts under owner control', (t) => {
  const { store, id, send } = create(t)
  const spare = send()
  const history = []
  for (const trait of ['tips', 'crown', 'species']) {
    const before = store.me(id)
    let from
    for (let i = 0; i < 100; i++) {
      from = store.login().result.id
      if (!graftStatus(before, store.me(from), trait)) break
    }
    const vial = send(from)
    const action = { ...graft(before, vial, trait), requestId: trait }
    assert.equal(store.act(id, action).public, true)
    assert.equal(store.act(id, action).public, false)
    assert.throws(() => store.act(id, { ...action, trait: 'all' }), /INVALID/)
    assert.throws(() => store.act(id, { ...action, preview: 'x' }), /INVALID/)
    assert.throws(() => store.act(id, graft(before, vial, trait)), /GENE_MISSING/)
    const current = store.me(id)
    const { appliedAt } = current.geneHistory.at(-1)
    assert.ok(appliedAt >= vial.createdAt)
    history.push({ ...vial, trait, appliedAt })
    assert.deepEqual(current.geneHistory, history)
    assert.deepEqual(current.geneVials, [spare])
    assert.equal(current[trait], vial[trait])
    assert.equal(current.grafts, history.length)
    assert.equal(current.coins, before.coins)
    assert.equal(store.me(from).coins, 75)
    assert.equal(store.me(from).syringes, 0)
    assert.equal(store.tree(id).geneHistory, undefined)
  }
  assert.throws(() => store.act(id, graft(store.me(id), spare, 'all')), /GRAFT_FULL/)
  const last = store.login().result.id
  assert.throws(() => send(last), /GRAFT_FULL/)
  assert.equal(store.me(last).syringes, 1)
  store.act(id, { type: 'discardGene', id: spare.id })
  assert.deepEqual(store.me(id).geneVials, [])
  assert.deepEqual(store.me(id).geneHistory, history)
  assert.equal(store.tree(id).grafts, 3)
})

test('grafts require a deliberate trait and current preview, and cannot waste a matching trait', (t) => {
  const { store, id, send } = create(t)
  // At least two of these donors share a crown, regardless of the seed.
  const donors = new Map()
  let vial, next
  for (let i = 0; i <= CROWN_IDS.length; i++) {
    const from = store.login().result.id
    const { crown } = store.me(from)
    if (donors.has(crown)) {
      vial = send(donors.get(crown))
      next = send(from)
      break
    }
    donors.set(crown, from)
  }
  const before = store.me(id)
  const action = graft(before, vial, 'all')
  for (const preview of [null, undefined, 'earlier'])
    assert.throws(() => store.act(id, { ...action, preview }), /GRAFT_CHANGED/)
  for (const trait of [undefined, 'rare', null, ['tips']])
    assert.throws(() => store.act(id, { ...action, trait }), /INVALID/)
  assert.deepEqual(store.me(id), before)
  store.act(id, action)
  const after = store.me(id)
  assert.equal(after.geneHistory[0].changed, graftChanges(before, vial).join(','))
  assert.throws(() => store.act(id, graft(after, next, 'crown')), /GRAFT_SAME/)
  assert.deepEqual(store.me(id), after)
  assert.throws(() => send(vial.from), /GRAFT_SAME/)
  assert.equal(store.me(vial.from).syringes, 1)
})

test('an inventory at capacity rejects the next sender without spending a syringe', (t) => {
  const { store, id, send } = create(t)
  for (let i = 0; i < GENE_VIAL_LIMIT; i++) send()
  const from = store.login().result.id
  assert.throws(() => send(from), /GENE_FULL/)
  assert.equal(store.me(from).syringes, 1)
  store.act(id, { type: 'discardGene', id: store.me(id).geneVials[0].id })
  store.act(from, { type: 'sendGene', to: id })
  assert.equal(store.me(id).geneVials.length, GENE_VIAL_LIMIT)
})

test('bulk sending is bounded and replaying a delayed receipt never spends another syringe', (t) => {
  let time = 1700000000000
  const store = createStore(':memory:', [], undefined, () => time)
  t.after(() => store.close())
  const sender = store.login().result.id
  store.reward(sender, GENE_SEND_LIMIT * 75)
  function prepare() {
    store.act(sender, { type: 'buy', key: 'syringe' })
    return { type: 'sendGene', to: store.login().result.id, requestId: 'send-' + store.me(sender).coins }
  }
  const first = prepare()
  store.act(sender, first)
  for (let i = 1; i < GENE_SEND_LIMIT; i++) store.act(sender, prepare())
  const extra = prepare()
  assert.throws(() => store.act(sender, extra), /GENE_RATE/)
  const [vial] = store.me(first.to).geneVials
  store.act(first.to, { type: 'discardGene', id: vial.id })
  time += 3600000
  store.cleanup()
  assert.equal(store.act(sender, first).ids.size, 0)
  assert.deepEqual(store.me(first.to).geneVials, [])
  assert.equal(store.me(sender).syringes, 1)
  assert.equal(store.act(sender, extra).geneSentTo, extra.to)
  assert.equal(store.me(sender).syringes, 0)
})

test('private bookmarks are one-way, bounded and idempotent', (t) => {
  const { store, id } = create(t)
  const to = store.login().result.id
  const before = store.me(to)
  const add = { type: 'friend', to, added: true, requestId: 'bookmark' }
  const act = (a) => store.act(id, a)
  assert.throws(() => act({ ...add, to: id }), /TARGET/)
  assert.throws(() => act({ ...add, added: 1 }), /INVALID/)
  assert.deepEqual(act(add).ids, new Set([id]))
  assert.equal(act({ ...add, requestId: 'again' }).public, false)
  assert.throws(() => act({ ...add, added: false }), /INVALID/)
  assert.throws(() => act({ ...add, to: 'other' }), /INVALID/)
  assert.deepEqual(store.me(id).friends, [to])
  assert.equal(store.player(id).friends, undefined)
  assert.deepEqual(store.me(to), before)
  act({ type: 'friend', to, added: false })
  act(add)
  assert.deepEqual(store.me(id).friends, [])
  const extra = () => act({ type: 'friend', to: store.login().result.id, added: true })
  for (let i = 0; i < FRIEND_LIMIT; i++) extra()
  assert.throws(extra, /FRIEND_FULL/)
  assert.equal(store.me(id).friends.length, FRIEND_LIMIT)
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
