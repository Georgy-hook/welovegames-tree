import { snake } from '../server/snake.mjs'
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

test('Snake follows queued turns, eats a snack and pays on collision', (t) => {
  const { join, tick, payments } = setup(t)
  const s = join('a', 'snake')
  tick(2000)
  for (let i = 0; i < 3; i++) tick(295)
  s.move(0)
  s.move(2) // cannot reverse a queued turn
  tick(295)
  tick(295)
  assert.equal(s.state.count, 1)
  assert.equal(s.state.lastFood, 57)
  assert.equal(s.state.body.length, 6)
  assert.ok(!s.state.body.includes(s.state.food))
  s.move(1)
  s.move(2)
  s.move(1) // queue is full
  tick(255)
  assert.equal(s.state.dir, 0)
  tick(40)
  assert.equal(s.state.dir, 1)
  tick(295)
  assert.equal(s.state.dir, 2)
  s.move(3)
  tick(295)
  assert.equal(s.state.result, 'crash')
  assert.deepEqual(payments, [['a', 3]])
})

test('Snake accelerates at 3 and 7 snacks, with five coins for every third', (t) => {
  const { tick } = setup(t)
  const g = {}
  let result
  snake(g, {
    send: () => {},
    finish: (_, outcome, coins) => {
      result = { outcome, coins }
    },
  })
  for (let i = 0; i < 10; i++) {
    const s = g.state
    assert.equal(s.interval, i < 3 ? 295 : i < 7 ? 255 : 215)
    assert.equal(s.value, i % 3 === 2 ? 5 : 3)
    // Set up a clear lane for this step. The server alone can change food.
    const head = s.body[0]
    s.food = Math.floor(head / 12) * 12 + ((head + 1) % 12)
    if (i === 7) {
      g.move(2)
      s.food = head + 12
    } else if (i > 7) s.food = head + 12
    tick(i ? s.interval : 2000)
    assert.equal(s.count, i + 1)
    assert.equal(s.body.length, 6 + i)
  }
  assert.deepEqual(result, { outcome: 'win', coins: 36 })
})

test('Emote rush rejects stale moves and shares the same session lock', (t) => {
  const { join, tick, payments } = setup(t)
  const s = join('a', 'match')
  assert.equal(join('a', 'snow').state.result, 'busy')
  const pick = s.state.choices.find((group) => s.state.board[group[0]] === s.state.bonus)
  s.move(pick[0], 1)
  assert.equal(s.state.turn, 0)
  s.move(pick[0], 0)
  assert.equal(s.state.turn, 1)
  assert.equal(s.state.score, pick.length * 2)
  if (!s.state.result) {
    tick(300)
    s.move(s.state.choices[0][0], 0)
    assert.equal(s.state.turn, 1)
    tick(60_000)
    assert.equal(s.state.result, 'timeout')
    assert.deepEqual(payments, [['a', Math.floor(s.state.score / 3)]])
  }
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
