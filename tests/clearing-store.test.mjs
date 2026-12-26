import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { once } from 'node:events'
import { io } from 'socket.io-client'
import { createGameServer } from '../server/app.mjs'
import { lstatSync, mkdirSync, mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { createStore } from '../server/store.mjs'
import { clearingStatus } from '../shared/clearing.mjs'
import {
  packRoster,
  unpackRoster,
  updatePlayers,
  growthCard,
  packGrowth,
  growthRowsVersion,
  listenPlayers,
} from '../shared/live-tree.mjs'
import { arrangeView } from '../src/tree/layout.js'
import { growth } from '../src/tree/growth.js'

const feed = { type: 'feed' }
const trim = { type: 'tinsel', turns: 2, phase: 24, sag: 50 }
const wrap = (id, shape, { x, y } = { x: 0.5, y: 0.5 }) => ({ type: 'place', id, shape, x, y })
const kindle = (key, before = 0) => ({ type: 'kindle', key, before })
const lights = (key) => ({ type: 'lights', key })
const wire = (v) => JSON.parse(JSON.stringify(v))
function setup(t) {
  const store = createStore(':memory:', [], undefined, undefined, () => 99)
  t.after(() => store.close())
  return store
}

test('five free sparks grant one private feed per finished lantern, even after retries or palette changes', (t) => {
  const s = setup(t)
  const { id, token } = s.login().result
  const act = (a) => s.act(id, a)
  const me = () => s.me(id)
  const toy = me().items[0].id
  const spoof = { lights: 'aurora', clearing: [1, 2, 2], decorRevision: 999, discoveries: 127 }
  act({ type: 'profile', name: 'Snowy', ...spoof })
  assert.equal(act(lights('honey')).public, false)
  for (const view of [me(), s.player(id), s.tree(id)]) {
    for (const key of ['clearing', 'lights', 'decorRevision']) assert.ok(!Object.hasOwn(view, key))
  }
  for (const a of [kindle('berry'), lights('berry'), { ...kindle('ice'), ...spoof }])
    assert.throws(() => act(a), /INVALID/)
  act(feed)
  act(feed)
  assert.equal(clearingStatus(me()).available, 1)
  const first = { ...kindle('ice'), requestId: 'same-ice' }
  assert.equal(act(first).public, true)
  assert.equal(act(first).ids.size, 0)
  assert.deepEqual(s.tree(id).clearing, [0, 1, 0])
  assert.equal(s.player(id).lights, undefined)
  assert.equal(act(lights('honey')).public, false)
  const before = s.player(id)
  assert.throws(() => act(kindle('berry')), /INVALID/)
  assert.equal(act({ type: 'hourly' }).public, false)
  for (const a of [
    kindle('ice'),
    { ...first, before: 1 },
    lights('ice'),
    kindle('ice', '1'),
    kindle('fake'),
  ])
    assert.throws(() => act(a), /INVALID/)
  assert.deepEqual(s.player(id), before)
  const finish = { ...kindle('ice', 1), requestId: 'finish-ice' }
  assert.equal(me().food, 1)
  assert.equal(act(finish).public, true)
  assert.equal(act(finish).ids.size, 0)
  assert.throws(() => act(kindle('ice', 1)), /INVALID/)
  assert.equal(me().lights, 'ice')
  assert.equal(me().food, 2)
  act(wrap(toy, 'star'))
  assert.equal(clearingStatus(me()).available, 2)
  act(kindle('berry'))
  act(kindle('aurora'))
  assert.equal(s.tree(id).lights, 'berry')
  assert.equal(me().food, 3)
  assert.deepEqual(me().clearing, [1, 2, 1])
  act(trim)
  act(kindle('aurora', 1))
  assert.equal(me().lights, 'aurora')
  assert.equal(me().food, 4)
  assert.equal(me().coins, 150)
  assert.equal(me().contribution, 2)
  assert.equal(s.world().contribution, 2)
  assert.equal(s.world().clearing, undefined)
  act({ type: 'share', id: toy })
  s.settleGame(id, 0, { kind: 'memory', medal: false, value: 30 })
  assert.equal(me().discoveries, 127)
  assert.deepEqual(clearingStatus(me()), { levels: [1, 2, 2], earned: 5, spent: 5, available: 0 })
  assert.throws(() => act(kindle('aurora', 2)), /INVALID/)
  assert.equal(act(lights('honey')).public, true)
  assert.equal(s.player(id).lights, 'honey')
  assert.equal(act(lights('honey')).public, false)
  act(lights('ice'))
  assert.equal(me().food, 4)
  act(feed)
  assert.equal(s.login(token, { id: '96', name: 'BlueLights', avatar: '' }).result.id, id)
  assert.equal(s.tree(id).tinsel.turns, 2)
  for (const view of [me(), s.player(id), s.tree(id), s.players()[0]]) {
    assert.deepEqual(view.clearing, [1, 2, 2])
    assert.equal(view.lights, 'ice')
    assert.equal(view.decorRevision, 1)
    view.clearing[0] = 0
  }
  const roster = s.players()
  assert.deepEqual(roster[0].clearing, [1, 2, 2])
  const packed = packRoster(roster)
  assert.ok(Array.isArray(packed[0]))
  assert.deepEqual(unpackRoster(wire(packed)), wire(roster))
  assert.doesNotMatch(
    JSON.stringify([roster, s.tree(id)]),
    /"(discoveries|earned|available|spent|food)":/,
  )
})

test('only an actual visible change advances the ornament marker, including gifts and theft from another tree', (t) => {
  const s = setup(t)
  const id = s.login().result.id,
    other = s.login().result.id
  const act = (a) => s.act(id, a)
  const [toy, b, c] = s.me(id).items.map((i) => i.id)
  const revision = (n) => {
    for (const view of [s.tree(id), s.player(id), s.me(id)]) assert.equal(view.decorRevision ?? 0, n)
    assert.equal(s.me(other).decorRevision, undefined)
  }
  const hang = { ...wrap(toy), requestId: 'hang' }
  assert.equal(act(hang).ornamentChanged, id)
  assert.equal(act(hang).public, false)
  assert.equal(act(wrap(toy)).public, false)
  act(wrap(toy, 'classic'))
  act({ type: 'profile', name: 'Snowcap' })
  s.act(other, { type: 'vote', target: id })
  act({ type: 'share', id: toy })
  act(feed)
  act(trim)
  act(kindle('berry'))
  revision(1)
  const tree = s.tree(id)
  const hook = arrangeView(tree.items, growth(tree, { lights: false })).positions[0].point
  assert.equal(act(wrap(toy, 'classic', hook)).public, false)
  assert.deepEqual(s.tree(id).items, tree.items)
  act(wrap(toy, 'star', hook))
  revision(2)
  assert.equal(act(wrap(toy, undefined, hook)).public, false)
  act(wrap(toy, undefined, { x: 0.5, y: 0.82 }))
  revision(3)
  assert.throws(() => act(wrap(toy, 'fake')), /INVALID/)
  revision(3)
  act({ type: 'remove', id: toy })
  assert.equal(act({ type: 'remove', id: toy }).public, false)
  revision(4)
  act(wrap(toy))
  act({ type: 'sell', id: toy })
  revision(6)
  act(wrap(b))
  act({ type: 'give', id: b, target: other })
  revision(8)
  act(wrap(c))
  const theft = s.act(other, { type: 'steal', target: id })
  assert.equal(theft.ornamentChanged, id)
  revision(10)
  assert.deepEqual(s.tree(id).items, [])
  const loose = s.me(other).items[0].id
  assert.equal(s.act(other, { type: 'sell', id: loose }).public, false)
  revision(10)
})

test('legacy saves infer sparks, retries from a second tab cannot spend twice, values survive a restart', (t) => {
  const work = fileURLToPath(new URL('../work/', import.meta.url))
  mkdirSync(work, { recursive: true })
  assert.ok(!lstatSync(work).isSymbolicLink())
  const dir = mkdtempSync(join(work, 'clearing-'))
  const path = join(dir, 'test.sqlite')
  let store, db
  t.after(() => {
    if (db?.isOpen) db.close()
    store?.close()
    assert.ok(!lstatSync(dir).isSymbolicLink())
    for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(path + suffix, { force: true })
    rmdirSync(dir)
  })
  store = createStore(path)
  const id = store.login().result.id
  const toy = store.me(id).items[0].id
  store.act(id, feed)
  store.act(id, wrap(toy))
  store.close()
  store = undefined
  db = new DatabaseSync(path)
  db.exec("UPDATE players SET data=json_remove(data,'$.discoveries','$.decorRevision')")
  const data = db.prepare('SELECT data FROM players WHERE id=?')
  const before = data.get(id).data
  store = createStore(path)
  assert.equal(clearingStatus(store.me(id)).available, 2)
  assert.equal(store.tree(id).decorRevision, undefined)
  assert.equal(before, data.get(id).data)
  const tab = createStore(path)
  try {
    store.act(id, kindle('aurora'))
    const first = store.player(id).treeRevision
    assert.throws(() => tab.act(id, kindle('aurora')), /INVALID/)
    tab.act(id, kindle('aurora', 1))
    assert.equal(tab.player(id).treeRevision, first + 1)
    assert.deepEqual(store.me(id).clearing, [0, 0, 2])
    store.act(id, { type: 'remove', id: toy })
    assert.equal(store.player(id).treeRevision, first + 2)
  } finally {
    tab.close()
  }
  store.close()
  store = createStore(path)
  for (const view of [store.me(id), store.player(id), store.tree(id)]) {
    assert.deepEqual(view.clearing, [0, 0, 2])
    assert.equal(view.lights, 'aurora')
    assert.equal(view.decorRevision, 1)
  }
  assert.equal(clearingStatus(store.me(id)).available, 0)
  assert.equal(store.me(id).food, 3)
})

test('300 packed profiles and both delta formats retain lights through feed, simultaneous moves and resync', (t) => {
  const s = setup(t)
  const roster = Array.from({ length: 300 }, (_, i) => {
    const { id } = s.login().result
    const base = wire(s.player(id))
    if (i === 0) return base
    const extra =
      i % 2 ? { clearing: [0, 1, 0] } : { clearing: [1, 2, 2], lights: 'aurora', decorRevision: i }
    return { ...base, ...extra }
  })
  const rows = packRoster(roster)
  assert.ok(rows.every(Array.isArray))
  assert.deepEqual(unpackRoster(wire(rows)), roster)
  const card = roster[2]
  for (const pack of [growthCard, packGrowth]) {
    const players = new Map([[card.id, card]])
    const growth = { ...card, height: 120, contribution: 1, treeRevision: 2 }
    const batch = { changed: false, growthOnly: true, negotiated: true }
    assert.ok(updatePlayers(players, [pack(growth)], undefined, batch))
    assert.equal(batch.growthOnly, true)
    assert.deepEqual(players.get(card.id), growth)
    const both = { ...growth, height: 130, contribution: 2, treeRevision: 4, decorRevision: 3 }
    const combined = [...pack(both), both.decorRevision]
    assert.ok(updatePlayers(players, [combined], undefined, batch))
    assert.equal(batch.growthOnly, false)
    assert.deepEqual(players.get(card.id), both)
    batch.changed = false
    assert.ok(updatePlayers(players, [combined], undefined, batch))
    assert.equal(batch.changed, false)
    assert.equal(updatePlayers(players, [[...pack(both), 1]], undefined, batch), false)
    assert.equal(updatePlayers(players, [[...pack(both), '4']], undefined, batch), false)
    assert.deepEqual(players.get(card.id), both)
  }
})

test(
  'a lights change, a move and growth in one flush reach both old and compact viewers together',
  { timeout: 8000 },
  async (t) => {
    // Freeze just the recurring flushes so successive network frames really
    // land in one batch, even on a busy CI machine.
    t.mock.timers.enable({ apis: ['setInterval'] })
    const app = createGameServer({ dbPath: ':memory:', twitch: () => false })
    const { store } = app
    const owner = store.login().result,
      viewer = store.login().result
    const tabs = []
    t.after(async () => {
      for (const tab of tabs) tab.socket.close()
      await app.close()
    })
    const { id } = owner
    const toy = store.me(id).items[0].id
    app.server.listen(0, '127.0.0.1')
    await once(app.server, 'listening')
    const url = 'http://127.0.0.1:' + app.server.address().port
    for (const [user, growthRows] of [
      [owner, growthRowsVersion],
      [viewer, growthRowsVersion],
      [viewer, undefined],
    ]) {
      const socket = io(url, {
        extraHeaders: { Cookie: 'wlgtree=' + user.token },
        auth: { liveTree: true, growthRows },
        transports: ['websocket'],
        forceNew: true,
        reconnection: false,
      })
      const tab = { socket }
      tabs.push(tab)
      listenPlayers(socket, (players, growthOnly) => {
        tab.card = players.get(id)
        tab.growthOnly = growthOnly
      })
      await once(socket, 'state', { signal: t.signal })
    }
    async function flush(...actions) {
      for (const action of actions) {
        const result = await tabs[0].socket.timeout(2000).emitWithAck('act', action)
        assert.ok(result.ok, result.error)
      }
      const updates = tabs.map(({ socket }) => once(socket, 'updates', { signal: t.signal }))
      t.mock.timers.tick(500)
      const packets = await Promise.all(updates)
      const expected = wire(store.player(id))
      for (const tab of tabs) assert.deepEqual(tab.card, expected)
      return packets.map(([rows]) => rows[0])
    }
    await flush() // initial presence
    const first = await flush(feed, kindle('berry'), wrap(toy, 'heart'), feed)
    for (const card of first) {
      assert.equal(card.lights, 'berry')
      assert.deepEqual(card.clearing, [1, 0, 0])
      assert.equal(card.decorRevision, 1)
      assert.equal(card.food, undefined)
      assert.equal(card.discoveries, undefined)
    }
    const changed = await flush(wrap(toy, 'drop'), feed)
    assert.equal(changed[1][0], store.uniqueSeed(tabs[0].card) ? tabs[0].card.seed : id)
    assert.equal(changed[2][0], id)
    for (const row of changed) assert.equal(row[7], 2)
    assert.ok(tabs.every((tab) => tab.growthOnly === false))
    const last = await flush(feed)
    assert.ok(last.every((row) => row.length === 7))
    assert.ok(
      tabs.every(
        (tab) => tab.growthOnly === true && tab.card.lights === 'berry' && tab.card.decorRevision === 2,
      ),
    )
    const reset = await flush(wrap(toy, 'star'), lights('honey'), { type: 'share', id: toy })
    for (const card of reset) {
      assert.equal(card.lights, 'honey')
      assert.equal(card.decorRevision, 3)
    }
  },
)
