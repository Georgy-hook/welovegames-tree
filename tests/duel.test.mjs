import { test } from 'node:test'
import assert from 'node:assert/strict'
import { duel, sampleTransport } from '../server/duel.mjs'
import {
  canThrow,
  duelPhase,
  hintCells,
  personalBest,
  practiceThrow,
  targetTheme,
  throwWindow,
  warningTime,
} from '../shared/duel.mjs'

test('A duel rotates all four targets fairly without relying on player or cell IDs', () => {
  const quartet = ['bets', 'casino', 'gust', 'syberia']
  const list = Array.from({ length: 12 }, (_, i) => targetTheme(i + 1))
  const transitions = new Set()
  assert.deepEqual(list.slice(0, 4), quartet)
  for (let i = 0; i < list.length; i++) {
    if (i % 4 === 0) assert.deepEqual(list.slice(i, i + 4).sort(), quartet)
    const next = targetTheme(i + 2)
    assert.notEqual(list[i], next)
    transitions.add(list[i] + '→' + next)
    assert.equal(targetTheme(i + 13), list[i])
  }
  assert.equal(transitions.size, 12)
  for (const turn of [undefined, null, 0, -1, 1.5, '2']) assert.equal(targetTheme(turn), null)
})

test('The warning follows the last playable quarter, including a late first frame and a tighter clock', () => {
  const view = { id: 'a', target: 4, turn: 8, duration: 1470, end: 11370, latency: 100 }
  const onTime = throwWindow(null, view, 10000)
  const late = throwWindow(null, view, 11100)
  assert.equal(warningTime(onTime), onTime.start + onTime.duration * 0.75)
  assert.equal(warningTime(late), warningTime(onTime))
  assert.ok(warningTime(late) <= late.start)
  const tighter = throwWindow(onTime, { ...view, end: view.end - 80 }, 10810)
  assert.equal(warningTime(tighter), warningTime(onTime) - 80)
  assert.equal(warningTime(throwWindow(tighter, view, 11000)), warningTime(tighter))
})

test('Warm-up ignores reading time, held inputs, old targets and the end of matchmaking', () => {
  const first = { target: 1, start: 0 }
  const hit = practiceThrow(first, 1, 2000, 2040, 8000, 0)
  assert.deepEqual(hit, { target: -1, next: 2, throws: 1, cell: 1, hit: true, reaction: null })
  assert.equal(practiceThrow(hit, 2, 2200, 2200, 8000, 1), hit)
  const next = { ...hit, target: hit.next, start: 2590 }
  assert.equal(practiceThrow(next, 2, 2589, 2600, 8000, 1), next)
  assert.equal(practiceThrow(next, 2, 7999, 8000, 8000, 0), next)
  for (const cell of [-1, 3, 0.5, undefined, '1'])
    assert.equal(practiceThrow(next, cell, 2911, 2960, 8000, 0), next)
  const valid = practiceThrow(next, 2, 2911.2, 2960, 8000, 1)
  assert.equal(valid.reaction, 321)
  assert.equal(valid.next, 1)
  assert.equal(valid.throws, 2)
  const miss = practiceThrow(next, 0, 2911, 2960, 8000, 0)
  assert.equal(miss.hit, false)
  assert.equal(miss.reaction, null)
  assert.equal(miss.cell, 0)
  assert.equal(miss.throws, 2)
  assert.equal(practiceThrow(next, 2, 1700000000000, 2960, 8000, 0).reaction, 370)
})

test('Warm-up covers four themes even when two of the three positions keep alternating', () => {
  for (const target of [0, 1, 2]) {
    let drill = { target, start: 0 }
    for (let turn = 1; turn <= 13; turn++) {
      const current = targetTheme((drill.throws ?? 0) + 1)
      assert.equal(current, targetTheme(turn))
      const now = turn * 500
      const cell = turn % 2 ? drill.target : (drill.target + 1) % 3
      const result = practiceThrow(drill, cell, now, now, 8000, (turn + 1) % 2)
      assert.equal(result.hit, turn % 2 === 1)
      assert.equal(result.throws, turn)
      assert.equal(targetTheme(result.throws), current)
      assert.equal(practiceThrow(result, cell, now, now, 8000, 1), result)
      drill = { ...result, target: result.next, start: now + 350 }
    }
  }
})

test('Warm-up always switches to one of the two other targets without repeating', () => {
  for (const target of [0, 1, 2]) {
    const drill = { target, start: 100 }
    const next = [0, 1].map((choice) => practiceThrow(drill, target, 300, 320, 8000, choice).next)
    assert.deepEqual([target, ...next].sort(), [0, 1, 2])
  }
})

test('A private streak hint excludes the last hit, stale rows and active targets', () => {
  const hint = { hit: true, target: -1, hitCell: 4, hintRow: 1 }
  assert.deepEqual(hintCells(hint), [3, 5])
  assert.deepEqual(hintCells({ ...hint, hintRow: 0 }), [0, 1, 2])
  assert.deepEqual(hintCells({ ...hint, hintRow: 2 }), [6, 7, 8])
  assert.deepEqual(hintCells({ ...hint, target: 3 }), [])
  assert.deepEqual(hintCells({ ...hint, hit: false }), [])
  for (const hintRow of [undefined, null, -1, 1.5, 3]) {
    assert.deepEqual(hintCells({ ...hint, hintRow }), [])
  }
})

test('Only an improved server-confirmed time from this turn earns the speed marker', () => {
  const g = { id: 'a', turn: 8, hit: true, fastest: 320, hitCell: 2 }
  const shot = { id: 'a', turn: 8, cell: 2, previousBest: null }
  assert.equal(personalBest(g, shot), 320)
  assert.equal(personalBest(g, { ...shot, previousBest: 332 }), 320)
  assert.equal(personalBest(g, { ...shot, previousBest: 320 }), null)
  assert.equal(personalBest(g, { ...shot, cell: 1 }), null)
  assert.equal(personalBest(g, { ...shot, id: 'b' }), null)
  assert.equal(personalBest(g, { ...shot, turn: 7 }), null)
  assert.equal(personalBest({ ...g, hit: false }, shot), null)
  assert.equal(personalBest({ ...g, hit: null }, shot), null)
  assert.equal(personalBest(g, null), null)
})

test('A queued press can spend the paint margin only on its own visible target', () => {
  for (const latency of [0, 20, 100]) {
    const g = { id: 'a', target: 4, turn: 9, latency, duration: 1290, end: 11290 - latency }
    const clock = throwWindow(null, g, 10030)
    const { start, end } = clock
    assert.equal(canThrow(null, start, start), false)
    assert.equal(canThrow(clock, start - 1, start + 5), false)
    assert.equal(canThrow(clock, start, start), true)
    assert.equal(canThrow(clock, end - 1, end + 15), true)
    assert.equal(canThrow(clock, end, end + 1), false)
    assert.equal(canThrow(clock, end - 1, end + 16), false)
    assert.equal(canThrow(clock, 1700000000000, end + 1), false)
    assert.equal(canThrow(clock, 0, end - 1), true)
  }
})

test('Immediate feedback never awards points or carries a throw to the next target', () => {
  const g = { id: 'a', turn: 1, target: 4, hit: null, missedCell: -1 }
  const shot = { id: 'a', turn: 1, cell: 4 }
  assert.equal(duelPhase({ ...g, turn: 0, target: -1 }, null, false), 'ready')
  assert.equal(duelPhase(g, null, true), 'aim')
  assert.equal(duelPhase(g, null, false), 'timeout')
  assert.equal(duelPhase(g, shot, true), 'pending')
  assert.equal(duelPhase({ ...g, rivalMissed: true }, shot, false), 'pending')
  assert.equal(duelPhase({ ...g, missed: true, tooSoon: true }, shot, false), 'early')
  const closed = { ...g, target: -1 }
  assert.equal(duelPhase(closed, shot, false), 'late')
  assert.equal(duelPhase({ ...closed, hit: true }, shot, false), 'hit')
  assert.equal(duelPhase({ ...closed, hit: false }, shot, false), 'late')
  assert.equal(duelPhase({ ...closed, hit: false }, null, false), 'rival')
  assert.equal(duelPhase({ ...closed, missedCell: 0 }, { ...shot, cell: 0 }, false), 'miss')
  assert.equal(duelPhase({ ...g, turn: 2 }, shot, true), 'aim')
  assert.equal(duelPhase({ ...g, id: 'b' }, shot, true), 'aim')
})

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

test('Either seat can throw on the last visible frame with a 200 ms round trip', (t) => {
  const { a, b, tick } = setup(t, false, false, 200, 200)
  for (const seat of [a, b]) {
    const latency = 100
    const view = { ...seat.state, id: seat.pid, latency, end: seat.deadline }
    tick(latency)
    const clock = throwWindow(null, view, Date.now())
    const press = clock.end - 1
    tick(press - Date.now())
    tick(16)
    assert.ok(canThrow(clock, press, Date.now()))
    tick(latency)
    assert.equal(Date.now(), seat.deadline - 1)
    seat.move(view.target, view.turn)
    assert.equal(seat.state.hit, true)
    tick(seat.state.duration)
  }
  assert.equal(a.state.mine, 1)
  assert.equal(b.state.mine, 1)
})

test('Snow hints are private, accurate every third hit and never alter the payout', (t) => {
  const { a, b, tick, results, sent } = setup(t)
  let last = -1
  let row = null
  let candidates = []
  for (let turn = 1; turn <= 12; turn++) {
    const { target, duration } = a.state
    assert.equal(a.state.turn, turn)
    assert.equal(a.state.hintRow, null)
    assert.equal(target, b.state.target)
    assert.notEqual(target, last)
    assert.equal(duration, [1650, 1470, 1290][Math.floor((turn - 1) / 4)])
    if (row !== null) {
      assert.equal(Math.floor(target / 3), row)
      assert.ok(candidates.includes(target))
      assert.ok(!candidates.includes(last))
    }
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
    assert.deepEqual(hintCells(b.state), [])
    row = a.state.hintRow
    candidates = hintCells(a.state)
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
