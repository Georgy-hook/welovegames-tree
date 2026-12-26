import test from 'node:test'
import assert from 'node:assert/strict'
import { Socket } from 'socket.io-client'
import { turnSession } from '../src/tree/turnSession.js'

const mine = '27742c7e-96db-4cf4-8ca1-6bdf8eb855b9'
const watch = 'turn:watch'
const set = 'turn:set'
const delta = 'turn:delta'
const ok = { ok: true }

// Exercise Socket.IO's real ack, send buffer and reconnect logic in memory.
function setup(t, connected = true) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const packets = []
  let asleep = false
  const socket = new Socket(
    {
      engine: { _hasPingExpired: () => asleep },
      setTimeoutFn: setTimeout,
      clearTimeoutFn: clearTimeout,
      _packet: (packet) => packets.push(packet),
    },
    '/',
  )
  const connect = (name = 'session') => socket.onconnect(name)
  if (connected) connect()
  const mount = (treeId = mine) => {
    const changes = []
    const snapshots = []
    const errors = []
    const api = turnSession(socket, treeId, {
      change: (rows, initial) => {
        changes.push(rows)
        snapshots.push(initial)
      },
      failed: (error) => errors.push(error),
    })
    t.after(api.dispose)
    return { ...api, changes, errors, snapshots }
  }
  return {
    socket,
    mount,
    connect,
    sleep: (value) => {
      asleep = value
    },
    disconnect: () => socket.onclose('ping timeout'),
    sent: () => packets.map((packet) => packet.data),
    ack: (index, result = ok) => socket.onack({ id: packets.at(index).id, data: [result] }),
    snapshot: (angles = [], index = -1) =>
      socket.onack({ id: packets.at(index).id, data: [{ ...ok, angles }] }),
    update: (angles, treeId = mine) => socket.onevent({ data: [delta, treeId, angles] }),
    wait: (ms) => t.mock.timers.tick(ms),
  }
}

test('the watch snapshot and batches only publish real changes, including items arriving before the tree', (t) => {
  const { mount, sent, update, snapshot } = setup(t)
  const view = mount()
  assert.deepEqual(sent(), [[watch, mine]])
  assert.equal(view.angle('missing'), 0)
  update([['old', 90]])
  snapshot([
    ['a', 90],
    ['b', 20],
    ['x', 0],
  ])
  update([['a', 90], ['a', 91], ['a', 90], ['a', 360], ['b', NaN], null])
  update([['b', 22]], 'world')
  update([
    ['a', 0],
    ['early', 331],
    ['b', 20],
  ])
  assert.equal(view.angle('old'), 0)
  assert.equal(view.angle('a'), 0)
  assert.equal(view.angle('early'), 331)
  assert.deepEqual(view.snapshots, [true, false])
  assert.deepEqual(view.changes, [
    [
      ['a', 90],
      ['b', 20],
    ],
    [
      ['a', 0],
      ['early', 331],
    ],
  ])
})

test('temporary guest turns stay local, including zero, and cancel reveals the latest remote angle', (t) => {
  const { mount, sent, update, snapshot } = setup(t)
  const view = mount()
  view.preview('a', -3.25)
  snapshot([['a', 64]])
  assert.equal(view.angle('a'), 356.75)
  view.preview('a', 720)
  update([
    ['a', 30],
    ['b', 80],
  ])
  view.preview('a', Infinity)
  assert.equal(view.angle('a'), 0)
  view.cancel('a')
  view.cancel('a')
  assert.deepEqual(view.changes, [[['a', 356.75]], [['a', 0]], [['b', 80]], [['a', 30]]])
  assert.deepEqual(sent(), [[watch, mine]])
})

test('a release before the watch reply wins, rounds once and ignores its echo', (t) => {
  const { mount, sent, snapshot, update, ack, wait } = setup(t)
  const view = mount()
  view.preview('a', 359.7)
  view.commit('a', 359.7)
  assert.deepEqual(sent(), [[watch, mine]])
  snapshot([['a', 15]])
  assert.deepEqual(sent().at(-1), [set, mine, 'a', 0])
  update([['a', 15]])
  ack(1)
  update([['a', 0]])
  wait(150)
  view.commit('a', 360)
  assert.equal(sent().length, 2)
  assert.deepEqual(view.changes, [[['a', 359.7]], [['a', 0]]])
  assert.deepEqual(view.errors, [])
})

test('rapid keys coalesce per ornament, a late ack and old batch cannot move a newer turn', (t) => {
  const { mount, sent, snapshot, update, ack, wait } = setup(t)
  const view = mount()
  snapshot()
  view.commit('a', 10)
  view.commit('a', 20)
  view.commit('b', 721.6)
  view.commit('a', 30)
  wait(300)
  assert.deepEqual(sent(), [
    [watch, mine],
    [set, mine, 'a', 10],
    [set, mine, 'b', 2],
  ])
  ack(2)
  ack(1)
  assert.deepEqual(sent().at(-1), [set, mine, 'a', 30])
  update([
    ['a', 10],
    ['b', 2],
  ])
  assert.equal(view.angle('a'), 30)
  view.commit('a', 40)
  ack(3)
  update([['a', 30]])
  wait(100)
  assert.equal(sent().length, 4)
  assert.equal(view.angle('a'), 40)
  wait(50)
  assert.deepEqual(sent().at(-1), [set, mine, 'a', 40])
  ack(-1)
  update([['a', 40]])
  assert.deepEqual(view.changes.flat(), [
    ['a', 10],
    ['a', 20],
    ['b', 2],
    ['a', 30],
    ['a', 40],
  ])
})

test('a rejected final turn restores the latest remote value and never interrupts a newer preview', (t) => {
  const { mount, snapshot, update, ack, wait } = setup(t)
  const view = mount()
  snapshot([['a', 90]])
  view.commit('a', 100)
  view.commit('a', 110)
  ack(-1, { ok: false, error: 'ITEM' })
  assert.deepEqual(view.errors, [])
  wait(150)
  update([['a', 0]])
  view.preview('a', 130)
  ack(-1, { ok: false, error: 'RATE' })
  assert.equal(view.angle('a'), 130)
  view.cancel('a')
  assert.equal(view.angle('a'), 0)
  assert.deepEqual(view.errors, ['RATE'])
})

test('switches flush the trailing turn before joining, and late cleanup cannot leave someone else’s room', (t) => {
  const { mount, snapshot, sent, update, ack, wait, socket } = setup(t)
  const first = mount()
  snapshot()
  first.commit('a', 13)
  first.commit('a', 49)
  first.preview('b', 20)
  const next = mount('world')
  first.dispose()
  first.commit('b', 15)
  ack(1, { ok: false, error: 'RATE' })
  snapshot([['a', 132]])
  update([['a', 23]])
  wait(500)
  assert.equal(next.angle('a'), 132)
  assert.deepEqual(first.errors, [])
  assert.deepEqual(sent(), [
    [watch, mine],
    [set, mine, 'a', 13],
    [set, mine, 'a', 49],
    [watch, 'world'],
  ])
  next.commit('c', 60)
  ack(-1)
  next.commit('c', 80)
  next.dispose()
  next.dispose()
  wait(6000)
  assert.deepEqual(sent().slice(4), [
    [set, 'world', 'c', 60],
    [set, 'world', 'c', 80],
    [watch, ''],
  ])
  for (const name of ['connect', 'disconnect', delta]) assert.equal(socket.listeners(name).length, 0)
  assert.deepEqual(Object.keys(socket.acks), [])
})

test('a late snapshot from an earlier visit cannot overwrite the same tree after a round trip', (t) => {
  const { mount, snapshot, update } = setup(t)
  const old = mount()
  const world = mount('world')
  const latest = mount()
  snapshot([['a', 92]], 2)
  snapshot([['a', 36]], 0)
  snapshot([['a', 14]], 1)
  update([['a', 111]], 'world')
  assert.deepEqual(old.changes, [])
  assert.deepEqual(world.changes, [])
  assert.equal(latest.angle('a'), 92)
})

test('disconnect rolls back in flight, reconnect resets missing angles and never replays buffered turns', (t) => {
  const { mount, snapshot, sent, sleep, socket, disconnect, connect, wait, update } = setup(t, false)
  const view = mount()
  assert.equal(sent().length, 0)
  connect()
  snapshot([
    ['a', 8],
    ['b', 12],
  ])
  sleep(true)
  view.commit('a', 80)
  view.commit('a', 90)
  socket.emit('syncWorld')
  disconnect()
  assert.equal(view.angle('a'), 8)
  view.preview('c', 30)
  view.commit('c', 30)
  assert.equal(view.angle('c'), 0)
  assert.deepEqual(view.errors, ['OFFLINE', 'OFFLINE'])
  sleep(false)
  connect('new')
  update([['a', 5]])
  snapshot([['b', 120]])
  wait(6000)
  assert.deepEqual(sent(), [[watch, mine], ['syncWorld'], [watch, mine]])
  assert.equal(view.angle('a'), 0)
  assert.equal(view.angle('b'), 120)
  assert.equal(view.snapshots.at(-1), true)
  assert.deepEqual(Object.keys(socket.acks), [])
})

test('an uncertain write is reconciled by watching again, without a second write', (t) => {
  const { mount, snapshot, wait, sent } = setup(t)
  const view = mount()
  snapshot([['a', 45]])
  view.commit('a', 135)
  wait(5100)
  assert.deepEqual(view.errors, ['SERVER'])
  assert.equal(view.angle('a'), 45)
  assert.deepEqual(sent(), [
    [watch, mine],
    [set, mine, 'a', 135],
    [watch, mine],
  ])
  snapshot([['a', 135]])
  assert.equal(view.angle('a'), 135)
})

test('flush puts the final angle before share, even with an older write outstanding', (t) => {
  const { mount, snapshot, ack, socket, sent, wait, update } = setup(t)
  const view = mount()
  snapshot([['a', 45]])
  view.commit('a', 90)
  view.commit('a', 180)
  view.flush('a')
  view.flush('a')
  socket.emit('act', { type: 'share', id: 'a' })
  assert.deepEqual(sent(), [
    [watch, mine],
    [set, mine, 'a', 90],
    [set, mine, 'a', 180],
    ['act', { type: 'share', id: 'a' }],
  ])
  ack(2)
  ack(1, { ok: false, error: 'ITEM' })
  wait(150)
  assert.equal(view.angle('a'), 180)
  assert.deepEqual(view.errors, [])
  update([['a', 0]])
  assert.equal(view.angle('a'), 0)
  assert.equal(sent().length, 4)
})

test('an accepted intermediate turn is the rollback point if a forced final update fails', (t) => {
  const { mount, snapshot, ack, update } = setup(t)
  const view = mount()
  snapshot()
  view.commit('a', 40)
  view.commit('a', 60)
  view.flush('a')
  ack(1)
  update([['a', 40]])
  assert.equal(view.angle('a'), 60)
  ack(2, { ok: false, error: 'RATE' })
  assert.equal(view.angle('a'), 40)
  assert.deepEqual(view.errors, ['RATE'])
})

test('a give during a pending watch flushes a reset to zero without waiting for the snapshot', (t) => {
  const { mount, snapshot, sent, socket, ack } = setup(t)
  const view = mount()
  view.commit('a', 0)
  view.flush('a')
  socket.emit('act', { type: 'give', id: 'a' })
  snapshot([['a', 42]], 0)
  ack(1)
  assert.deepEqual(sent(), [
    [watch, mine],
    [set, mine, 'a', 0],
    ['act', { type: 'give', id: 'a' }],
  ])
  assert.equal(view.angle('a'), 0)
  assert.deepEqual(view.changes, [])
})

test('a timed-out old write keeps the newer target while refreshing the server snapshot', (t) => {
  const { mount, snapshot, sent, wait, ack } = setup(t)
  const view = mount()
  snapshot()
  view.commit('a', 120)
  view.commit('a', 220)
  wait(5100)
  assert.deepEqual(sent().at(-1), [watch, mine])
  snapshot([['a', 120]])
  assert.deepEqual(sent().at(-1), [set, mine, 'a', 220])
  ack(-1)
  assert.deepEqual(view.changes.flat(), [
    ['a', 120],
    ['a', 220],
  ])
  assert.deepEqual(view.errors, [])
})

test('failed watches recover after rate limiting and dispose cancels pending recovery', (t) => {
  const { mount, ack, wait, sent, snapshot } = setup(t)
  const view = mount()
  view.commit('a', 45)
  ack(0, { ok: false, error: 'RATE' })
  assert.equal(view.angle('a'), 0)
  assert.deepEqual(view.errors, ['RATE'])
  wait(4200)
  snapshot([['b', 30]])
  assert.equal(view.angle('b'), 30)
  const second = mount('world')
  ack(-1, { ok: false, error: 'SERVER' })
  second.dispose()
  wait(9000)
  assert.deepEqual(sent(), [
    [watch, mine],
    [watch, mine],
    [watch, 'world'],
    [watch, ''],
  ])
})

test('The held side survives placement without replaying the same turn after the receipt', (t) => {
  const { mount, snapshot, update, sent } = setup(t)
  const view = mount()
  snapshot([['other', 23]])
  view.placed('item', 270)
  assert.equal(view.angle('item'), 270)
  assert.equal(view.angle('other'), 23)
  update([['item', 270]])
  assert.deepEqual(view.changes, [[['other', 23]], [['item', 270]]])
  assert.deepEqual(view.snapshots, [true, true])
  assert.deepEqual(sent(), [[watch, mine]])
  update([['item', 115]])
  view.placed('item', 270)
  assert.equal(view.angle('item'), 115)
})
