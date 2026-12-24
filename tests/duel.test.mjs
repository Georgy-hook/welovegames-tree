import { test } from 'node:test'
import assert from 'node:assert/strict'
import { duel, sampleTransport } from '../server/duel.mjs'
import { throwWindow } from '../shared/duel.mjs'

test('Throw window accounts for both trips, the paint margin and a late first render', () => {
  const received = 10_000
  for (const duration of [1650, 1470, 1290]) {
    const g = { id: 'a', target: 4, turn: 9, latency: 100, duration, end: received + duration - 100 }
    const clock = throwWindow(null, g, received + 60)
    assert.equal(clock.duration, duration - 200 - 16)
    assert.equal(clock.end - clock.start, clock.duration - 60)
    assert.equal(clock.end + g.latency + 16, g.end)
    const stale = throwWindow(null, g, g.end - 80)
    assert.ok(stale.start >= stale.end)
  }
})

test('Neither a late snapshot nor a duplicate can rewind a throw clock', () => {
  const g = { id: 'a', target: 4, turn: 9, latency: 100, duration: 1290, end: 1190 }
  const first = throwWindow(null, g, 0)
  const late = { ...g, end: 1390, rivalMissed: true }
  assert.equal(throwWindow(first, late, 850), first)
  assert.equal(throwWindow(first, late, 1100), first)
  const sooner = throwWindow(first, { ...g, end: 1150 }, 610)
  assert.equal(sooner.start, first.start)
  assert.equal(sooner.end, first.end - 40)
  assert.equal(throwWindow(sooner, g, 780), sooner)
  assert.equal(throwWindow(sooner, { ...g, missed: true }, 820), null)
  assert.equal(throwWindow(sooner, { ...g, target: -1 }, 830), null)
  const next = throwWindow(first, { ...g, turn: 10, end: 3200 }, 2010)
  assert.equal(next.start, 2010)
  assert.equal(next.end, 3084)
})

function setup(t, solo = false, medal = false, rttA, rttB) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 10_000 })
  const a = { pid: 'a', medal, rtt: rttA }
  const b = solo ? null : { pid: 'b', rtt: rttB }
  const results = []
  const sent = []
  duel(a, b, {
    player: (name) => ({ name }),
    send: (g) => sent.push(g.pid),
    finish: (g, result, coins) => results.push([g.pid, result, coins]),
  })
  const tick = (ms) => t.mock.timers.tick(ms)
  assert.equal(a.state.target, -1)
  a.move(0, 0)
  tick(1900)
  return { a, b, tick, results, sent }
}

test('Snow hints are private, accurate every third hit and never alter the payout', (t) => {
  const { a, b, tick, results, sent } = setup(t)
  let last = -1
  let row = null
  for (let turn = 1; turn <= 12; turn++) {
    const { target, duration } = a.state
    assert.equal(a.state.turn, turn)
    assert.equal(a.state.hintRow, null)
    assert.equal(target, b.state.target)
    assert.notEqual(target, last)
    assert.equal(duration, [1650, 1470, 1290][Math.floor((turn - 1) / 4)])
    if (row !== null) assert.equal(Math.floor(target / 3), row)
    tick(200 - turn)
    a.move(target, turn)
    b.move(target, turn)
    assert.equal(a.state.mine, turn)
    assert.equal(a.state.theirs, 0)
    assert.equal(a.state.target, -1)
    assert.equal(a.state.fastest, 200 - turn)
    assert.equal(a.state.streak, turn)
    assert.equal(a.state.bestStreak, turn)
    assert.equal(b.state.hintRow, null)
    row = a.state.hintRow
    if (turn % 3 === 0 && turn < 12) assert.ok(Number.isInteger(row) && row >= 0 && row < 3)
    else assert.equal(row, null)
    last = target
    tick(a.state.duration)
  }
  const count = sent.length
  a.quit()
  b.quit()
  tick(10_000)
  assert.equal(count, sent.length)
  assert.deepEqual(results, [
    ['a', 'win', 32],
    ['b', 'loss', 0],
  ])
})

test('Malformed and stale moves do nothing, valid early and wrong throws spend the shot', (t) => {
  const { a, b, tick, sent } = setup(t)
  const { target } = a.state
  const count = sent.length
  for (const cell of [-1, 9, null, NaN, 1.5, '2']) a.move(cell, 1)
  for (const turn of [undefined, '1', 0, 2]) a.move(target, turn)
  assert.equal(count, sent.length)
  tick(89)
  a.move(target, 1)
  assert.ok(a.state.tooSoon && a.state.missed)
  assert.ok(b.state.rivalMissed)
  tick(1)
  a.move(target, 1)
  b.move((target + 1) % 9, 1)
  assert.equal(a.state.mine, 0)
  assert.equal(a.state.target, -1)
  assert.equal(a.state.hit, null)
  tick(a.state.duration)
  assert.equal(a.state.turn, 2)
  assert.equal(a.state.tooSoon, false)
  assert.equal(a.state.missedCell, -1)
  tick(90)
  a.move(a.state.target, 2)
  assert.equal(a.state.mine, 1)
  tick(a.state.duration)
  tick(a.state.duration)
  assert.equal(a.state.streak, 0)
  assert.equal(a.state.bestStreak, 1)
})

test('Bot takeover preserves spent shots and ignores stale callbacks from either seat', (t) => {
  const { a, b, tick, sent, results } = setup(t)
  tick(150)
  b.move((a.state.target + 1) % 9, 1)
  b.quit()
  assert.equal(a.state.replaced, true)
  assert.equal(a.state.rival, null)
  assert.ok(a.state.rivalMissed)
  tick(1100)
  a.move(a.state.target, 1)
  assert.equal(a.state.mine, 1)
  tick(a.state.duration)
  tick(200)
  const count = sent.length
  b.move(a.state.target, 2)
  b.quit()
  assert.equal(sent.length, count)
  a.quit()
  tick(5000)
  assert.equal(sent.length, count)
  assert.deepEqual(results, [])
})

test('A delayed event loop honors the bot throw time and hard expiry', (t) => {
  const { a, tick } = setup(t, true)
  t.mock.timers.setTime(Date.now() + 1100)
  a.move(a.state.target, 1)
  assert.equal(a.state.theirs, 1)
  tick(a.state.duration)
  assert.equal(a.state.turn, 2)
  t.mock.timers.setTime(a.deadline)
  a.move(a.state.target, 2)
  assert.equal(a.state.target, -1)
  assert.equal(a.state.mine, 0)
  assert.equal(a.state.theirs, 1)
})

for (const medal of [false, true]) {
  test(`Bot allows a 450 ms shot even when trailing in the final stage (medal = ${medal})`, (t) => {
    const { a, tick, results } = setup(t, true, medal)
    for (let turn = 1; turn <= 12; turn++) {
      tick(450)
      assert.equal(a.state.turn, turn)
      assert.ok(a.state.target >= 0)
      a.move(a.state.target, turn)
      tick(a.state.duration)
    }
    assert.deepEqual(results, [['a', 'win', 32]])
  })
}

test('The bot leaves a real opening and does not retry its miss', (t) => {
  const { a, tick, results } = setup(t, true)
  let openings = 0
  for (let turn = 1; turn <= 12; turn++) {
    tick(1200)
    if (a.state.rivalMissed) {
      openings++
      a.move(a.state.target, turn)
    }
    assert.equal(a.state.turn, turn)
    assert.equal(a.state.target, -1)
    tick(a.state.duration)
  }
  assert.equal(openings, 1)
  assert.deepEqual(results, [['a', 'loss', 2]])
})

test('Snow probes measure the shortest complete round trip and never trust the reply body', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 10_000 })
  const acks = []
  const socket = {
    timeout(ms) {
      assert(ms * 3 < 1900)
      return this
    },
    emit(type, ack) {
      assert.equal(type, 'game:echo')
      acks.push(ack)
    },
  }
  const g = { socket }
  sampleTransport(g, () => true)
  for (const ms of [280, 198, 312]) {
    assert.equal(g.rtt, undefined)
    t.mock.timers.tick(ms)
    acks.shift()(null, { rtt: 1 })
  }
  assert.equal(acks.length, 0)
  assert.equal(g.rtt, 198)
  for (const err of [true, false]) {
    const stale = { socket }
    sampleTransport(stale, () => err)
    acks.shift()(err ? Error('lost') : null, 300)
    assert.equal(acks.length, 0)
    assert.equal(stale.rtt, undefined)
  }
})

test('Bounded lag allowance judges a close race without revealing the first hit', (t) => {
  const { a, b, tick, sent } = setup(t, false, false, 40, 200)
  const target = a.state.target
  const n = sent.length
  tick(600)
  a.move(target, 1)
  a.move((target + 1) % 9, 1)
  assert.equal(sent.length, n)
  assert.equal(b.state.rivalMissed, false)
  tick(159)
  b.move(target, 1)
  assert.equal(a.state.theirs, 1)
  assert.equal(b.state.fastest, 759)
  assert.equal(sent.length, n + 2)
  tick(2)
  assert.equal(sent.length, n + 2)
  tick(a.state.duration - 2)
  assert.equal(b.state.turn, 2)
  tick(600)
  a.move(a.state.target, 2)
  tick(160)
  assert.equal(a.state.mine, 1)
  assert.equal(a.state.fastest, 600)
})

test('Compensation locks before the first target, is capped and never adds to the deadline', (t) => {
  const { a, b, tick } = setup(t, false, false, 420, 0)
  a.rtt = 0
  b.rtt = 200
  tick(350)
  b.move(a.state.target, 1)
  tick(159)
  assert.equal(b.state.mine, 0)
  t.mock.timers.setTime(Date.now() + 1)
  a.move(b.state.target, 1)
  assert.equal(b.state.mine, 1)
  assert.equal(b.state.fastest, 350)
  tick(a.state.duration)
  tick(a.state.duration - 20)
  b.move(a.state.target, 2)
  tick(20)
  assert.equal(b.state.mine, 2)
  assert.equal(b.state.target, -1)
})

test('A miss or disconnect settles a pending hit once, and a bot takes only later targets', (t) => {
  const { a, b, tick } = setup(t, false, false, 40, 200)
  tick(280)
  a.move(a.state.target, 1)
  b.move((a.state.target + 1) % 9, 1)
  assert.equal(a.state.mine, 1)
  tick(a.state.duration)
  tick(280)
  a.move(a.state.target, 2)
  b.quit()
  assert.equal(a.state.mine, 2)
  assert(a.state.replaced)
  tick(161)
  assert.equal(a.state.mine, 2)
  assert.equal(a.state.target, -1)
})

test('Against the bot a 200 ms RTT allows the same 410 ms reactions as a 40 ms RTT', (t) => {
  const { a, tick, results } = setup(t, true, true, 200)
  for (let turn = 1; turn <= 12; turn++) {
    tick(610)
    assert.equal(a.state.turn, turn)
    assert(a.state.target >= 0)
    a.move(a.state.target, turn)
    tick(a.state.duration)
  }
  assert.deepEqual(results, [['a', 'win', 32]])
})
