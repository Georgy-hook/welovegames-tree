import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { io } from 'socket.io-client'
import { createGameServer } from '../server/app.mjs'
import { applyWorldDelta, updatePlayers, worldDelta, packWorldDelta } from '../shared/live-tree.mjs'
import { listenWorld, worldFrames } from '../src/session.js'
import { indexedItems } from '../src/tree/turnIndex.js'

const empty = { height: 110, online: 2, contribution: 0, items: [] }
const one = { ...empty, contribution: 1, items: [{ id: 'one', authorId: 'player' }] }
const two = { ...one, contribution: 2, items: [...one.items, { id: 'two', authorId: 'friend' }] }

test('overlapping broadcasts preserve the sender’s copy, unique ids and stable references', () => {
  const immediate = applyWorldDelta(empty, worldDelta(one, 0))
  const packet = structuredClone(worldDelta(two, 0))
  const both = applyWorldDelta(immediate, packet)
  assert.deepEqual(both, two)
  assert.equal(both.items[0], immediate.items[0])
  assert.equal(applyWorldDelta(both, packet), both)
  const fed = applyWorldDelta(both, worldDelta({ ...two, height: 120, contribution: 3 }, 2))
  assert.equal(fed.items, both.items)
  assert.equal(fed.height, 120)
  assert.equal(applyWorldDelta(fed, packet), null)
  assert.equal(applyWorldDelta(one, worldDelta(two, 2)), null)
  const conflict = { ...one, items: [{ id: 'other' }] }
  assert.equal(applyWorldDelta(conflict, worldDelta(two, 1)), null)
  assert.equal(applyWorldDelta(conflict, packet), null)
})

test('spectators combine adjacent fits, keep turns current and never postpone the last gift', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const socket = new EventEmitter()
  const shown = []
  const frames = worldFrames((world) => shown.push(world))
  listenWorld(socket, empty, (world, snapshot) => {
    if (snapshot) {
      frames.clear()
      shown.push(world)
    } else frames.update(world)
  })
  socket.emit('worldDelta', worldDelta(one, 0))
  assert.deepEqual(shown, [one])
  now = 30
  t.mock.timers.tick(30)
  socket.emit('worldDelta', worldDelta(two, 1))
  assert.deepEqual(indexedItems(socket), two.items)
  now = 149
  t.mock.timers.tick(119)
  const grown = { ...two, height: 510, contribution: 42 }
  socket.emit('worldDelta', worldDelta(grown, 2))
  assert.deepEqual(shown, [one])
  now++
  t.mock.timers.tick(1)
  assert.deepEqual(shown, [one, grown])
  assert.equal(shown[0].items[0], shown[1].items[0])

  // An authoritative snapshot or a disconnect retires the scheduled frame.
  frames.update({ ...grown, height: 700 })
  socket.emit('world', empty)
  t.mock.timers.tick(200)
  assert.deepEqual(shown, [one, grown, empty])
  frames.update(one)
  frames.update(two)
  frames.clear()
  t.mock.timers.tick(500)
  assert.deepEqual(shown, [one, grown, empty, one])
})

test('one resync repairs a gap without rendering partial ornaments or losing later feeds', () => {
  const socket = new EventEmitter()
  let requests = 0
  socket.on('syncWorld', () => requests++)
  const shown = []
  listenWorld(socket, empty, (world) => shown.push(world))
  socket.emit('worldDelta', worldDelta(two, 1))
  socket.emit('worldDelta', worldDelta(two, 2))
  assert.equal(requests, 1)
  assert.equal(shown.length, 0)
  socket.emit('world', two)
  socket.emit('worldDelta', worldDelta({ ...two, height: 120, contribution: 3 }, 2))
  socket.emit('worldStats', { height: 130, contribution: 4, online: 3 })
  assert.deepEqual(
    shown.map((w) => w.height),
    [110, 120, 130],
  )
  assert(shown.every((w) => w.items === two.items))
})

test(
  'a contributor, their polling tab and a viewer converge after a rename, a reconnect and a full refresh',
  { timeout: 10000 },
  async (t) => {
    const game = createGameServer({ dbPath: ':memory:', twitch: () => false })
    const sockets = []
    t.after(async () => {
      for (const socket of sockets) socket.close()
      await game.close()
    })
    game.server.listen(0, '127.0.0.1')
    await once(game.server, 'listening')
    const url = 'http://127.0.0.1:' + game.server.address().port
    async function connect(cookie) {
      const res = await fetch(url + '/api/session', {
        method: 'POST',
        headers: cookie ? { Cookie: cookie } : {},
      })
      const { me, world } = await res.json()
      const Cookie = cookie ?? res.headers.get('set-cookie').split(';')[0]
      const socket = io(url, {
        extraHeaders: { Cookie },
        auth: { liveTree: true, playerId: me.id },
        forceNew: true,
        transports: [cookie ? 'polling' : 'websocket'],
      })
      sockets.push(socket)
      const tab = { socket, me, Cookie, players: new Map(), changes: [], snapshots: 0 }
      listenWorld(socket, world, (next) => (tab.world = next))
      socket.on('world', () => tab.snapshots++)
      socket.on('players', (cards) => updatePlayers(tab.players, cards))
      socket.on('updates', (cards) => {
        tab.changes.push(...cards)
        updatePlayers(tab.players, cards)
      })
      await once(socket, 'state')
      return tab
    }
    async function wait(tab, event, ready) {
      while (!ready()) await once(tab.socket, event)
    }
    const actor = await connect()
    const other = await connect(actor.Cookie)
    const viewer = await connect()
    const act = async (payload) => {
      const ack = await actor.socket.timeout(2000).emitWithAck('act', payload)
      assert(ack.ok, ack.error)
    }
    const { id, items } = actor.me
    await act({ type: 'profile', name: 'Polar Star' })
    await act({ type: 'share', id: items[0].id })
    assert.equal(actor.world.items[0].authorName, 'Polar Star')
    await wait(other, 'worldDelta', () => other.world.contribution === 1)
    await wait(viewer, 'updates', () => viewer.players.get(id)?.contribution === 1)
    assert.equal(viewer.players.get(id).name, 'Polar Star')
    assert.equal(viewer.world.online, 2)
    await act({ type: 'feed' })
    await wait(viewer, 'updates', () => viewer.players.get(id)?.height === 120)
    assert(viewer.changes.some(Array.isArray))
    assert.deepEqual(viewer.players.get(id), JSON.parse(JSON.stringify(game.store.player(id))))
    viewer.socket.disconnect()
    await act({ type: 'share', id: items[1].id })
    viewer.socket.connect()
    await once(viewer.socket, 'state')
    assert.equal(viewer.snapshots, 2)
    assert.deepEqual(viewer.world, { ...game.store.world(), online: 2 })
    viewer.socket.emit('syncWorld')
    await once(viewer.socket, 'world')
    await act({ type: 'feed' })
    for (const tab of [actor, other, viewer]) {
      await wait(tab, 'worldDelta', () => tab.world.contribution === 4)
      assert.deepEqual(tab.world, { ...game.store.world(), online: 2 })
    }
    assert.equal(actor.snapshots, 1)
    assert.equal(other.snapshots, 1)
    assert.equal(viewer.snapshots, 3)
  },
)

test('shared toy tuples preserve optional shapes, immutable authors and partially received copies', () => {
  const items = Array.from({ length: 48 }, (_, index) => ({
    id: 'toy-' + index,
    key: 'twitch_k' + index,
    x: index / 48,
    y: 0.23,
    shared: true,
    placedHeight: 110 + index * 10,
    authorId: 'sender-' + index,
    authorName: 'Имя ⭐ «' + index + '»',
    ...(index % 2 ? { shape: 'star' } : {}),
  }))
  const world = { ...empty, items, height: 1190, contribution: 160 }
  const packet = worldDelta(world, 0)
  const packed = packWorldDelta(packet)
  assert.ok(packed.items.every(Array.isArray))
  assert.ok(Buffer.byteLength(JSON.stringify(packed)) < 0.75 * Buffer.byteLength(JSON.stringify(packet)))
  const wire = JSON.parse(JSON.stringify(packed))
  assert.deepEqual(applyWorldDelta(empty, wire), world)
  const partly = { ...world, items: items.slice(0, 27), contribution: 139 }
  const recovered = applyWorldDelta(partly, wire)
  assert.deepEqual(recovered, world)
  assert.equal(recovered.items[1], items[1])
  assert.equal(applyWorldDelta(recovered, wire), recovered)
  const malformed = structuredClone(wire)
  malformed.items[0].pop()
  assert.equal(applyWorldDelta(empty, malformed), null)
  for (const entry of [
    { ...items[0], future: true },
    { ...items[1], x: undefined },
    { ...items[0], shape: undefined },
  ]) {
    const unknown = { ...packet, items: [entry, items[1]] }
    assert.equal(packWorldDelta(unknown), unknown)
  }
  assert.equal(packWorldDelta(packet).items.length, 48)
})
