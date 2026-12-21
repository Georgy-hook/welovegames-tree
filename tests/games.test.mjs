import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { Server } from 'socket.io'
import { io as client } from 'socket.io-client'
import { attachGames } from '../server/games.mjs'

function setup(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 })
  const io = new EventEmitter()
  const payments = []
  attachGames(io, { player: (name) => ({ name }), reward: (...args) => payments.push(args) })
  function join(playerId, kind) {
    const s = new EventEmitter()
    s.data = { playerId }
    s.on('game', (state) => {
      s.state = structuredClone(state)
    })
    io.emit('connection', s)
    s.move = (i, turn = s.state.turn) => s.emit('game:move', s.state.id, i, turn)
    s.emit('game:start', kind)
    return s
  }
  return { payments, join, tick: (ms) => t.mock.timers.tick(ms) }
}

test('Memory discloses only flipped cards, pays once and caps repeated wins', (t) => {
  const { join, tick, payments } = setup(t)
  const s = join('a', 'memory')
  assert.deepEqual(s.state.cards, Array(16).fill(0))
  assert.equal(join('a', 'snake').state.result, 'busy')
  s.emit('game:move', 'wrong-id', 1)
  s.move(900)
  s.move(-1)
  assert.deepEqual(s.state.cards, Array(16).fill(0))
  function solve() {
    const deck = []
    function pick(i) {
      tick(120)
      s.move(i)
      deck[i] = s.state.cards[i]
    }
    for (let i = 0; i < 16; i += 2) {
      pick(i)
      pick(i + 1)
      if (s.state.blocked) {
        s.move((i + 2) % 16)
        tick(660)
        assert.equal(s.state.cards[i], 0)
      }
    }
    for (let i = 0; i < 16; i++) {
      if (!s.state.cards[i]) {
        pick(i)
        pick(deck.indexOf(deck[i], i + 1))
      }
    }
    assert.equal(s.state.result, 'win')
    s.move(0)
  }
  solve()
  for (let i = 0; i < 5; i++) {
    s.emit('game:start', 'memory')
    solve()
  }
  assert.equal(s.state.capped, true)
  assert.equal(payments.length, 5)
  assert.equal(payments[0][1], 30)
  tick(301_000)
  s.emit('game:start', 'memory')
  solve()
  assert.equal(payments.length, 6)
})

test('Snake rejects reversal, wraps at edges and times out', (t) => {
  const { join, tick, payments } = setup(t)
  const s = join('a', 'snake')
  s.move(3)
  tick(2000)
  assert.equal(s.state.body[0], 78)
  for (let i = 0; i < 6; i++) tick(295)
  assert.equal(s.state.body[0], 72)
  tick(92000)
  assert.equal(s.state.result, 'timeout')
  assert.deepEqual(payments, [])
})

test('Snake awards collected ornaments on collision', (t) => {
  const { join, tick, payments } = setup(t)
  const s = join('a', 'snake')
  tick(2000)
  for (let i = 0; i < 3; i++) tick(295)
  s.move(0)
  tick(295)
  tick(295)
  assert.equal(s.state.count, 1)
  // Grow to length five by navigating to a second ornament.
  const x = s.state.food % 12
  const y = Math.floor(s.state.food / 12)
  if (x !== 9) {
    s.move(1)
    for (let i = 0; i < (x + 3) % 12; i++) tick(295)
  }
  if (y !== 4) {
    s.move(0)
    for (let i = 0; i < (16 - y) % 12; i++) tick(295)
  }
  assert.equal(s.state.count, 2)
  const dir = s.state.dir
  for (let i = 0; i < 4; i++) tick(295)
  for (let i = 1; i <= 3; i++) {
    s.move((dir + i) % 4)
    tick(295)
  }
  assert.equal(s.state.result, 'crash')
  assert.deepEqual(payments, [['a', 3 * s.state.count]])
})

test('Snowball duel accepts one attempt per player per target and pays the winner', (t) => {
  const { join, tick, payments } = setup(t)
  const a = join('a', 'snow')
  const b = join('b', 'snow')
  assert.equal(a.state.rival, 'b')
  tick(1900)
  for (let i = 1; i <= 12; i++) {
    const cell = a.state.target
    assert.equal(b.state.target, cell)
    assert.equal(a.state.turn, i)
    tick(150)
    a.move((cell + 1) % 9)
    a.move(cell)
    b.move(cell, i - 1)
    assert.equal(a.state.mine, 0)
    assert.equal(b.state.mine, i - 1)
    b.move(cell)
    assert.equal(b.state.mine, i)
    tick(1100)
  }
  assert.equal(a.state.result, 'loss')
  assert.equal(b.state.result, 'win')
  assert.deepEqual(payments, [['b', 32]])
})

test('Fallback bot joins after timeout and after opponent disconnects', (t) => {
  const { join, tick } = setup(t)
  const s = join('a', 'snow')
  assert.ok(s.state.searching)
  tick(8000)
  assert.equal(s.state.rival, null)
  s.emit('game:leave')
  s.emit('game:start', 'snow')
  const r = join('b', 'snow')
  tick(1900)
  r.emit('disconnect')
  assert.equal(s.state.rival, null)
  tick(1050)
  assert.equal(s.state.theirs, 1)
  s.emit('game:leave')
  tick(2000)
  assert.equal(s.state.turn, 1)
})

test('Socket.IO pairs two real clients and shares the same target', { timeout: 7000 }, async (t) => {
  const io = new Server(0)
  t.after(() => io.close())
  io.use((s, next) => {
    s.data.playerId = s.id
    next()
  })
  attachGames(io, { player: (name) => ({ name }), reward: () => {} })
  const url = 'http://127.0.0.1:' + io.httpServer.address().port
  const clients = [client(url), client(url)]
  t.after(() => clients.forEach((s) => s.close()))
  await Promise.all(clients.map((s) => once(s, 'connect')))
  const states = await Promise.all(
    clients.map(
      (s) =>
        new Promise((resolve) => {
          s.on('game', (state) => {
            if (state.target >= 0) resolve(state)
          })
          s.emit('game:start', 'snow')
        }),
    ),
  )
  assert.equal(states[0].rival, clients[1].id)
  assert.equal(states[1].target, states[0].target)
})
