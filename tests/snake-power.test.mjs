import { test } from 'node:test'
import assert from 'node:assert/strict'
import { snake } from '../server/snake.mjs'
import { ahead, danger, glide, stepTiming, turnPlan } from '../shared/snake.mjs'

function round(t, medal = false) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 })
  const g = { medal }
  const results = []
  snake(g, {
    send() {},
    finish: (_, result, coins) => results.push({ result, coins }),
  })
  const s = g.state
  function step() {
    t.mock.timers.tick(s.tick ? s.interval : 2000)
  }
  function collect(kind) {
    s.power = { kind, steps: 1, cell: ahead(s.body[0], s.dir) }
    step()
    assert.equal(s.picked, kind)
    assert.equal(s.power, null)
  }
  return { g, s, results, step, collect }
}

for (const medal of [false, true]) {
  const mode = medal ? 'medal' : 'classic'
  const pace = medal ? [260, 225, 190] : [295, 255, 215]
  const duration = medal ? 65_000 : 90_000

  test(mode + ' keeps the first queued turn, three speeds and ten-meal payout', (t) => {
    const { g, s, step, results } = round(t, medal)
    assert.equal(g.deadline - Date.now(), 2000 + duration)
    g.move(0, 1)
    t.mock.timers.tick(1999)
    assert.equal(s.tick, 0)
    t.mock.timers.tick(1)
    assert.equal(s.body[0], 65)
    assert.equal(g.deadline - Date.now(), duration)
    for (let i = 0; i < 10; i++) {
      if (i === 6) g.move(1, 2)
      if (s.power) s.power.cell = 0
      s.food = ahead(s.body[0], i < 6 ? 0 : 1)
      assert.equal(s.interval, pace[i < 3 ? 0 : i < 7 ? 1 : 2])
      step()
      assert.equal(s.count, i + 1)
    }
    assert.deepEqual(results, [{ result: 'win', coins: 36 }])
  })

  test(mode + ' stops at the deadline even mid-slowdown with a meal ahead', (t) => {
    const { g, s, collect, results } = round(t, medal)
    collect('snow')
    assert.equal(s.interval, pace[0] + 90)
    s.food = ahead(s.body[0], s.dir)
    // Simulate the event loop resuming just as the round expires.
    t.mock.timers.tick(duration)
    assert.equal(Date.now(), g.deadline)
    assert.equal(s.tick, 1)
    assert.equal(s.count, 0)
    assert.deepEqual(results, [{ result: 'timeout', coins: 0 }])
  })
}

test('power appears after the first meal, expires, and rotates away from food and body', (t) => {
  const { g, s, step } = round(t)
  for (let i = 0; i < 4; i++) step()
  assert.equal(s.power, null)
  g.move(0)
  step()
  step()
  assert.equal(s.count, 1)
  for (const kind of ['shield', 'snow', 'leaf']) {
    assert.equal(s.power.kind, kind)
    assert.equal(s.power.steps, 20)
    assert.ok(!s.body.includes(s.power.cell))
    assert.notEqual(s.power.cell, s.food)
    // Keep the random targets outside this vertical lane.
    s.food = 2
    s.power.cell = 5
    for (let i = 0; i < 19; i++) step()
    assert.equal(s.power.steps, 1)
    step()
    assert.equal(s.power, null)
    for (let i = 0; i < 4; i++) step()
    assert.equal(s.power, null)
    step()
  }
  assert.equal(s.powers, 0)
  assert.equal(s.earned, 3)
})

test('shield saves the last protected step, clears the loop and preserves the queued turn', (t) => {
  const { g, s, results, step, collect } = round(t)
  collect('shield')
  assert.equal(s.shield, 32)
  for (let i = 0; i < 31; i++) step()
  assert.equal(s.shield, 1)
  s.body = [1, 2, 14, 13, 12, 24]
  s.power = { kind: 'leaf', cell: 35, steps: 4 }
  s.dir = 3
  g.move(2)
  g.move(1)
  step()
  assert.deepEqual(s.body, [13, 1, 2, 14])
  assert.equal(s.saved, true)
  assert.equal(s.shield, 0)
  assert.equal(s.power, null)
  step()
  assert.equal(s.saved, false)
  assert.equal(s.dir, 1)
  assert.deepEqual(s.body, [14, 13, 1, 2])
  s.body = [1, 2, 14, 13, 12, 24]
  s.dir = 3
  g.move(2)
  step()
  assert.deepEqual(results, [{ result: 'crash', coins: 0 }])
})

test('snow expires at the new level speed, without extending play or adding coins', (t) => {
  const { g, s, collect, step } = round(t)
  const deadline = g.deadline
  collect('snow')
  assert.equal(s.interval, 385)
  assert.equal(s.slow, 16)
  s.count = 2
  s.value = 5
  s.food = ahead(s.body[0], s.dir)
  step()
  assert.equal(s.level, 2)
  assert.equal(s.interval, 345)
  s.food = 0
  for (let i = 0; i < 15; i++) {
    if (s.power) s.power.cell = 1
    step()
  }
  assert.equal(s.interval, 255)
  assert.equal(s.earned, 5)
  assert.equal(s.slow, 0)
  assert.equal(g.deadline, deadline)
})

test('leaf removes up to three links and preserves a contiguous four-cell snake', (t) => {
  const { s, collect } = round(t)
  s.body = [79, 78, 77, 76, 75, 74, 73, 72]
  collect('leaf')
  assert.deepEqual(s.body, [80, 79, 78, 77, 76])
  assert.equal(s.previousTail, 75)
  assert.equal(s.trimmed, 3)
  collect('leaf')
  assert.deepEqual(s.body, [81, 80, 79, 78])
  assert.equal(s.trimmed, 1)
  assert.equal(s.earned, 0)
  assert.equal(s.powers, 2)
})

test('no eligible pickup waits for an effect to expire', (t) => {
  const { s, step } = round(t)
  s.count = 1
  s.body.pop()
  s.shield = 2
  s.slow = 5
  step()
  assert.equal(s.power, null)
  step()
  assert.equal(s.power.kind, 'shield')
})

test('preview acknowledges full queues and rejects delayed duplicates', (t) => {
  const { g, s, step } = round(t)
  g.move(0, 1)
  g.move(2, 2)
  g.move(3, 3)
  g.move(0, 4)
  step()
  assert.equal(s.ack, 4)
  assert.equal(s.dir, 0)
  assert.deepEqual(s.queued, [3])
  g.move(0, 4)
  g.move(2, 1)
  step()
  assert.equal(s.dir, 3)
  assert.deepEqual(s.queued, [])
})

test('all three powers still leave the ten-meal reward at 36', (t) => {
  const { g, s, collect, step, results } = round(t)
  collect('shield')
  collect('snow')
  collect('leaf')
  for (let i = 0; i < 10; i++) {
    if (i === 4) g.move(2)
    if (s.power) s.power.cell = 3
    s.food = ahead(s.body[0], i < 4 ? 1 : 2)
    step()
    assert.equal(s.count, i + 1)
  }
  assert.equal(s.powers, 3)
  assert.deepEqual(results, [{ result: 'win', coins: 36 }])
})

test('short prediction wraps without mutating state, collecting anything or crossing a body', (t) => {
  const { s } = round(t)
  s.body = [0, 1, 2, 3, 4]
  const snapshot = structuredClone(s)
  assert.deepEqual(glide(s, 3).body, [11, 0, 1, 2, 3])
  assert.equal(glide(s, 0).body[0], 132)
  assert.deepEqual(s, snapshot)
  s.food = 11
  s.power = { kind: 'leaf', cell: 12, steps: 10 }
  for (const dir of [1, 2, 3]) assert.equal(glide(s, dir), s)
})

test('a 260 ms RTT leaves 76 ms to animate a confirmed pickup before the next glide', () => {
  const g = { tick: 20, interval: 190, end: 70_000, remaining: 60_000, received: 10_130 }
  const { due, cutoff, catchUp } = stepTiming(g)
  assert.equal(due, 10_206)
  assert.equal(cutoff, 10_060)
  assert.equal(catchUp, 76)
  assert.equal(stepTiming({ ...g, received: 10_003 }).catchUp, 190)
  assert.equal(stepTiming({ ...g, received: 10_100 }).due, due)
  const late = stepTiming({ ...g, received: 10_300 })
  assert.ok(late.due < 10_300)
  assert.equal(late.catchUp, 76)
})

test('countdown never predicts early, including a repeated initial snapshot', () => {
  for (const medal of [true, false]) {
    const seconds = medal ? 65 : 90
    const g = {
      tick: 0,
      interval: medal ? 260 : 295,
      medal,
      end: 5000 + seconds * 1000,
      remaining: 1500 + seconds * 1000,
      received: 3600,
    }
    const { due, cutoff } = stepTiming(g)
    assert.equal(due, 5016)
    assert.equal(cutoff, 4900)
  }
})

test('a late turn stays visible for the next step, a borderline turn waits for confirmation', () => {
  const g = { dir: 1, queued: [], ack: 3 }
  const intent = { seq: 4, dir: 0, at: 1000 }
  assert.deepEqual(turnPlan(g, [intent], 1060), { dir: 0, before: [0], after: [] })
  assert.deepEqual(turnPlan(g, [intent], 940), { dir: 1, before: [1, 0], after: [0] })
  assert.equal(turnPlan(g, [intent], 1005).dir, null)
  assert.equal(turnPlan(g, [intent], 995).dir, null)
  assert.deepEqual(turnPlan({ ...g, ack: 4 }, [intent], 1005), { dir: 1, before: [], after: [] })
})

test('a late turn warns about the corner the snake will actually reach', () => {
  const g = { dir: 1, queued: [], ack: 0, body: [77, 76, 64, 52, 53, 54, 66, 67, 68, 69], shield: 0 }
  const { before, after } = turnPlan(g, [{ seq: 1, dir: 0, at: 1040 }], 1000)
  assert.equal(danger(g, before), 66)
  assert.equal(danger(glide(g, 1), after), 66)
})

test('prediction keeps an imminent bite visible when the last shield charge expires', () => {
  const g = { tick: 20, dir: 1, body: [25, 24, 12, 13, 14, 15, 27, 39, 40], shield: 1 }
  assert.equal(danger(g, []), 27)
  const next = glide(g, 1)
  assert.equal(g.shield, 1)
  assert.equal(next.shield, 0)
  assert.equal(danger(next, []), 27)
  assert.equal(danger(glide({ ...g, shield: 2 }, 1), []), undefined)
})

test('reactive queue frees a slot after the predicted turn, without replaying duplicate inputs', () => {
  const g = { dir: 1, queued: [0], ack: 1 }
  const sent = [
    { seq: 1, dir: 0, at: 100 },
    { seq: 2, dir: 2, at: 200 },
    { seq: 3, dir: 3, at: 300 },
    { seq: 4, dir: 2, at: 400 },
  ]
  assert.deepEqual(turnPlan(g, sent, 350), { dir: 0, before: [0, 3], after: [3, 2] })
  assert.deepEqual(turnPlan(g, sent, 450), { dir: 0, before: [0, 3], after: [3] })
  assert.deepEqual(g.queued, [0])
})

test('a late steering input on a straight fatal step still saves the snake without extending the round', (t) => {
  const { g, s, step, results } = round(t)
  const deadline = g.deadline
  // Head looking east at the vertical section of the tail.
  s.body = [25, 24, 12, 13, 14, 26, 38, 39, 40]
  s.dir = 1
  step()
  assert.equal(s.tick, 0)
  t.mock.timers.tick(80)
  g.move(2, 1)
  assert.equal(s.tick, 1)
  assert.equal(s.body[0], 37)
  assert.equal(g.deadline, deadline)
  t.mock.timers.tick(100)
  assert.deepEqual(results, [])
})

test('no steering after a straight bite loses only once and rejects the opposite direction', (t) => {
  const { g, s, step, results } = round(t)
  s.body = [25, 24, 12, 13, 14, 26, 38]
  g.move(3, 1)
  step()
  t.mock.timers.tick(50)
  g.move(3, 2)
  assert.deepEqual(results, [])
  t.mock.timers.tick(50)
  assert.deepEqual(results, [{ result: 'crash', coins: 0 }])
})

test('danger follows queued turns, skips protected bites, pickups and the departing tip', () => {
  const g = { dir: 1, body: [25, 24, 12, 13, 14, 26, 38, 39, 40], shield: 0 }
  assert.equal(danger(g, []), 26)
  assert.equal(danger(g, [2]), undefined)
  assert.equal(danger({ ...g, shield: 1 }, []), undefined)
  assert.equal(danger({ ...g, body: g.body.slice(0, 6) }, []), undefined)
  const bend = { ...g, body: [25, 24, 12, 13, 14, 15, 27, 39, 40] }
  assert.equal(danger(bend, []), 27)
  assert.equal(danger({ ...bend, shield: 1 }, []), 27)
  assert.equal(danger({ ...bend, food: 26 }, []), undefined)
  assert.equal(danger({ ...bend, body: bend.body.slice(0, 8) }, []), undefined)
})
