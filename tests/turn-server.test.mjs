import test from 'node:test'
import assert from 'node:assert/strict'
import { once, EventEmitter } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { io } from 'socket.io-client'
import { createGameServer } from '../server/app.mjs'
import { createStore } from '../server/store.mjs'
import { attachTurns } from '../server/turns.mjs'

const world = 'world'
const place = (id, y = 0.5) => ({ type: 'place', id, x: 0.5, y })
const share = (id) => ({ type: 'share', id })
const reset = (id) => ({ type: 'remove', id })
const sell = (id) => ({ type: 'sell', id })
const watch = (...angles) => ({ ok: true, angles })
const ok = { ok: true }
const fail = (error) => ({ ok: false, error })
const memory = () =>
  createStore(':memory:', [], undefined, undefined, () => 99, { mutagenRoll: () => 99 })

test('the angle belongs to the individual ornament, even after growth, gifts, theft, or selling an original', (t) => {
  const s = memory()
  t.after(() => s.close())
  const { id, token } = s.login().result
  const other = s.login().result.id
  const toy = s.me(id).items[0].id
  for (const item of s.me(other).items) s.act(other, sell(item.id))
  assert.deepEqual(s.turnAngles(id), [])
  assert.throws(() => s.setTurn(id, id, toy, 20), /ITEM/)
  s.act(id, place(toy))
  const before = [s.me(id), s.player(id), s.tree(id)]
  assert.equal(s.setTurn(id, id, toy, 0), false)
  for (const degree of [undefined, null, NaN, Infinity, -1, 360, 0.5, '1', true, {}, []])
    assert.throws(() => s.setTurn(id, id, toy, degree), /INVALID/)
  assert.throws(() => s.setTurn(other, id, toy, 70), /TARGET/)
  assert.throws(() => s.setTurn(other, other, toy, 70), /ITEM/)
  assert.throws(() => s.setTurn('not-a-player', world, toy, 70), /SESSION/)
  assert.equal(s.setTurn(id, id, toy, 359), true)
  assert.equal(s.setTurn(id, id, toy, 359), false)
  assert.deepEqual([s.me(id), s.player(id), s.tree(id)], before)
  assert.equal(s.login(token, { id: '96', name: 'Winter', avatar: '' }).result.id, id)
  assert.deepEqual(s.turnAngles(id), [[toy, 359]])
  s.act(id, { type: 'feed' })
  s.act(id, { ...place(toy, 0.28), shape: 'heart' })
  assert.deepEqual(s.turnAngles(id), [[toy, 359]])
  assert.deepEqual(s.act(id, reset(toy)).turn, [id, toy, 0])
  assert.equal(s.me(id).items.find((item) => item.id === toy).bagYaw, 359)
  assert.deepEqual(s.turnAngles(id), [])
  assert.throws(() => s.setTurn(id, id, toy, 90), /ITEM/)
  const added = s.act(id, { ...share(toy), requestId: 'gift-copy' })
  const copy = s.world().items[0].id
  assert.deepEqual(added.turn, [world, copy, 359])
  assert.equal('bagYaw' in s.world().items[0], false)
  assert.equal(s.act(id, { ...share(toy), requestId: 'gift-copy' }).turn, undefined)
  assert.deepEqual(s.act(id, place(toy)).turn, [id, toy, 359])
  assert.equal('bagYaw' in s.tree(id).items[0], false)
  const snapshot = s.worldView(true),
    beforeWorld = s.world()
  s.setTurn(id, id, toy, 90)
  assert.deepEqual(s.turnAngles(world), [[copy, 359]])
  assert.equal(s.setTurn(id, world, copy, 42), true)
  assert.deepEqual(s.turnAngles(id), [[toy, 90]])
  assert.deepEqual(s.act(id, { type: 'give', id: toy, target: other }).turn, [id, toy, 0])
  assert.deepEqual(s.turnAngles(id), [])
  assert.deepEqual(s.turnAngles(other), [])
  assert.throws(() => s.setTurn(id, id, toy, 5), /ITEM/)
  assert.throws(() => s.setTurn(other, other, toy, 5), /ITEM/)
  assert.throws(() => s.setTurn(other, world, copy, 5), /ITEM/)
  assert.deepEqual(s.act(other, place(toy)).turn, [other, toy, 90])
  s.setTurn(other, other, toy, 13)
  assert.deepEqual(s.act(id, { type: 'steal', target: other }).turn, [other, toy, 0])
  assert.deepEqual(s.turnAngles(other), [])
  assert.throws(() => s.setTurn(other, other, toy, 5), /ITEM/)
  assert.deepEqual(s.act(id, place(toy)).turn, [id, toy, 13])
  assert.deepEqual(s.act(id, sell(toy)).turn, [id, toy, 0])
  assert.throws(() => s.setTurn(id, id, toy, 12), /ITEM/)
  assert.deepEqual(s.turnAngles(id), [])
  assert.deepEqual(s.turnAngles(world), [[copy, 42]])
  assert.equal(s.setTurn(id, world, copy, 0), true)
  assert.deepEqual(s.turnAngles(world), [])
  assert.equal(s.worldView(true).itemsTag, snapshot.itemsTag)
  assert.equal(s.worldView(true).items, snapshot.items)
  assert.deepEqual(s.world(), beforeWorld)
})

async function network(t) {
  const app = createGameServer({ dbPath: ':memory:', twitch: () => false })
  const sockets = []
  t.after(async () => {
    for (const socket of sockets) socket.close()
    await app.close()
  })
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const base = 'http://127.0.0.1:' + app.server.address().port
  async function connect(account, transport = 'websocket') {
    const socket = io(base, {
      extraHeaders: account ? { Cookie: 'wlgtree=' + account.token } : {},
      auth: { liveTree: true },
      transports: [transport],
      forceNew: true,
      reconnection: false,
    })
    sockets.push(socket)
    if (!account) return (await once(socket, 'connect_error', { signal: t.signal }))[0].message
    await once(socket, 'state', { signal: t.signal })
    const deltas = [],
      events = []
    socket.onAny((event, ...args) => {
      if (event === 'turn:delta') deltas.push(args)
      else events.push(event)
    })
    const send = (...args) => socket.timeout(4000).emitWithAck(...args)
    return {
      socket,
      deltas,
      events,
      send,
      watch: (id) => send('turn:watch', id),
      set: (...args) => send('turn:set', ...args),
      act: (a) => send('act', a),
      next: () => once(socket, 'turn:delta', { signal: t.signal }),
    }
  }
  return { s: app.store, connect }
}

test(
  'live guests and owners only receive turns for the current tree, including resets, share and reconnect',
  { timeout: 14000 },
  async (t) => {
    // Drain presence once, then verify that applying a turn dirties no game channels.
    t.mock.timers.enable({ apis: ['setInterval'] })
    const { s, connect } = await network(t)
    assert.equal(await connect(null), 'SESSION')
    const owner = s.login().result,
      guest = s.login().result
    const { id } = owner
    const [first, second] = s.me(id).items.map((i) => i.id)
    s.act(id, place(first, 0.25))
    s.act(id, place(second, 0.7))
    const [a, b, c] = await Promise.all([connect(owner), connect(guest, 'polling'), connect(guest)])
    t.mock.timers.tick(500)
    assert.deepEqual(await a.set(id, first, 30), fail('TARGET'))
    for (const tab of [a, b]) assert.deepEqual(await tab.watch(id), watch())
    assert.deepEqual(await c.watch(world), watch())
    assert.deepEqual(await b.set(id, first, 90), fail('TARGET'))
    assert.deepEqual(await b.set(guest.id, first, 90), fail('TARGET'))
    assert.deepEqual(await a.set(id, first, 360), fail('INVALID'))
    assert.deepEqual(await a.set(id, first, '90'), fail('INVALID'))
    assert.deepEqual(await a.set(id, first), fail('INVALID'))
    assert.deepEqual(await a.set(id, 'old', 90), fail('ITEM'))
    for (const tab of [a, b, c]) tab.events.length = 0
    const received = Promise.all([a.next(), b.next()])
    assert.deepEqual(await a.set(id, first, 45), ok)
    assert.deepEqual(await received, [
      [id, [[first, 45]]],
      [id, [[first, 45]]],
    ])
    assert.deepEqual(await a.set(id, first, 45), ok)
    await wait(70)
    t.mock.timers.tick(500)
    for (const tab of [a, b, c]) {
      assert.equal(typeof (await tab.send('lab:clock')), 'number')
      assert.deepEqual(tab.events, [])
    }
    assert.equal(a.deltas.length, 1)
    assert.equal(b.deltas.length, 1)
    assert.deepEqual(c.deltas, [])
    const copied = c.next()
    assert.ok((await a.act(share(first))).ok)
    const copy = s.world().items[0].id
    assert.deepEqual(await copied, [world, [[copy, 45]]])
    assert.deepEqual(await c.set(world, copy, 38), fail('ITEM'))
    assert.deepEqual(await a.watch(world), watch([copy, 45]))
    assert.deepEqual(await a.set(id, first, 180), fail('TARGET'))
    assert.deepEqual(await a.set(world, first, 180), fail('ITEM'))
    const turned = Promise.all([a.next(), c.next()])
    assert.deepEqual(await a.set(world, copy, 179), ok)
    assert.deepEqual(await turned, [
      [world, [[copy, 179]]],
      [world, [[copy, 179]]],
    ])
    assert.equal(b.deltas.length, 1)
    const old = c.deltas.length
    assert.deepEqual(await c.watch(''), watch())
    const cleared = a.next()
    assert.deepEqual(await a.set(world, copy, 0), ok)
    assert.deepEqual(await cleared, [world, [[copy, 0]]])
    assert.deepEqual(await c.watch(world), watch())
    assert.equal(c.deltas.length, old)
    assert.deepEqual(await a.watch(id), watch([first, 45]))
    const removed = b.next()
    assert.ok((await a.act(reset(first))).ok)
    assert.deepEqual(await removed, [id, [[first, 0]]])
    assert.deepEqual(await b.watch(id), watch())
    const replaced = b.next()
    assert.ok((await a.act(place(first, 0.25))).ok)
    assert.deepEqual(await replaced, [id, [[first, 45]]])
    a.socket.close()
    const fresh = await connect(owner)
    assert.deepEqual(await fresh.watch(id), watch([first, 45]))
    const sold = b.next()
    assert.ok((await fresh.act(sell(first))).ok)
    assert.deepEqual(await sold, [id, [[first, 0]]])
    assert.deepEqual(await fresh.set(id, first, 1), fail('ITEM'))
    assert.deepEqual(await b.watch('nonexistent'), fail('TARGET'))
    assert.deepEqual(await b.watch(12), fail('INVALID'))
    assert.deepEqual(await b.send('turn:watch'), fail('INVALID'))
    const count = b.deltas.length
    const final = fresh.next()
    fresh.socket.emit('turn:set', id, second, 12)
    assert.deepEqual(await final, [id, [[second, 12]]])
    assert.deepEqual(await b.watch(id), watch([second, 12]))
    assert.equal(b.deltas.length, count)
    s.logout(owner.token)
    assert.deepEqual(await fresh.set(id, second, 15), fail('SESSION'))
    assert.deepEqual(await fresh.watch(id), fail('SESSION'))
    assert.deepEqual(s.turnAngles(id), [[second, 12]])
  },
)

test('300 watchers receive a single compact 150-copy batch, last writes win and rapid switches shed pending packets', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const store = memory()
  const lifetime = new AbortController()
  t.after(() => {
    lifetime.abort()
    store.close()
  })
  const users = Array.from({ length: 300 }, () => store.login().result)
  const authors = users.slice(0, 150)
  for (const { id } of authors) for (let i = 0; i < 3; i++) store.act(id, { type: 'feed' })
  for (const { id } of authors) store.act(id, share(store.me(id).items[0].id))
  const before = store.worldView(true)
  const profiles = store.players()
  const rooms = new Map(),
    listeners = new EventEmitter(),
    broadcasts = []
  listeners.sockets = { adapter: { rooms } }
  listeners.to = (key) => ({
    emit(name, ...args) {
      broadcasts.push([name, ...args])
      for (const subscriber of rooms.get(key)) subscriber.packets.push(args)
    },
  })
  const publish = attachTurns(listeners, {
    store,
    allow: () => true,
    signal: lifetime.signal,
    session: (socket) => socket.data.playerId,
  })
  const tabs = users.map(({ id }) => {
    const socket = new EventEmitter()
    socket.data = { playerId: id }
    socket.connected = true
    socket.packets = []
    socket.join = (key) => {
      if (!rooms.has(key)) rooms.set(key, new Set())
      rooms.get(key).add(socket)
    }
    socket.leave = (key) => rooms.get(key)?.delete(socket)
    listeners.emit('connection', socket)
    socket.call = (...args) => {
      let result
      socket.emit(...args, (r) => {
        result = r
      })
      return result
    }
    assert.deepEqual(socket.call('turn:watch', world), watch())
    return socket
  })
  const expected = before.items.map(({ id }, index) => {
    assert.deepEqual(tabs[index].call('turn:set', world, id, 300), ok)
    assert.deepEqual(tabs[index].call('turn:set', world, id, index + 1), ok)
    return [id, index + 1]
  })
  assert.equal(broadcasts.length, 0)
  t.mock.timers.tick(100)
  assert.deepEqual(broadcasts, [['turn:delta', world, expected]])
  assert.ok(Buffer.byteLength(JSON.stringify(broadcasts[0])) < 7200)
  assert.deepEqual(store.players(), profiles)
  assert.equal(store.worldView(true).itemsTag, before.itemsTag)
  assert.equal(store.worldView(true).items, before.items)
  for (const socket of tabs) {
    assert.equal(socket.packets.length, 1)
    assert.equal(socket.packets[0][1], broadcasts[0][2])
  }
  const toy = before.items[0].id,
    changed = [[toy, 0]]
  assert.deepEqual(tabs[0].call('turn:set', world, toy, 0), ok)
  for (const tab of tabs.slice(1)) {
    tab.emit('turn:watch', tab.data.playerId)
    tab.emit('turn:watch', world)
    tab.emit('turn:watch', '')
  }
  t.mock.timers.tick(100)
  assert.deepEqual(broadcasts[1], ['turn:delta', world, changed])
  assert.equal(tabs[0].packets.length, 2)
  assert.ok(tabs.slice(1).every((tab) => tab.packets.length === 1))
  const resync = tabs[1].call('turn:watch', world)
  assert.ok(resync.ok)
  assert.deepEqual(new Map(resync.angles), new Map(expected.slice(1)))
  // A turn arrives just before the only subscriber leaves. Removing the
  // ornament in the meantime must cancel this pending value for the next guest.
  const owner = users[2].id
  const personal = store.me(owner).items[0].id
  store.act(owner, place(personal))
  assert.deepEqual(tabs[2].call('turn:watch', owner), watch())
  tabs[2].emit('turn:set', owner, personal, 240)
  tabs[2].emit('turn:watch', '')
  publish(...store.act(owner, reset(personal)).turn)
  assert.deepEqual(tabs[3].call('turn:watch', owner), watch())
  t.mock.timers.tick(100)
  assert.equal(broadcasts.length, 2)
  assert.deepEqual(tabs[0].call('turn:set', world, toy, 180), ok)
  lifetime.abort()
  t.mock.timers.tick(100)
  assert.equal(broadcasts.length, 2)
})
