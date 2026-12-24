import { EventEmitter, once } from 'node:events'
import assert from 'node:assert/strict'
import test from 'node:test'
import { io, Socket } from 'socket.io-client'
import { discardBufferedActions } from '../src/session.js'
import { createGameServer } from '../server/app.mjs'
import { createStore } from '../server/store.mjs'
import {
  growthCard,
  growthRowsVersion,
  listenPlayers,
  packGrowth,
  updatePlayers,
} from '../shared/live-tree.mjs'

const sample = {
  id: '00000000-0000-0000-0000-000000000001',
  name: 'Polar',
  seed: 2147483646,
  treeRevision: 7,
  contribution: 3,
  height: 140,
  color: 'green',
  secondary: null,
  species: 'pine',
}

test('compact growth preserves every combination and falls back on a new palette', () => {
  const colors = ['green', 'blue', 'orange', 'violet']
  const changes = []
  for (const color of colors)
    for (const secondary of [...colors, null])
      for (const species of ['pine', 'spruce', 'fir']) {
        const card = { ...sample, color, secondary, species }
        const players = new Map([[sample.id, sample]])
        assert.ok(updatePlayers(players, [packGrowth(card)]))
        assert.deepEqual(players.get(sample.id), card)
        changes.push(card)
      }
  assert.ok(
    JSON.stringify(changes.map(packGrowth)).length < JSON.stringify(changes.map(growthCard)).length / 2,
  )
  const future = { ...sample, color: 'amber' }
  assert.deepEqual(packGrowth(future), growthCard(future))
})

test('reordered, missing and colliding player keys never transfer progress between users', () => {
  const socket = new EventEmitter()
  let syncs = 0
  socket.on('syncPlayers', () => syncs++)
  const draws = []
  listenPlayers(socket, (map) => draws.push([...map.values()]))
  const b = { ...sample, seed: 22, id: 'b' }
  const grown = { ...sample, height: 150 }
  const collision = { ...sample, id: 'c' }
  socket.emit('players', [b, sample], 12)
  socket.emit('updates', [packGrowth(grown)], 13)
  assert.deepEqual(draws[0], [b, sample])
  assert.deepEqual(draws[1], [b, grown])
  socket.emit('updates', [packGrowth(sample)], 15)
  socket.emit('updates', [packGrowth(sample)], 16)
  assert.equal(syncs, 1)
  assert.equal(draws.length, 2)
  socket.emit('players', [sample, b], 16)
  socket.emit('updates', [collision], 17)
  socket.emit('updates', [growthCard(grown)], 18)
  assert.deepEqual(draws.at(-1), [grown, b, collision])
  socket.emit('updates', [packGrowth(grown)], 19)
  assert.equal(syncs, 2)
  socket.emit('players', [b], 0)
  socket.emit('updates', [packGrowth(grown)], 1)
  assert.equal(syncs, 3)
  socket.emit('players', [sample])
  socket.emit('updates', [growthCard(grown)])
  assert.deepEqual(draws.at(-1), [grown])
})

test('a missing UUID fallback requests one fresh roster before publishing growth', () => {
  const socket = new EventEmitter()
  const draws = []
  let requests = 0
  socket.on('syncPlayers', () => requests++)
  listenPlayers(socket, (map) => draws.push([...map.values()]))
  const missing = { ...sample, id: 'other', name: 'Other' }
  socket.emit('players', [sample], 0)
  socket.emit('updates', [growthCard(missing)], 1)
  socket.emit('updates', [growthCard(sample)], 2)
  assert.equal(requests, 1)
  assert.deepEqual(draws, [[sample]])
  socket.emit('players', [missing, sample], 2)
  const grown = { ...missing, height: 150 }
  socket.emit('updates', [growthCard(grown)], 3)
  assert.deepEqual(draws.at(-1), [grown, sample])
})

test('only pure growth can yield and duplicate rows advance the sequence without rendering', () => {
  const socket = new EventEmitter()
  const draws = []
  socket.on('syncPlayers', () => assert.fail('Unexpected roster gap'))
  listenPlayers(socket, (map, growthOnly) => draws.push([[...map.values()], growthOnly]))
  const other = { ...sample, seed: 22, id: 'other' }
  const changed = { ...sample, secondary: 'orange' }
  const grown = { ...changed, treeRevision: 8, height: 150 }
  const renamed = { ...other, name: 'Renamed' }
  socket.emit('players', [sample, other], 12)
  socket.emit('updates', [packGrowth(sample), growthCard(other)], 13)
  socket.emit('updates', [packGrowth(changed)], 14)
  socket.emit('updates', [growthCard(changed)], 15)
  socket.emit('updates', [packGrowth(grown), renamed], 16)
  socket.emit('updates', [{ ...renamed, online: false }], 17)
  // Reconnect to a server with no sequence or numeric rows.
  socket.emit('players', [sample])
  socket.emit('updates', [growthCard(grown)])
  assert.deepEqual(draws, [
    [[sample, other], false],
    [[changed, other], true],
    [[grown, renamed], false],
    [[grown, { ...renamed, online: false }], false],
    [[sample], false],
    [[grown], true],
  ])
})

test('a 300-player growth snapshot survives a reconnect with reordered players and a reset sequence', () => {
  const socket = new EventEmitter()
  const draws = []
  socket.on('syncPlayers', () => assert.fail('Unexpected roster gap'))
  listenPlayers(socket, (map, growthOnly) => draws.push({ cards: [...map.values()], growthOnly }))
  const players = Array.from({ length: 300 }, (_, i) => ({
    ...sample,
    id: sample.id.slice(0, -3) + String(i).padStart(3, '0'),
    seed: sample.seed - i,
  }))
  const wave = players.map((p) => ({ ...p, height: 150, contribution: 4, treeRevision: 8 }))
  const rows = wave.map(packGrowth)
  const bytes = (data) => Buffer.byteLength('42' + JSON.stringify(['updates', data, 42]))
  assert.ok(bytes(rows) < bytes(wave.map(growthCard)) / 2)
  socket.emit('players', players, 41)
  socket.emit('updates', rows, 42)
  // Capture an in-flight transition before the replacement snapshot arrives.
  const replacement = wave.toReversed()
  replacement[0] = { ...replacement[0], treeRevision: 9, name: 'New name' }
  socket.emit('players', replacement, 0)
  const latest = { ...replacement[0], height: 160, contribution: 5, treeRevision: 10 }
  socket.emit('updates', [packGrowth(latest)], 1)
  assert.deepEqual(
    draws.map((draw) => draw.growthOnly),
    [false, true, false, true],
  )
  assert.deepEqual(draws[1].cards, wave)
  assert.deepEqual(draws[2].cards, replacement)
  assert.deepEqual(draws[3].cards, [latest, ...replacement.slice(1)])
})

test('a sleeping tab never replays buffered actions when it wakes on a new socket', async () => {
  // Use the real Socket.IO ACK and reconnect queues with a local transport stub.
  let expired = false
  const sent = []
  const socket = new Socket(
    {
      engine: { _hasPingExpired: () => expired },
      setTimeoutFn: setTimeout,
      clearTimeoutFn: clearTimeout,
      _packet: (packet) => sent.push(packet),
    },
    '/',
  )
  socket.on('disconnect', () => discardBufferedActions(socket))
  socket.onconnect('before')
  const act = (type) => socket.timeout(500).emitWithAck('act', { type })
  const pending = act('share')
  expired = true
  const results = Promise.allSettled([
    pending,
    act('give'),
    act('feed'),
    socket.timeout(500).emitWithAck('game:balance'),
  ])
  socket.emit('game:start', 'snake', 41)
  socket.emit('game:move', 'round', 2, 1)
  socket.emit('game:leave', 41)
  socket.emit('syncWorld')
  assert.equal(socket.connected, true)
  assert.equal(socket.sendBuffer.length, 7)
  socket.onclose('ping timeout')
  expired = false
  socket.onconnect('after')
  assert.deepEqual(
    sent.map((packet) => packet.data[0]),
    ['act', 'syncWorld'],
  )
  for (const result of await results) {
    assert.equal(result.status, 'rejected')
    assert.match(result.reason.message, /disconnected/)
  }
  const fresh = act('feed')
  assert.deepEqual(sent.at(-1).data, ['act', { type: 'feed' }])
  socket.onack({ id: sent.at(-1).id, data: [{ ok: true }] })
  assert.deepEqual(await fresh, { ok: true })
})

test('the frozen broadcast view shares items across feeds and isolates writable store snapshots', (t) => {
  const store = createStore(':memory:')
  t.after(() => store.close())
  const { id } = store.login().result
  const items = store.me(id).items
  const first = store.act(id, { type: 'share', id: items[0].id })
  const feed = store.act(id, { type: 'feed' })
  assert.equal(first.worldView.items, feed.worldView.items)
  assert.equal(store.worldView().items, feed.worldView.items)
  assert.ok(Object.isFrozen(first.worldView.items))
  assert.ok(Object.isFrozen(first.worldView.items[0]))
  first.worldSnapshot.items[0].authorName = 'changed'
  assert.equal(store.worldView().items[0].authorName, store.player(id).name)
  store.act(id, { type: 'share', id: items[1].id })
  assert.equal(first.worldView.items.length, 1)
  assert.equal(store.worldView().items.length, 2)
})

test(
  'members of a mixed room receive their negotiated growth rows and a full rename',
  { timeout: 8000 },
  async (t) => {
    const game = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
    const user = game.store.login().result
    const sockets = []
    t.after(async () => {
      for (const socket of sockets) socket.close()
      await game.close()
    })
    game.server.listen(0, '127.0.0.1')
    await once(game.server, 'listening')
    const url = 'http://127.0.0.1:' + game.server.address().port
    async function connect(growthRows) {
      const socket = io(url, {
        auth: { liveTree: true, growthRows },
        extraHeaders: { Cookie: 'wlgtree=' + user.token },
        transports: ['websocket'],
        forceNew: true,
      })
      sockets.push(socket)
      listenPlayers(socket, (players) => {
        socket.cards = players
      })
      await once(socket, 'state')
      return socket
    }
    const current = await connect(growthRowsVersion)
    const legacy = await connect(999)
    const renamed = once(current, 'updates')
    assert.ok((await current.emitWithAck('act', { type: 'profile', name: 'Ice Bear' })).ok)
    let [cards, seq] = await renamed
    while (cards[0].name !== 'Ice Bear') [cards, seq] = await once(current, 'updates')
    while (legacy.cards.get(user.id).name !== 'Ice Bear') await once(legacy, 'updates')
    const fresh = once(current, 'updates')
    const old = once(legacy, 'updates')
    assert.ok((await current.emitWithAck('act', { type: 'feed' })).ok)
    const [updates, next] = await fresh
    assert.equal(next, seq + 1)
    assert.equal(updates[0][0], game.store.player(user.id).seed)
    assert.equal((await old)[0][0][0], user.id)
    assert.deepEqual(current.cards.get(user.id), legacy.cards.get(user.id))
    assert.equal(current.cards.get(user.id).name, 'Ice Bear')
    const resync = once(current, 'players')
    current.emit('syncPlayers')
    assert.equal((await resync)[1], next)
  },
)
