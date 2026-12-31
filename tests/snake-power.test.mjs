import { test } from 'node:test'
import assert from 'node:assert/strict'
import { snake } from '../server/snake.mjs'
import {
  ahead,
  danger,
  glide,
  commitDelay,
  cornerGrace,
  project,
  steerAt,
  swipeDirection,
} from '../shared/snake.mjs'

function round(t, medal = false, random) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 })
  const g = { medal }
  const results = []
  snake(g, {
    random,
    send() {},
    finish: (_, result, coins) => results.push({ result, coins }),
  })
  const s = g.state
  function step() {
    t.mock.timers.tick(s.tick ? s.interval : 2000 + commitDelay)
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
    assert.equal(g.deadline - Date.now(), 2000 + commitDelay + duration)
    g.move(0, 1)
    t.mock.timers.tick(1999 + commitDelay)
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

test('a missed power expires and rotates only after another meal, away from food and body', (t) => {
  const { g, s, step } = round(t)
  for (let i = 0; i < 4; i++) step()
  assert.equal(s.power, null)
  g.move(0)
  step()
  step()
  assert.equal(s.count, 1)
  for (const kind of ['shield', 'snow', 'leaf']) {
    if (kind !== 'shield') {
      s.food = ahead(s.body[0], s.dir)
      step()
    }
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
    for (let i = 0; i < 25; i++) {
      step()
      assert.equal(s.power, null)
      assert.equal(s.food, 2)
    }
  }
  assert.equal(s.powers, 0)
  assert.equal(s.earned, 11)
})

test('collecting a power needs another meal as well as a cooldown to unlock the next one', (t) => {
  const { s, step, collect } = round(t)
  s.count = 6
  s.food = 0
  collect('shield')
  for (let i = 0; i < 30; i++) {
    step()
    assert.equal(s.power, null)
    assert.equal(s.food, 0)
  }
  s.food = ahead(s.body[0], s.dir)
  step()
  assert.equal(s.count, 7)
  assert.equal(s.power.kind, 'snow')
  collect('snow')
  s.food = ahead(s.body[0], s.dir)
  step()
  s.food = 0
  assert.equal(s.count, 8)
  for (let i = 0; i < 3; i++) {
    step()
    assert.equal(s.power, null)
  }
  step()
  assert.equal(s.power.kind, 'leaf')
})

for (const medal of [false, true]) {
  test('no new powers while circling at 9/10, medal=' + medal, (t) => {
    const { s, step, results } = round(t, medal)
    s.count = 9
    s.earned = 33
    s.food = 0
    for (let i = 0; i < 120; i++) {
      step()
      assert.equal(s.power, null)
      assert.equal(s.food, 0)
    }
    assert.equal(s.count, 9)
    assert.deepEqual(results, [])
  })

  test(
    'the last emote respects queued turns, wrapping, slowdown and the deadline, medal=' + medal,
    (t) => {
      const { g, s, step, results } = round(t, medal)
      const pace = medal ? 190 : 215
      Object.assign(s, {
        body: [82, 81, 80, 79, 78, 77, 76, 75, 74, 73, 61, 62, 63],
        count: 8,
        earned: 28,
        value: 5,
        food: 83,
        shield: 18,
        slow: 3,
        power: { kind: 'leaf', cell: 96, steps: 14 },
      })
      g.move(2, { seq: 1, tick: 2 })
      g.move(1, { seq: 2, tick: 3 })
      const predicted = glide(s, 1)
      // Exactly three moves still fit. The fourth would land on the deadline.
      const deadline = g.deadline
      t.mock.timers.tick(deadline - Date.now() - 4 * pace - 2 * 90)
      assert.equal(predicted.power, null)
      assert.equal(s.count, 9)
      assert.equal(s.power, null)
      assert.equal(s.shield, 17)
      assert.equal(s.slow, 2)
      assert.deepEqual(s.queued, [2, 1])
      // 83 -> 95 -> 84 across the right seam. Turning back up would
      // place the snack just one cell from the previous one.
      assert.ok([96, 85].includes(s.food))
      step()
      step()
      assert.equal(s.body[0], 84)
      if (s.food === 96) g.move(2)
      step()
      assert.equal(s.count, 10)
      assert.equal(s.food, -1)
      assert.equal(g.deadline, deadline)
      t.mock.timers.tick(1000)
      assert.deepEqual(results, [{ result: 'win', coins: 36 }])
    },
  )
}

test('the only route to the last emote can pass through the departing tail', (t) => {
  const { g, s, step, results } = round(t, false, (limit) => limit - 1)
  Object.assign(s, {
    body: [25, 24, 12, 13, 14, 15, 27, 28, 40, 39, 38],
    count: 8,
    earned: 28,
    value: 5,
    food: 26,
  })
  t.mock.timers.tick(g.deadline - Date.now() - 3 * 215 - 1)
  assert.equal(s.count, 9)
  assert.equal(s.power, null)
  assert.ok([36, 49, 51, 62].includes(s.food))
  // The head is boxed in on three sides. Cell 38 frees up on the next step.
  const route = { 36: [2, 3, 3], 49: [2, 2, 3], 51: [2, 2, 1], 62: [2, 2, 2] }
  for (const dir of route[s.food]) {
    if (s.dir !== dir) g.move(dir)
    step()
  }
  assert.equal(g.deadline - Date.now(), 1)
  assert.deepEqual(results, [{ result: 'win', coins: 36 }])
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

test('a visual step wraps and can approach a pickup without changing the server or paying coins', (t) => {
  const { s } = round(t)
  s.body = [0, 1, 2, 3, 4]
  const snapshot = structuredClone(s)
  assert.deepEqual(glide(s, 3).body, [11, 0, 1, 2, 3])
  assert.equal(glide(s, 0).body[0], 132)
  assert.deepEqual(s, snapshot)
  s.food = 11
  s.power = { kind: 'leaf', cell: 12, steps: 10 }
  assert.equal(glide(s, 1), s)
  assert.equal(glide(s, 2).body.length, 4)
  assert.equal(glide(s, 3).body.length, 6)
  assert.equal(glide(s, 3).earned, 0)
  assert.equal(s.count, 0)
  assert.equal(s.powers, 0)
  assert.equal(s.body.length, 5)
})

const snapshot = (g) => ({ ...structuredClone(g.state), medal: g.medal, end: g.deadline })

for (const medal of [false, true]) {
  test('the two-second countdown and glides stay in phase across jitter, medal=' + medal, (t) => {
    const { g, s, step } = round(t, medal)
    const board = snapshot(g)
    const start = Date.now() + 2000
    assert.equal(project(board, [], start - 1).frame.tick, 0)
    assert.equal(project({ ...board, remaining: 123 }, [], start).frame.tick, 1)
    step()
    const confirmed = snapshot(g)
    for (const lag of [0, 60, 100, 120, 150]) {
      const now = Date.now() + lag
      const visual = project(board, [], now)
      const actual = project(confirmed, [], now)
      assert.equal(visual.start, actual.start)
      assert.deepEqual(visual.frame.body, actual.frame.body)
      assert.equal(visual.frame.tick, actual.frame.tick)
    }
    assert.equal(project(board, [], start + s.interval * 5).frame.tick, 2)
  })
}

test('40 ms past centre and 120 ms in transit still turn on this tile, with no free step', (t) => {
  const { g, s } = round(t)
  const board = snapshot(g)
  const start = Date.now() + 2000
  t.mock.timers.tick(2000 + cornerGrace)
  const tick = steerAt(board, [], Date.now(), 0)
  assert.equal(tick, 1)
  const sent = [{ dir: 0, seq: 1, tick }]
  const visual = project(board, sent, Date.now())
  assert.equal(visual.frame.body[0], 65)
  assert.equal(visual.start, start)
  assert.equal(steerAt(board, sent, Date.now(), 3), 2)
  assert.equal(steerAt(board, sent, Date.now(), 2), undefined)
  t.mock.timers.tick(120)
  g.move(0, sent[0])
  g.move(3, { seq: 2, tick: 2 })
  g.move(0, { seq: 3, tick: 3 })
  assert.equal(s.tick, 0)
  t.mock.timers.tick(commitDelay - cornerGrace - 120)
  assert.equal(s.tick, 1)
  assert.deepEqual(s.body, visual.frame.body)
  assert.deepEqual(s.queued, [3])
  assert.equal(g.deadline - Date.now(), 90_000)
  t.mock.timers.tick(s.interval)
  assert.equal(s.body[0], 64)
  assert.deepEqual(s.queued, [])
})

test('one ms outside grace reserves the next two corners consistently across different pings', (t) => {
  const { g, s, step } = round(t)
  const board = snapshot(g)
  const now = Date.now() + 2000 + cornerGrace + 1
  const sent = []
  for (const dir of [0, 3]) {
    const tick = steerAt(board, sent, now, dir)
    const seq = sent.length + 1
    assert.equal(tick, seq + 1)
    sent.push({ dir, tick, seq })
    g.move(dir, { seq, tick })
  }
  assert.equal(steerAt(board, sent, now, 2), undefined)
  const path = project(board, sent, now)
  assert.equal(path.frame.body[0], 78)
  assert.deepEqual(path.turns, [0, 3])
  step()
  assert.equal(s.body[0], 78)
  assert.deepEqual(s.queued, [0, 3])
  const confirmed = project(snapshot(g), sent, Date.now())
  assert.deepEqual(confirmed.turns, path.turns)
  step()
  assert.equal(s.body[0], 66)
  step()
  assert.equal(s.body[0], 65)
})

test('stale, malformed, duplicate and far-future controls cannot rewind or advance the clock', (t) => {
  const { g, s, step } = round(t)
  const end = g.deadline
  step()
  step()
  for (const tick of [0, 6, 1.5, '3', Infinity, null]) g.move(0, { seq: s.ack + 1, tick })
  g.move(0, { seq: null, tick: 3 })
  g.move(0, { seq: -1, tick: 3 })
  g.move(0, { seq: 20, tick: 3 })
  g.move(3, { seq: 20, tick: 4 })
  assert.deepEqual(s.queued, [0])
  assert.equal(s.tick, 2)
  assert.equal(g.deadline, end)
  step()
  assert.equal(s.dir, 0)
  assert.deepEqual(s.queued, [])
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

test('full countdown queue admits no third command until the first server slot opens', (t) => {
  const { g } = round(t)
  const board = snapshot(g)
  const start = Date.now() + 2000
  const sent = [
    { dir: 0, tick: 1, seq: 1 },
    { dir: 3, tick: 2, seq: 2 },
  ]
  for (const now of [start - 1, start, start + commitDelay - 1]) {
    assert.equal(steerAt(board, sent, now, 2), undefined)
  }
  assert.equal(steerAt(board, sent, start + commitDelay, 2), 3)
})

test('fastest glides keep their phase across a speed change and a second unconfirmed cell', (t) => {
  const { g, s, step } = round(t, true)
  s.count = 6
  s.food = 78
  const board = snapshot(g)
  step()
  assert.equal(s.interval, 190)
  const at = Date.now() + 100
  const forecast = project(board, [], at)
  const after = project(snapshot(g), [], at)
  assert.equal(forecast.start, after.start)
  assert.equal(forecast.frame.tick, 2)
  assert.equal(forecast.frame.interval, 190)
  assert.deepEqual(forecast.frame.body, after.frame.body)
  assert.equal(forecast.frame.earned, 0)
  assert.equal(after.frame.earned, 3)
  assert.equal(steerAt(board, [], at, 0), 3)
})

for (const kind of ['shield', 'leaf', 'snow']) {
  test('predicted body and speed match the confirmed ' + kind + ' pickup', (t) => {
    const { g, s, step } = round(t)
    s.power = { kind, steps: 1, cell: 78 }
    const board = snapshot(g)
    const visual = project(board, [], Date.now() + 2000)
    step()
    const actual = project(snapshot(g), [], Date.now())
    assert.equal(visual.start, actual.start)
    assert.equal(visual.frame.interval, actual.frame.interval)
    assert.deepEqual(visual.frame.body, actual.frame.body)
    assert.equal(visual.frame.previousTail, actual.frame.previousTail)
    assert.equal(visual.frame.powers, 0)
    assert.equal(s.powers, 1)
  })
}

test('a predicted fatal straight step stops at the centre, still accepting a rescue', (t) => {
  const { g, s, step, results } = round(t)
  s.body = [25, 24, 12, 13, 14, 26, 38, 39]
  const board = snapshot(g)
  step()
  const now = Date.now() + 50
  const stopped = project(board, [], now)
  assert.equal(stopped.frame.tick, 0)
  assert.equal(stopped.wake, null)
  const tick = steerAt(board, [], now, 2)
  assert.equal(tick, 1)
  t.mock.timers.tick(99)
  g.move(2, { tick, seq: 1 })
  assert.equal(s.body[0], 37)
  assert.equal(s.tick, 1)
  assert.deepEqual(results, [])
})

test('the last meal waits for confirmation without inventing an eleventh target', (t) => {
  const { s, g, step, results } = round(t)
  s.count = 9
  s.food = 78
  s.earned = 33
  const board = snapshot(g)
  const now = Date.now() + 2500
  const approach = project(board, [], Date.now() + 2000)
  assert.equal(approach.center.food, 78)
  assert.equal(approach.wake, Date.now() + 2000 + approach.frame.interval)
  assert.equal(project(board, [], approach.wake).center.food, -1)
  const path = project(board, [], now)
  assert.equal(path.frame.tick, 1)
  assert.equal(path.frame.earned, 33)
  assert.equal(path.wake, null)
  assert.equal(steerAt(board, [], now, 0), undefined)
  assert.deepEqual(results, [])
  step()
  assert.deepEqual(results, [{ result: 'win', coins: 36 }])
})

for (const rtt of [0, 40, 120, 200, 300]) {
  for (const offset of [-40, 0, 40, 41]) {
    test(`edge U-bend at ${offset} ms, RTT ${rtt} ms, including uplink jitter`, (t) => {
      const { g, s, results } = round(t, true)
      s.body = [0, 11, 10, 9, 8]
      const latency = rtt / 2
      const board = { ...snapshot(g), latency }
      const start = Date.now() + 2000
      const sent = []
      const target = offset > 40 || (rtt === 300 && offset > 0) ? 2 : 1
      // Real game timer and packets advance independently. A second key
      // can be pressed while the first is still travelling to the server.
      const events = []
      for (const [dir, seq, time] of [
        [0, 1, offset],
        [3, 2, offset + 40],
      ]) {
        events.push([
          time,
          () => {
            const tick = steerAt(board, sent, Date.now(), dir)
            assert.equal(tick, target + seq - 1)
            sent.push({ dir, tick, seq })
          },
        ])
        events.push([time + latency + 14, () => g.move(dir, sent[seq - 1])])
      }
      // Visit exact tick deadlines as mock timers otherwise coalesce them.
      for (let i = 0; i <= target; i++) {
        events.push([
          commitDelay + i * s.interval,
          () => {
            const prior = project(board, sent, Date.now())
            if (i < 2) assert.deepEqual(s.body, prior.frame.body)
          },
        ])
      }
      for (const [at, run] of events.sort(([a], [b]) => a - b)) {
        t.mock.timers.tick(start + at - Date.now())
        run()
      }
      assert.equal(s.tick, target + 1)
      assert.equal(s.body[0], target === 1 ? 143 : 132)
      assert.equal(s.dir, 3)
      assert.deepEqual(s.queued, [])
      assert.deepEqual(results, [])
    })
  }
}

for (const kind of ['snow', 'shield', 'leaf']) {
  test(`${kind} changes at the centre, with both early and delayed snapshots`, (t) => {
    const { g, s, step } = round(t, true)
    s.count = 7
    s.power = { kind, steps: 1, cell: 78 }
    const before = snapshot(g)
    const start = Date.now() + 2000
    step()
    const confirmed = snapshot(g)
    const pickup = start + s.interval
    for (const snapshot of [before, confirmed]) {
      const other = project(snapshot, [], pickup - 1, before).center
      assert.deepEqual(other.power, before.power)
      assert.equal(other.shield, 0)
      assert.equal(other.slow, 0)
      const center = project(snapshot, [], pickup, before).center
      assert.equal(center.power, null)
      assert.equal(center.slow, kind === 'snow' ? 16 : 0)
      assert.equal(center.shield, kind === 'shield' ? 32 : 0)
      assert.equal(center.body.length, kind === 'leaf' ? 4 : 5)
      assert.equal(center.earned, 0)
    }
  })
}

test('a spent shield vanishes at the last safe centre before a bite without waiting for ACK', (t) => {
  const { g, s } = round(t, true)
  s.body = [25, 24, 12, 13, 14, 15, 27, 39, 40]
  s.shield = 1
  s.count = 7
  const board = snapshot(g)
  const at = Date.now() + 2000 + 190
  assert.equal(project(board, [], at - 1).center.shield, 1)
  const stopped = project(board, [], at)
  assert.equal(stopped.center.shield, 0)
  assert.equal(danger(stopped.frame, []), 27)
  assert.equal(stopped.wake, null)
  assert.equal(steerAt(board, [], at + 40, 2), 2)
})

test('a queued touch budgets dispatch jitter without delaying a fresh turn', (t) => {
  const { g, s } = round(t, true)
  const board = { ...snapshot(g), latency: 100 }
  const start = Date.now() + 2000
  const now = start + 35
  assert.equal(steerAt(board, [], now, 0, now - 5), 1)
  const tick = steerAt(board, [], now, 0, now - 45)
  assert.equal(tick, 2)
  const request = { seq: 1, tick, dir: 0 }
  assert.equal(project(board, [request], now).frame.dir, 1)
  t.mock.timers.tick(2000 + commitDelay)
  t.mock.timers.tick(15)
  g.move(0, request)
  t.mock.timers.tick(s.interval - 15)
  assert.equal(s.tick, tick)
  assert.equal(s.dir, 0)
})

test('a fading power expires during a pair of glides without a packet', (t) => {
  const { g, s } = round(t, true)
  s.power = { kind: 'snow', steps: 2, cell: 80 }
  const board = snapshot(g)
  const start = Date.now() + 2000
  assert.equal(project(board, [], start + 260).center.power.steps, 1)
  assert.equal(project(board, [], start + 520).center.power, null)
  assert.equal(s.power.steps, 2)
})

test('a seven-pixel gesture works in all directions without accepting tiny or ambiguous samples', () => {
  for (const [x, y, dir] of [
    [0, -7, 0],
    [7, 1, 1],
    [-1, 7, 2],
    [-7, 2, 3],
    [18, 17, 1],
  ]) {
    assert.equal(swipeDirection(x, y), dir)
  }
  for (const [x, y] of [
    [0, 0],
    [6.9, 0],
    [0, -6.9],
    [7, -7],
    [-8, 7],
  ]) {
    assert.equal(swipeDirection(x, y), undefined)
  }
})

for (const transit of [5, 85, 100, 120]) {
  test('two quick corners straddling a server tick, one-way delay ' + transit, (t) => {
    const { g, s } = round(t)
    const board = snapshot(g)
    const start = Date.now() + 2000
    const sent = []
    for (const [dir, seq, time] of [
      [0, 1, 60],
      [3, 2, 95],
    ]) {
      const tick = steerAt(board, sent, start + time, dir)
      assert.equal(tick, seq + 1)
      sent.push({ dir, seq, tick })
      const arrival = start + time + transit
      const firstStep = start + commitDelay
      if (Date.now() < firstStep && arrival >= firstStep) t.mock.timers.tick(firstStep - Date.now())
      t.mock.timers.tick(arrival - Date.now())
      g.move(dir, { seq, tick })
    }
    if (!s.tick) t.mock.timers.tick(start + commitDelay - Date.now())
    assert.equal(s.body[0], 78)
    assert.deepEqual(s.queued, [0, 3])
    const forecast = project(board, sent, start + 295)
    t.mock.timers.tick(start + commitDelay + 295 - Date.now())
    assert.deepEqual(s.body, forecast.frame.body)
    assert.deepEqual(s.queued, forecast.turns)
    t.mock.timers.tick(295)
    assert.equal(s.body[0], 65)
  })
}
