import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { DatabaseSync } from 'node:sqlite'
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, rmdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { createStore } from '../server/store.mjs'
import { createGameServer } from '../server/app.mjs'
import { joinSpectators } from '../scripts/spectators.mjs'
import { discoveryKeys, discoveryCount, hasDiscovery } from '../shared/discoveries.mjs'
import { packRoster } from '../shared/live-tree.mjs'

const feed = { type: 'feed' }
const gift = { type: 'hourly' }
const trim = { type: 'tinsel', turns: 2, phase: 24, sag: 50 }
const wrap = (id, shape) => ({ type: 'place', id, shape, x: 0.5, y: 0.5 })
const outfit = { type: 'profile', style: { badge: 'd10' } }
const mark = { kind: 'memory', medal: false, value: 30 }
const collect = (me) => discoveryKeys.filter((key) => hasDiscovery(me, key))
function setup(t) {
  const store = createStore(':memory:', [], undefined, undefined, () => 99, { mutagenRoll: () => 0 })
  t.after(() => store.close())
  return store
}

test('discovery order is stable, old clients can omit the mask and only known bits count', () => {
  assert.deepEqual(discoveryKeys, ['feed', 'place', 'shape', 'tinsel', 'gift', 'arcade', 'together'])
  for (const [i, key] of discoveryKeys.entries()) {
    const me = { discoveries: 1 << i }
    assert.deepEqual(collect(me), [key])
    assert.equal(discoveryCount(me), 1)
  }
  for (const discoveries of [undefined, 0, -1, '127', {}, NaN, 128]) {
    assert.equal(discoveryCount({ discoveries }), 0)
    assert.equal(hasDiscovery({ discoveries }, 'together'), false)
  }
  assert.equal(hasDiscovery({ discoveries: 127 }, 'constructor'), false)
  assert.equal(discoveryCount(undefined), 0)
})

test('a guest can complete the album alone for free with the starter kit and an ordinary game result', (t) => {
  const s = setup(t)
  const { id } = s.login().result
  const toy = s.me(id).items[0].id
  for (const action of [feed, wrap(toy, 'star'), trim, gift, { type: 'share', id: toy }])
    s.act(id, action)
  assert.equal(discoveryCount(s.me(id)), 6)
  assert.throws(() => s.act(id, outfit), /ITEM/)
  const score = s.settleGame(id, 0, mark)
  assert.equal(score.publicIds.size, 0)
  assert.equal(s.me(id, score).discoveries, 127)
  assert.deepEqual(s.act(id, outfit).result, { spent: 0, purchased: [] })
  const { coins, registered, style } = s.me(id)
  assert.equal(registered, false)
  assert.equal(coins, 150)
  assert.equal(style.badge, 'd10')
})

test('only committed actions collect finds, in any order, with a free badge after the last one', (t) => {
  const s = setup(t)
  const { id, token } = s.login().result
  const me = () => s.me(id)
  const act = (action) => s.act(id, action)
  const toy = me().items[0].id
  assert.equal(me().discoveries, 0)
  act({
    type: 'profile',
    name: 'Ducky',
    discoveries: 127,
    unlocked: ['d10'],
    arcade: { memory: { normal: 30 } },
  })
  act({ type: 'hourlyCoins' })
  act({ type: 'buyTinsel', key: 'frost' })
  act({ type: 'equipTinsel', key: 'frost' })
  act({ ...trim, turns: 0 })
  s.reward(id, 1)
  assert.throws(() => s.settleGame(id, 0, { ...mark, value: 0 }), /INVALID/)
  assert.throws(() => act(wrap(toy, 'fake')), /INVALID/)
  assert.throws(() => act({ ...trim, turns: 6 }), /INVALID/)
  assert.throws(() => act({ type: 'labVote', round: 1, key: 'keep' }), /LAB_ENTRY/)
  assert.throws(() => act({ type: 'share', id: 'other' }), /ITEM/)
  assert.throws(() => act({ type: 'vote', target: id }), /TARGET/)
  assert.throws(() => act({ ...outfit, discoveries: 127, purchase: ['d10'] }), /ITEM/)
  assert.equal(me().discoveries, 0)

  s.settleGame(id, 0, mark)
  assert.deepEqual(collect(me()), ['arcade'])
  act({ type: 'share', id: toy })
  const request = { ...gift, requestId: 'sameGift' }
  const awarded = act(request)
  assert.equal(awarded.publicIds.size, 0)
  assert.deepEqual(act(request).result, awarded.result)
  assert.throws(() => act(gift), /COOLDOWN/)
  act(trim)
  act({ type: 'hideTinsel' })
  act({ ...trim, turns: 0 })
  act(wrap(toy))
  act(wrap(toy, 'classic'))
  act(feed)
  assert.deepEqual(
    collect(me()),
    discoveryKeys.filter((key) => key !== 'shape'),
  )
  const before = me()
  assert.throws(
    () => act({ ...outfit, style: { frame: 'f1', badge: 'd10' }, purchase: ['f1'], discoveries: 127 }),
    /ITEM/,
  )
  assert.deepEqual(me(), before)
  act(wrap(toy, 'heart'))
  assert.equal(me().discoveries, 127)
  act(wrap(toy, 'classic'))
  act({ type: 'remove', id: toy })
  act({ type: 'sell', id: toy })
  assert.equal(discoveryCount(me()), 7)
  const coins = me().coins
  assert.throws(() => act({ ...outfit, purchase: ['d10'] }), /INVALID/)
  assert.deepEqual(act(outfit).result, { spent: 0, purchased: [] })
  assert.equal(me().coins, coins)
  assert.deepEqual(me().unlocked, [])
  assert.equal(s.player(id).style.badge, 'd10')
  assert.equal(s.login(token, { id: '96', name: 'DuckTwitch', avatar: '' }).result.id, id)
  assert.equal(me().discoveries, 127)
  act({ type: 'profile', style: { badge: '' } })
  assert.deepEqual(act(outfit).result, { spent: 0, purchased: [] })
  for (const data of [s.player(id), s.players(), s.tree(id), s.world()])
    assert.doesNotMatch(JSON.stringify(data), /"discoveries":/)
})

test('gifts, shares and incoming votes do not award the recipient someone else’s work', (t) => {
  const s = setup(t)
  const a = s.login().result.id,
    b = s.login().result.id
  const id = s.me(a).items[0].id
  s.act(a, wrap(id, 'drop'))
  s.act(a, { type: 'share', id })
  s.act(a, { type: 'give', id, target: b })
  s.act(a, { type: 'vote', target: b })
  assert.deepEqual(collect(s.me(a)), ['place', 'shape', 'together'])
  assert.deepEqual(collect(s.me(b)), [])
  assert.throws(() => s.act(b, { type: 'share', id }), /SHARED/)
  assert.equal(s.me(b).discoveries, 0)
  s.act(b, { type: 'vote', target: a })
  assert.deepEqual(collect(s.me(b)), ['together'])
  s.act(b, wrap(id, 'classic'))
  assert.deepEqual(collect(s.me(b)), ['place', 'together'])
})

test('both donors and non-donating voters count even when the shared tree stays the same', (t) => {
  const s = setup(t)
  const ids = Array.from({ length: 4 }, (_, i) => {
    const id = s.login().result.id
    s.act(id, { type: 'profile', name: 'Discovery' + i })
    s.act(id, feed)
    assert.deepEqual(collect(s.me(id)), ['feed'])
    return id
  })
  for (const id of ids.slice(0, 3)) s.act(id, { type: 'labDonate', round: 1 })
  assert.throws(() => s.act(ids[3], { type: 'labVote', round: 1, key: 'bogus' }), /LAB_OPTION/)
  assert.deepEqual(collect(s.me(ids[3])), ['feed'])
  s.act(ids[3], { type: 'labVote', round: 1, key: 'keep' })
  for (const id of ids) assert.deepEqual(collect(s.me(id)), ['feed', 'together'])
})

test('a read-only migration preserves old finds through removal, sale, hiding, reload and play in two sessions', (t) => {
  const work = fileURLToPath(new URL('../work/', import.meta.url))
  mkdirSync(work, { recursive: true })
  assert.ok(!lstatSync(work).isSymbolicLink())
  const dir = mkdtempSync(join(work, 'discoveries-'))
  const path = join(dir, 'album.sqlite')
  let store, db
  t.after(() => {
    if (db?.isOpen) db.close()
    store?.close()
    assert.ok(!lstatSync(dir).isSymbolicLink())
    for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(path + suffix, { force: true })
    assert.deepEqual(readdirSync(dir), [])
    rmdirSync(dir)
  })
  store = createStore(path)
  const id = store.login().result.id
  const next = store.login().result.id
  const toy = store.me(id).items[0].id
  store.act(id, feed)
  store.act(id, gift)
  store.act(id, trim)
  store.act(id, { type: 'hideTinsel' })
  store.act(id, wrap(toy, 'drop'))
  store.act(id, { type: 'share', id: toy })
  store.settleGame(id, 0, { ...mark, medal: true })
  const otherToy = store.me(id).items[1].id
  store.act(id, { type: 'share', id: otherToy })
  store.act(id, { type: 'give', id: otherToy, target: next })
  store.act(next, feed)
  store.act(id, { type: 'vote', target: next })
  store.close()
  store = undefined
  db = new DatabaseSync(path)
  db.exec("UPDATE players SET data=json_remove(data,'$.discoveries')")
  const data = db.prepare('SELECT data FROM players WHERE id=?')
  const before = data.get(id).data
  store = createStore(path)
  assert.equal(store.me(id).discoveries, 127)
  assert.deepEqual(collect(store.me(next)), ['feed'])
  assert.equal(data.get(id).data, before)
  store.act(id, { type: 'remove', id: toy })
  store.act(id, { type: 'sell', id: toy })
  store.act(id, { ...trim, turns: 0 })
  assert.equal(JSON.parse(data.get(id).data).discoveries, 127)
  const tab = createStore(path)
  try {
    tab.act(next, trim)
    store.act(next, gift)
    assert.deepEqual(collect(tab.me(next)), ['feed', 'tinsel', 'gift'])
  } finally {
    tab.close()
  }
  store.close()
  store = createStore(path)
  assert.equal(store.me(id).discoveries, 127)
  assert.deepEqual(store.act(id, outfit).result, { spent: 0, purchased: [] })
  assert.deepEqual(collect(store.me(next)), ['feed', 'tinsel', 'gift'])
})

test(
  'only the owner gets the new state across tabs and progress stays out of a packed 300-player roster',
  { timeout: 8000 },
  async (t) => {
    const app = createGameServer({ dbPath: ':memory:', twitch: () => false })
    const { store } = app
    const clients = []
    t.after(async () => {
      for (const s of clients) s.disconnect()
      await app.close()
    })
    const [player, other] = Array.from({ length: 300 }, () => store.login().result)
    app.server.listen(0, '127.0.0.1')
    await once(app.server, 'listening')
    await joinSpectators(
      'http://127.0.0.1:' + app.server.address().port,
      [player, player, other],
      clients,
    )
    const [a, b, c] = clients
    const before = packRoster(store.players())
    assert.ok(Array.isArray(before[0]))
    const observer = []
    c.on('state', (state) => observer.push(state))
    const actor = once(a, 'state'),
      sibling = once(b, 'state')
    const result = await a.timeout(3000).emitWithAck('act', gift)
    assert.equal(result.ok, true)
    const [first, second] = await Promise.all([actor, sibling])
    for (const [state] of [first, second]) {
      assert.equal(state.me.id, player.id)
      assert.deepEqual(collect(state.me), ['gift'])
    }
    // A round trip on the other socket drains any earlier updates.
    await c.timeout(2000).emitWithAck('lab:clock')
    assert.deepEqual(observer, [])
    assert.equal(store.me(other.id).discoveries, 0)
    assert.deepEqual(packRoster(store.players()), before)
    assert.doesNotMatch(JSON.stringify(store.players()), /"discoveries":/)
  },
)
