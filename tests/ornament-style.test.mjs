import test from 'node:test'
import assert from 'node:assert/strict'
import { createStore } from '../server/store.mjs'
import { defaultLook, finishes } from '../shared/baubles.mjs'
import { hasDiscovery } from '../shared/discoveries.mjs'
import { treeSpace } from '../shared/ornaments.mjs'
import { growth } from '../src/tree/growth.js'
import { arrange } from '../src/tree/layout.js'

function setup(t, extras = []) {
  const store = createStore(':memory:', extras, undefined, undefined, () => 99)
  t.after(() => store.close())
  const owner = store.login().result.id
  const me = () => store.me(owner)
  const act = (action) => store.act(owner, action)
  const [{ id }] = me().items
  return { store, owner, me, act, id, toy: () => me().items.find((item) => item.id === id) }
}

test('bag edits are free, private and independently resettable, even for duplicate designs', (t) => {
  const { store, owner, me, act, id, toy } = setup(t)
  store.reward(owner, 180)
  const duplicate = act({ type: 'buy', key: toy().key }).result
  const before = me()
  const style = { type: 'style', id }
  for (const finish of finishes) {
    const change = act({ ...style, finish })
    assert.equal(change.public, false)
    assert.equal(toy().finish ?? 'original', finish)
    assert.equal('shape' in toy(), false)
  }
  assert.equal(hasDiscovery(me(), 'shape'), false)
  act({ ...style, shape: 'drop' })
  assert.equal(hasDiscovery(me(), 'shape'), true)
  assert.equal(hasDiscovery(me(), 'place'), false)
  assert.equal(toy().finish, finishes.at(-1))
  act({ ...style, finish: 'original' })
  assert.deepEqual(toy(), { ...before.items[0], shape: 'drop' })
  assert.deepEqual(me().items.at(-1), duplicate)
  assert.deepEqual(store.tree(owner).items, [])
  assert.equal(me().coins, before.coins)
  assert.equal(me().treeRevision, before.treeRevision)
  assert.equal(act(style).ids.size, 0)
})

test('owner, palette, silhouette and retry checks apply to styling, placing and sharing', (t) => {
  const { store, owner, me, act, id } = setup(t)
  const other = store.login().result.id
  const style = { type: 'style', id, shape: 'heart', finish: 'ruby' }
  const initial = me()
  assert.throws(() => store.act(other, style), /ITEM/)
  for (const extra of [{ x: 0.1 }, { target: other }, { bagYaw: 0 }, { shared: true }])
    assert.throws(() => act({ ...style, ...extra }), /INVALID/)
  const actions = [style, { ...style, type: 'place', x: 0.5, y: 0.45 }, { ...style, type: 'share' }]
  for (const action of actions) {
    for (const invalid of ['', null, 0, 'blue', ['heart'], {}, '__proto__'])
      for (const key of ['shape', 'finish'])
        assert.throws(() => act({ ...action, [key]: invalid }), /INVALID/)
  }
  assert.deepEqual(me(), initial)
  for (const action of actions) {
    const request = { ...action, requestId: action.type }
    act(request)
    assert.equal(act({ includeMe: true, ...request }).ids.size, 0)
    for (const patch of [
      { shape: 'drop' },
      { finish: 'ice' },
      { shape: undefined },
      { finish: undefined },
    ])
      assert.throws(() => act({ ...request, ...patch }), /INVALID/)
  }
  assert.equal(store.world().items.length, 1)
  act({ ...style, finish: 'amethyst' })
  for (const action of actions) act({ ...action, requestId: action.type })
  assert.equal(store.tree(owner).items[0].finish, 'amethyst')
})

test('visitors see the new look on the grown branch, gifts retain their turns and copies stay frozen', (t) => {
  const { store, owner, act, id, toy } = setup(t)
  const other = store.login().result.id
  for (const item of store.me(other).items) store.act(other, { type: 'sell', id: item.id })
  const place = { type: 'place', id, x: 0.5, y: 0.53 }
  act({ ...place, shape: 'drop', finish: 'ice' })
  act({ ...place, finish: 'ruby' })
  act(place)
  store.setTurn(owner, owner, id, 207)
  act({ type: 'feed' })
  const before = store.tree(owner, '')
  const style = { type: 'style', id, finish: 'amber' }
  const edit = act(style)
  assert.equal(edit.ornamentChanged, owner)
  assert.equal(edit.turn, undefined)
  const changed = store.tree(owner, before.itemsTag)
  assert.deepEqual(changed.items, [{ ...before.items[0], finish: 'amber' }])
  assert.equal(changed.decorRevision, before.decorRevision + 1)
  assert.notEqual(changed.itemsTag, before.itemsTag)
  assert.equal(act(style).ids.size, 0)
  assert.equal(store.tree(owner, changed.itemsTag).items, undefined)
  const shared = act({ type: 'share', id, shape: 'star' })
  assert.equal(shared.ornamentChanged, owner)
  const snapshot = store.world(true)
  const [copy] = snapshot.items
  assert.equal(copy.finish, 'amber')
  assert.equal(copy.shape, 'star')
  assert.deepEqual(store.tree(owner).items, [{ ...changed.items[0], shared: true, shape: 'star' }])
  assert.deepEqual(store.turnAngles(owner), [[id, 207]])
  assert.deepEqual(store.turnAngles('world'), [[copy.id, 207]])
  assert.throws(() => act({ ...style, id: copy.id }), /ITEM/)
  act({ type: 'give', id, target: other })
  assert.throws(() => act(style), /ITEM/)
  assert.equal(store.me(other).items[0].finish, 'amber')
  store.act(other, { ...style, finish: 'rose' })
  store.act(other, place)
  assert.deepEqual(store.turnAngles(other), [[id, 207]])
  act({ type: 'steal', target: other })
  assert.equal(toy().finish, 'rose')
  assert.equal(toy().bagYaw, 207)
  assert.throws(() => act({ type: 'share', id, finish: 'sapphire' }), /SHARED/)
  assert.equal(toy().finish, 'rose')
  act({ type: 'sell', id })
  assert.deepEqual(store.world(true), snapshot)
})

test('a partial edit keeps the other automatic emote setting, and explicit classic survives a move', (t) => {
  const original = process.env.TWITCH_EMOTES
  t.after(() => {
    if (original === undefined) delete process.env.TWITCH_EMOTES
    else process.env.TWITCH_EMOTES = original
  })
  process.env.TWITCH_EMOTES = '1'
  const extras = [{ key: 'twitch_12345', name: 'wlgSnow', price: 20, rarity: 'rare' }]
  const { store, owner, me, act, toy, id } = setup(t, extras)
  assert.equal(toy().key, extras[0].key)
  const auto = defaultLook(toy())
  const place = { type: 'place', id, x: 0.5, y: 0.5 }
  act(place)
  const before = store.tree(owner)
  assert.equal('shape' in toy() || 'finish' in toy(), false)
  act({ type: 'style', id, shape: 'classic' })
  assert.deepEqual(defaultLook(toy()), { shape: 'classic', finish: auto.finish })
  if (auto.shape !== 'classic') assert.equal(store.tree(owner).decorRevision, before.decorRevision + 1)
  act({ ...place, finish: 'original' })
  act({ ...place, y: 0.7 })
  assert.equal(toy().shape, 'classic')
  assert.equal('finish' in toy(), false)
  assert.deepEqual(defaultLook(toy()), { shape: 'classic', finish: 'original' })
  const another = act({ type: 'buy', key: toy().key }).result
  act({ type: 'share', id: another.id, finish: 'pearl' })
  const copy = store.world().items[0]
  assert.equal(copy.finish, 'pearl')
  assert.equal(copy.shape, auto.shape)
  assert.deepEqual(defaultLook(copy), defaultLook(me().items.at(-1)))
  assert.equal(hasDiscovery(me(), 'shape'), false)
})

test('styling works on a full tree and a failed share never applies the proposed look', (t) => {
  const { store, owner, me, act, id } = setup(t)
  const { limit } = treeSpace(me())
  store.reward(owner, 32 * limit)
  const model = growth(me(), { lights: false })
  while (me().items.length <= limit) act({ type: 'buy', key: 'toy1' })
  for (const item of me().items.slice(0, limit)) {
    const { x, y } = arrange(me().items, me().height, item, model).suggest()
    act({ type: 'place', id: item.id, x, y })
  }
  const loose = me().items.at(-1)
  const before = store.tree(owner)
  act({ type: 'style', id, finish: 'emerald' })
  act({ type: 'style', id: loose.id, shape: 'heart' })
  assert.deepEqual(store.tree(owner).items, [
    { ...before.items[0], finish: 'emerald' },
    ...before.items.slice(1),
  ])
  for (const item of me().items.slice(1)) act({ type: 'share', id: item.id })
  const full = me()
  const cached = store.tree(owner, '')
  const share = { type: 'share', id, shape: 'star', finish: 'ice', requestId: 'retry' }
  assert.throws(() => act(share), /WORLD_FULL/)
  assert.deepEqual(me(), full)
  assert.deepEqual(store.tree(owner, ''), cached)
  assert.ok(treeSpace(store.world()).full)
})
