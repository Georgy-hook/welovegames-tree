import test from 'node:test'
import assert from 'node:assert/strict'
import { createStore } from '../server/store.mjs'
import { packRoster, unpackRoster } from '../shared/live-tree.mjs'
import { DEFAULT_TINSEL, tinsels } from '../shared/tinsels.mjs'

const paid = tinsels.find(({ price }) => price > 0)
const pattern = {
  turns: 2,
  phase: 314,
  sag: 49,
  pins: [
    { slot: 1, x: 16, y: 33 },
    { slot: 140, x: 77, y: 70 },
  ],
}
const trim = { type: 'tinsel', ...pattern }
const buy = { type: 'buyTinsel', key: paid.key }
const equip = { type: 'equipTinsel', key: paid.key }
const hide = { type: 'hideTinsel' }
const json = (value) => JSON.parse(JSON.stringify(value))

function setup(t) {
  let clock = Date.now()
  const store = createStore(':memory:', [], undefined, () => clock)
  t.after(() => store.close())
  const { id } = store.login().result
  const me = () => store.me(id)
  const act = (action) => store.act(id, action)
  const tree = () => store.tree(id)
  const ready = () => store.reward(id, paid.price)
  return {
    store,
    id,
    me,
    act,
    tree,
    ready,
    expire() {
      clock += 61_000
    },
  }
}

test('buying a style spends the catalogue price once and never switches or moves the strand', (t) => {
  const { store, me, act, tree, ready, expire } = setup(t)
  assert.equal(me().tinselKey, DEFAULT_TINSEL)
  assert.deepEqual(me().tinsels, [DEFAULT_TINSEL])
  assert.equal(tinsels.find((style) => style.key === DEFAULT_TINSEL)?.price, 0)
  assert.equal(new Set(tinsels.map((style) => style.key)).size, tinsels.length)
  ready()
  act(trim)
  const publicBefore = tree()
  const balance = me().coins
  const world = store.world()
  const request = { ...buy, price: paid.price, requestId: 'golden-buy' }
  const result = act(request)
  assert.deepEqual(result.result, { key: paid.key, spent: paid.price })
  assert.equal(result.public, false)
  assert.deepEqual(tree(), publicBefore)
  assert.deepEqual(me().tinsels, [DEFAULT_TINSEL, paid.key])
  assert.equal(me().tinselKey, DEFAULT_TINSEL)
  assert.equal(me().coins, balance - paid.price)
  assert.deepEqual(act(request).result, result.result)
  assert.throws(() => act({ ...request, price: 0 }), /INVALID/)
  assert.throws(() => act({ ...request, key: DEFAULT_TINSEL }), /INVALID/)
  assert.throws(() => act({ ...request, type: 'equipTinsel' }), /INVALID/)
  assert.throws(() => act({ ...request, requestId: 'other-window' }), /TINSEL_OWNED/)
  expire()
  assert.throws(() => act(request), /TINSEL_OWNED/)
  assert.deepEqual(tree(), publicBefore)
  assert.equal(me().coins, balance - paid.price)
  assert.deepEqual(store.world(), world)
})

test('the store rejects spoofed prices, unowned and unknown styles, insufficient funds and bad pin edits atomically', (t) => {
  const { me, act, tree, ready } = setup(t)
  // 150 starting coins, six portions of 25.
  for (let n = 0; n < 6; n++) act({ type: 'buy', key: 'food' })
  assert.throws(() => act(buy), /COINS/)
  ready()
  act(trim)
  const before = me()
  for (const action of [buy, equip, trim]) {
    for (const key of ['__proto__', 'missing', null, 2, [paid.key], { key: paid.key }])
      assert.throws(() => act({ ...action, key }), /TINSEL_MISSING/)
  }
  for (const price of [0, -5, paid.price + 1, String(paid.price), null, false])
    assert.throws(() => act({ ...buy, price }), /TINSEL_PRICE/)
  assert.throws(() => act({ ...buy, key: DEFAULT_TINSEL }), /TINSEL_OWNED/)
  assert.throws(() => act(equip), /TINSEL_LOCKED/)
  assert.throws(() => act({ ...trim, key: paid.key, phase: 2 }), /TINSEL_LOCKED/)
  assert.deepEqual(me(), before)
  assert.equal(act(buy).result.spent, paid.price)
  const owned = me()
  assert.throws(() => act({ ...trim, key: paid.key, pins: [{ slot: 144, x: 44, y: 28 }] }), /INVALID/)
  assert.deepEqual(me(), owned)
  assert.equal(tree().tinselKey, DEFAULT_TINSEL)
})

test('personal selection stays private until a pattern is shown, and hiding restores every pin on re-equip', (t) => {
  const { store, id, me, act, tree, ready } = setup(t)
  ready()
  act(buy)
  assert.equal(act(equip).public, false)
  assert.equal(me().tinselKey, paid.key)
  assert.equal(tree().tinselKey, undefined)
  assert.equal(tree().tinsel, undefined)
  const active = act(trim)
  assert.equal(active.public, true)
  const initial = tree()
  assert.deepEqual(initial.tinsel, pattern)
  assert.equal(initial.tinselKey, paid.key)
  const packed = packRoster(store.players())
  assert.ok(Array.isArray(packed[0]))
  assert.deepEqual(unpackRoster(json(packed)), json(store.players()))
  const request = { ...hide, requestId: 'remove-1' }
  assert.equal(act(request).public, true)
  assert.equal(me().tinselHidden, true)
  assert.equal(me().tinselKey, paid.key)
  assert.deepEqual(me().tinsel, pattern)
  assert.equal(tree().treeRevision, initial.treeRevision + 1)
  assert.equal(act(hide).public, false)
  for (const card of [initial, tree(), store.player(id), ...store.players()]) {
    assert.equal('tinsels' in card, false)
    assert.equal('tinselHidden' in card, false)
    if (card !== initial) {
      assert.equal('tinsel' in card, false)
      assert.equal('tinselKey' in card, false)
    }
  }
  assert.equal(act(equip).public, true)
  assert.equal(me().tinselHidden, false)
  assert.equal(act(request).public, false)
  assert.deepEqual(tree(), { ...initial, treeRevision: initial.treeRevision + 2 })
  assert.equal(act(equip).public, false)
  assert.equal(act({ ...equip, key: DEFAULT_TINSEL }).public, true)
  assert.deepEqual(tree().tinsel, pattern)
  assert.equal(tree().tinselKey, DEFAULT_TINSEL)
})

test('a single save applies a new pattern and its owned style, with old clients keeping the active style', (t) => {
  const { me, act, tree, ready } = setup(t)
  ready()
  act(buy)
  const save = { ...trim, key: paid.key, requestId: 'combined-save' }
  const rev = tree().treeRevision
  assert.equal(act(save).public, true)
  assert.deepEqual(tree().tinsel, pattern)
  assert.equal(tree().tinselKey, paid.key)
  assert.equal(tree().treeRevision, rev + 1)
  assert.throws(() => act({ ...save, key: DEFAULT_TINSEL }), /INVALID/)
  act(hide)
  act(save)
  assert.equal(me().tinselHidden, true)
  assert.equal(tree().tinsel, undefined)
  act({ ...trim, phase: 19 })
  assert.equal(me().tinselHidden, false)
  assert.equal(tree().tinselKey, paid.key)
  assert.deepEqual(tree().tinsel, { ...pattern, phase: 19 })
  act({ ...trim, turns: 0 })
  assert.equal(tree().tinsel.turns, 0)
  assert.equal(tree().tinsel.pins, undefined)
  assert.equal(tree().tinselKey, undefined)
})
