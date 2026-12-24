import { test } from 'node:test'
import assert from 'node:assert/strict'
import { catchRun } from '../server/catch.mjs'
import { catchLead, createSledHold } from '../shared/catch.mjs'

function round(t, medal = false) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 })
  const g = { medal }
  const results = []
  const snapshots = []
  catchRun(g, {
    send: () => snapshots.push(structuredClone(g.state)),
    finish: (_, result, coins) => results.push({ result, coins }),
  })
  const s = g.state
  const start = Date.now() + 3000
  function land(lane) {
    if (lane != null) g.move(lane, s.ack + 1)
    t.mock.timers.tick(start + s.rows[0].at - Date.now())
  }
  return { g, s, land, start, snapshots, results }
}

test('every row is attainable on held arrows with 200 ms RTT and 210 ms reaction time', (t) => {
  const { g, s, land, start, snapshots, results } = round(t)
  assert.equal(g.deadline, start + 45000)
  let shields = 0
  let prev = 0
  for (let i = 0; i < 48; i++) {
    assert.equal(s.rows.length, Math.min(3, 48 - i))
    const { at, fall, lane, snow, kind } = s.rows[0]
    assert.equal(new Set([...snow, lane]).size, snow.length + 1)
    assert.ok([...snow, lane].every((x) => Number.isInteger(x) && x >= 0 && x < 5))
    assert.ok(at - fall >= 0)
    const distance = Math.abs(lane - s.lane)
    assert.ok(distance > 0)
    const hold = [0, 0, 170, 285][distance]
    assert.ok(at - prev > 200 + 210 + hold)
    t.mock.timers.tick(start + prev + 410 + hold - Date.now())
    land(lane)
    assert.equal(s.wave, i + 1)
    assert.equal(s.landed, lane)
    if (kind === 'shield') shields++
    assert.equal(s.giftsLeft, 44 + shields - s.wave)
    assert.equal(s.caught + s.giftsLeft, 44)
    prev = at
  }
  assert.equal(shields, 4)
  assert.equal(s.caught, 44)
  assert.equal(s.best, 44)
  assert.equal(s.hits, 0)
  assert.equal(snapshots.length, 49)
  assert.deepEqual(results, [])
  t.mock.timers.tick(400)
  assert.deepEqual(results, [{ result: 'win', coins: 32 }])
})

test('shield gives three wider catches, then the next snowball breaks the streak', (t) => {
  const { s, land } = round(t)
  for (let i = 0; i < 6; i++) {
    land(s.rows[0].lane)
    if (i === 3) {
      assert.equal(s.event, 'bonus')
      assert.equal(s.earned, 3)
    }
  }
  assert.equal(s.event, 'shield')
  assert.equal(s.shield, 3)
  for (let i = 0; i < 3; i++) {
    const { lane } = s.rows[0]
    const near = lane === 4 ? 3 : lane + 1
    s.rows[0].snow = [near]
    land(near)
    assert.equal(s.shield, 2 - i)
    assert.equal(s.streak, 6 + i)
  }
  assert.equal(s.hits, 0)
  const coins = s.earned
  land(s.rows[0].snow[0])
  assert.equal(s.event, 'snow')
  assert.equal(s.earned, coins - 1)
  assert.equal(s.hits, 1)
  assert.equal(s.streak, 0)
  assert.equal(s.best, 8)
  while (s.rows.length) land(s.rows[0].snow[0])
  assert.equal(s.earned, 2)
})

test('late inputs cannot change a past landing and invalid or stale input has no effect', (t) => {
  const { g, s, start, snapshots } = round(t)
  for (const [lane, seq] of [
    [-1, 1],
    [5, 1],
    [1.5, 1],
    [1, 1.3],
    [1, 0],
    [1, NaN],
    [1, Infinity],
    [1, undefined],
  ])
    g.move(lane, seq)
  assert.equal(s.ack, 0)
  assert.equal(s.lane, 2)
  const lane = s.rows[0].lane
  g.move(lane, 3)
  g.move(2, 2)
  g.move(2, 3)
  assert.equal(s.lane, lane)
  assert.equal(snapshots.length, 1)
  t.mock.timers.setTime(start + s.rows[0].at)
  g.move(2, 4)
  assert.equal(s.caught, 1)
  assert.equal(s.landed, lane)
  assert.equal(s.lane, 2)
  assert.equal(s.ack, 4)
  t.mock.timers.tick(0)
  assert.equal(snapshots.length, 2)
})

test('choosing the starting lane after missing the first gift counts as input', (t) => {
  const { s, land } = round(t)
  land()
  assert.equal(s.caught, 0)
  assert.equal(s.ack, 0)
  s.rows[0].lane = s.lane
  land(s.lane)
  assert.equal(s.ack, 1)
  assert.equal(s.caught, 1)
  assert.equal(s.earned, 1)
})

test('invalid or late center input cannot collect a gift that landed while idle', (t) => {
  const { g, s, land, start } = round(t)
  land()
  s.rows[0].lane = s.lane
  g.move(s.lane, 0)
  g.move(s.lane, 0.5)
  assert.equal(s.ack, 0)
  t.mock.timers.setTime(start + s.rows[0].at)
  g.move(s.lane, 1)
  assert.equal(s.wave, 2)
  assert.equal(s.ack, 1)
  assert.equal(s.caught, 0)
  assert.equal(s.earned, 0)
})

test('an idle round never pays, a stalled clock catches up without per-row packets', (t) => {
  const { g, snapshots, results } = round(t)
  t.mock.timers.tick(48000)
  g.move(1, 1)
  t.mock.timers.tick(1000)
  assert.equal(snapshots.length, 1)
  assert.deepEqual(results, [{ result: 'timeout', coins: 0 }])
})

test('leaving during the countdown cancels the entire course', (t) => {
  const { g, snapshots, results } = round(t)
  clearTimeout(g.timer)
  t.mock.timers.tick(48000)
  assert.equal(snapshots.length, 1)
  assert.deepEqual(results, [])
})

for (const [medal, goal] of [
  [false, 32],
  [true, 39],
]) {
  for (const count of [goal - 1, goal]) {
    test((medal ? 'medal' : 'regular') + ' win line at ' + count + ' gifts', (t) => {
      const { s, land, results } = round(t, medal)
      while (s.rows.length) {
        const row = s.rows[0]
        if (s.caught < count) land(row.lane)
        else land(row.lane < 2 ? 4 : 0)
      }
      t.mock.timers.tick(400)
      assert.equal(s.caught, count)
      assert.equal(results[0].result, count === goal ? 'win' : 'timeout')
      assert.ok(results[0].coins >= Math.floor(count / 4))
    })
  }
}

test('risk and delta show only actual losses at zero, at the protected floor and on the last row', (t) => {
  const { s, land, results } = round(t, true)
  for (const delta of [1, 0, 1, 1]) {
    land(s.rows[0].lane)
    assert.equal(s.delta, delta)
  }
  for (const delta of [-1, -1, 0]) {
    assert.equal(s.risk, delta < 0)
    land(s.rows[0].snow[0])
    assert.equal(s.delta, delta)
  }
  assert.equal(s.earned, 1)
  while (s.rows.length > 1) land(s.rows[0].lane)
  assert.equal(s.risk, true)
  const earned = s.earned
  land(s.rows[0].snow[0])
  assert.equal(s.delta, -1)
  assert.equal(s.risk, false)
  assert.equal(s.earned, earned - 1)
  t.mock.timers.tick(400)
  assert.deepEqual(results, [{ result: 'win', coins: earned - 1 }])
})

test('missed gifts count toward the finish but missing a shield does not', (t) => {
  const { s, land } = round(t, true)
  assert.equal(s.giftsLeft, 44)
  for (let i = 0; i < 5; i++) land()
  assert.equal(s.caught, 0)
  assert.equal(s.giftsLeft, 39)
  assert.equal(s.rows[0].kind, 'shield')
  land()
  assert.equal(s.giftsLeft, 39)
  land()
  assert.equal(s.giftsLeft, 38)
  while (s.rows.length) land()
  assert.equal(s.giftsLeft, 0)
  assert.equal(s.caught, 0)
})

test('snow before the first gift cannot imply a negative balance', (t) => {
  const { s, land } = round(t)
  land()
  land()
  assert.equal(s.risk, false)
  land(s.rows[0].snow[0])
  assert.equal(s.earned, 0)
  assert.equal(s.delta, 0)
  assert.equal(s.event, 'snow')
})

test('a last-row move sent at visual contact arrives before the cutoff at 200 ms RTT', (t) => {
  const { g, s, land, start, results } = round(t, true)
  while (s.rows.length > 1) land(s.rows[0].lane)
  const { at, lane } = s.rows[0]
  const visual = start + at - catchLead({ latency: 100 })
  t.mock.timers.tick(visual + 100 - Date.now())
  g.move(lane, s.ack + 1)
  t.mock.timers.tick(16)
  assert.equal(s.caught, 44)
  assert.equal(s.delta, 0)
  assert.equal(s.earned, 32)
  assert.equal(s.rows.length, 0)
  t.mock.timers.tick(400)
  assert.deepEqual(results, [{ result: 'win', coins: 32 }])
})

for (const latency of [10, 150]) {
  test(
    'contact at ' + latency * 2 + ' ms RTT catches the current gift before steering for the next',
    (t) => {
      const { g, s, start } = round(t)
      const [first, second] = s.rows
      const lead = catchLead({ latency, received: 500, remaining: 900, end: 1000 })
      const contact = start + first.at - lead
      t.mock.timers.tick(contact + latency - Date.now())
      g.move(first.lane, 1)
      // Move again 40 ms after visual contact. On fast connections the old
      // fixed 115 ms lead could move the sled away before the first landing.
      t.mock.timers.tick(40)
      g.move(second.lane, 2)
      assert.equal(s.caught, 1)
      assert.equal(s.landed, first.lane)
      assert.equal(s.lane, second.lane)
    },
  )
}

test('contact can also use the synchronized clock when the first ping is unavailable', () => {
  assert.equal(catchLead({ received: 2020, remaining: 6000, end: 8000 }), 36)
  assert.equal(catchLead({ latency: 0 }), 16)
})

test('drag takeover stops repeats and a late arrow release cannot stop a new hold', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const input = createSledHold()
  let lane = 2
  input.hold('ArrowLeft', () => {
    lane--
    return true
  })
  assert.equal(lane, 1)
  input.stop()
  lane = 2
  t.mock.timers.tick(200)
  assert.equal(lane, 2)
  input.hold(12, () => {
    lane++
    return true
  })
  input.stop('ArrowLeft')
  t.mock.timers.tick(170)
  assert.equal(lane, 4)
  input.stop(12)
})

test('a second thumb takes over immediately and releasing the first does not stop it', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const input = createSledHold()
  let lane = 2
  input.hold(12, () => {
    lane--
    return true
  })
  assert.equal(lane, 1)
  t.mock.timers.tick(120)
  input.hold(13, () => {
    lane++
    return true
  })
  assert.equal(lane, 2)
  input.stop(12)
  t.mock.timers.tick(169)
  assert.equal(lane, 2)
  t.mock.timers.tick(1)
  assert.equal(lane, 3)
  t.mock.timers.tick(115)
  assert.equal(lane, 4)
  input.stop(13)
  t.mock.timers.tick(500)
  assert.equal(lane, 4)
})
