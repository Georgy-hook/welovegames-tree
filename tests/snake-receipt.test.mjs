import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { attachGames } from '../server/games.mjs'
import { commitDelay } from '../shared/snake.mjs'

// A medal run on seed 7. Only the sixteen player inputs go to the server.
const wonAt = 20485
const turns = [
  [3194, 0, 1, 5],
  [4754, 1, 2, 11],
  [5794, 0, 3, 15],
  [6054, 3, 4, 16],
  [6314, 0, 5, 17],
  [7094, 1, 6, 20],
  [9974, 2, 7, 29],
  [12249, 1, 8, 36],
  [12879, 2, 9, 38],
  [13419, 3, 10, 40],
  [15669, 2, 11, 50],
  [16569, 1, 12, 54],
  [17624, 2, 13, 59],
  [18574, 1, 14, 64],
  [19144, 0, 15, 67],
  [20284, 3, 16, 73],
]

function setup(t, seed = 7) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 })
  const io = new EventEmitter()
  const paid = []
  attachGames(io, {
    arcadeRandom(max) {
      assert.equal(max, 0x100000000)
      return seed
    },
    settle(pid, coins, mark) {
      paid.push({ pid, coins, mark })
      return mark
    },
  })
  function connect() {
    const socket = new EventEmitter()
    socket.data = { playerId: 'player' }
    socket.packets = []
    socket.on('game', (state) => {
      socket.last = structuredClone(state)
      socket.packets.push(socket.last)
    })
    io.emit('connection', socket)
    return socket
  }
  const socket = connect()
  function start(request = 1, medal = true) {
    socket.emit('game:start', 'snake', request, medal, 'local-snake-v1')
    return socket.last.id
  }
  return { connect, socket, paid, start, tick: (ms) => t.mock.timers.tick(ms) }
}

test('one board and one result settle a whole local medal round with a server-timed record', (t) => {
  const { socket, paid, start, tick } = setup(t)
  const id = start()
  assert.equal(socket.last.snakeSeed, 7)
  assert.equal(socket.last.remaining, 65000 + 2000 + commitDelay)
  socket.emit('game:move', id, 0, { tick: 1, seq: 1 })
  tick(wonAt + 95)
  assert.equal(socket.packets.length, 1)
  socket.emit('game:snake', id, turns, wonAt, { coins: 9999 })
  const result = socket.last
  assert.equal(socket.packets.length, 2)
  assert.equal(result.result, 'win')
  assert.equal(result.tick, 74)
  assert.equal(result.count, 10)
  assert.equal(result.powers, 3)
  assert.equal(result.coins, 36)
  assert.equal(result.badge, true)
  assert.equal(result.snakeSeed, undefined)
  assert.deepEqual(result.personal, {
    kind: 'snake',
    medal: true,
    value: wonAt + 95 - 2000 - commitDelay,
  })
  socket.emit('game:snake', id, turns, wonAt)
  socket.emit('game:snake', id, null, -1)
  start()
  assert.equal(socket.packets.length, 2)
  socket.emit('game:sync', 1)
  assert.deepEqual(socket.last, result)
  tick(100000)
  assert.equal(socket.packets.length, 3)
  assert.deepEqual(paid, [{ pid: 'player', coins: 36, mark: result.personal }])
})

test('wrong tab, stale round and sync never replace or consume a pending seed', (t) => {
  const { socket, paid, start, tick, connect } = setup(t, 0)
  const old = start()
  socket.emit('game:leave', 1)
  const id = start(2, false)
  tick(1500)
  const other = connect()
  other.emit('game:snake', id, [], 0)
  socket.emit('game:snake', old, [], 0)
  socket.emit('game:sync', 2)
  assert.equal(socket.last.id, id)
  assert.equal(socket.last.snakeSeed, 0)
  assert.equal(socket.last.remaining, 90000 + 2000 + commitDelay - 1500)
  assert.equal(start(2, false), id)
  assert.equal(socket.last.snakeSeed, 0)
  const elapsed = 90000 + 2000 + commitDelay
  tick(elapsed - 1500 + 300)
  socket.emit('game:snake', id, [[3200, 0, 1, 5]], elapsed)
  assert.equal(socket.last.result, 'timeout')
  assert.equal(socket.last.count, 1)
  assert.deepEqual(paid, [{ pid: 'player', coins: 3, mark: null }])
})

test('local wins share the server wallet cap and still record a zero-coin medal', (t) => {
  const { socket, paid, start, tick } = setup(t)
  for (let i = 0; i < 6; i++) {
    const id = start(i + 1)
    tick(wonAt)
    socket.emit('game:snake', id, turns, wonAt)
    assert.equal(socket.last.result, 'win')
    assert.equal(socket.last.badge, true)
    assert.equal(socket.last.capped, i >= 4)
  }
  assert.deepEqual(
    paid.map((entry) => entry.coins),
    [36, 36, 36, 36, 6, 0],
  )
})

test('invalid input, impossible timing or a replay with moves after settlement fails once', (t) => {
  const { socket, paid, start, tick } = setup(t)
  let request = 0
  const first = [1000, 0, 1, 1]
  for (const [log, elapsed, age = wonAt] of [
    [null, wonAt],
    [Array(1025).fill(first), wonAt],
    [[null], wonAt],
    [[Array(4)], wonAt],
    [[[1000, 0, 1]], wonAt],
    [[[1000, 0, 1, 1, 36]], wonAt],
    [[[1.5, 1, 1, 1]], wonAt],
    [[[-1, 1, 1, 1]], wonAt],
    [[[wonAt + 1, 1, 1, 1]], wonAt],
    [[[1000, '0', 1, 1]], wonAt],
    [[[1000, 4, 1, 1]], wonAt],
    [[[1000, 0, 0, 1]], wonAt],
    [[[1000, 0, 1, 0]], wonAt],
    [[[1000, 0, 1, 4]], wonAt],
    [[first, [999, 1, 2, 2]], wonAt],
    [[first, [1000, 1, 1, 2]], wonAt],
    [[...turns, [wonAt, 0, 17, 75]], wonAt],
    [turns, NaN],
    [turns, wonAt + 0.1],
    [turns, wonAt - 1],
    [turns, wonAt + 1],
    [turns, wonAt, wonAt - 26],
    [turns, wonAt, wonAt + 15001],
    [[], wonAt],
  ]) {
    const id = start(++request)
    tick(age)
    socket.emit('game:snake', id, log, elapsed)
    assert.equal(socket.last.result, 'failed')
    assert.equal(socket.last.coins, 0)
    assert.equal(socket.last.tick, 0)
    assert.deepEqual(socket.last.body, [77, 76, 75, 74, 73])
    socket.emit('game:snake', id, turns, wonAt)
    socket.emit('game:sync', request)
    assert.equal(socket.last.result, 'failed')
  }
  assert.deepEqual(paid, [])
})

test('a late timer cannot extend grace, missing receipt frees the player for a new game', (t) => {
  const { socket, paid, start, tick } = setup(t)
  const id = start()
  const duration = socket.last.remaining
  t.mock.timers.setTime(Date.now() + duration + 15000)
  socket.emit('game:snake', id, [], duration)
  assert.equal(socket.last.result, 'failed')
  start(2)
  tick(duration + 15000)
  assert.equal(socket.last.result, 'failed')
  const next = start(3)
  tick(wonAt - 25)
  socket.emit('game:snake', next, turns, wonAt)
  assert.equal(socket.last.result, 'win')
  assert.equal(paid.length, 1)
})

test('the legacy protocol still ticks live and ignores local receipts', (t) => {
  const { socket, paid, tick } = setup(t)
  socket.emit('game:start', 'snake', 1, false)
  assert.equal(socket.last.snakeSeed, undefined)
  socket.emit('game:snake', socket.last.id, turns, wonAt)
  tick(2000 + commitDelay)
  assert.equal(socket.last.tick, 1)
  socket.emit('game:leave', 1)
  socket.emit('game:start', 'snake', undefined, false, 'local-snake-v1')
  assert.equal(socket.last.snakeSeed, undefined)
  socket.emit('disconnect')
  assert.deepEqual(paid, [])
})
