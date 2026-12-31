import { test } from 'node:test'
import assert from 'node:assert/strict'
import { snake } from '../server/snake.mjs'
import { snakeSimulation } from '../shared/snakeRound.mjs'
import { commitDelay } from '../shared/snake.mjs'

// Recorded turns for seed 7, indexed by the last confirmed step. The
// two modes use the same path but have different input timestamps.
const turns = new Map([
  [4, 0],
  [10, 1],
  [14, 0],
  [15, 3],
  [16, 0],
  [19, 1],
  [28, 2],
  [35, 1],
  [37, 2],
  [39, 3],
  [49, 2],
  [53, 1],
  [58, 2],
  [63, 1],
  [66, 0],
  [72, 3],
])

for (const medal of [false, true]) {
  test('a complete input-only replay matches the live board, medal=' + medal, () => {
    const live = snakeSimulation(medal, 7)
    const log = []
    const snacks = []
    const picked = []
    while (!live.result) {
      const { tick } = live.state
      const dir = turns.get(tick)
      if (dir != null) {
        const token = { tick: tick + 1, seq: log.length + 1 }
        live.advance(live.next - 11)
        live.move(dir, token)
        log.push([live.time, dir, token])
      }
      live.advance(live.next)
      if (live.state.grew) snacks.push(live.state.lastFood)
      if (live.state.picked) picked.push(live.state.picked)
      if (live.state.count >= 9) assert.equal(live.state.power, null)
    }
    assert.deepEqual(snacks, [57, 1, 141, 71, 66, 85, 113, 30, 21, 103])
    assert.deepEqual(picked, ['shield', 'snow', 'leaf'])
    assert.equal(live.result, 'win')
    assert.equal(live.score, 36)
    assert.equal(live.time, medal ? 20485 : 22740)
    const replay = snakeSimulation(medal, 7)
    for (const [ms, dir, token] of JSON.parse(JSON.stringify(log))) {
      replay.advance(ms)
      replay.move(dir, token)
    }
    replay.advance(replay.duration + 1000)
    assert.deepEqual(replay.state, live.state)
    assert.equal(replay.time, live.time)
    assert.equal(replay.result, live.result)
    assert.equal(replay.score, live.score)
    assert.equal(replay.next, Infinity)
    replay.move(0, { tick: replay.state.tick + 1, seq: 450 })
    replay.advance(999999)
    assert.deepEqual(replay.state, live.state)
    assert.equal(replay.time, live.time)
  })

  test('countdown, exact tick boundary and timeout without real timers, medal=' + medal, () => {
    const sim = snakeSimulation(medal, 0)
    assert.equal(sim.result, null)
    assert.equal(sim.score, 0)
    assert.equal(sim.time, 0)
    assert.equal(sim.next, 2000 + commitDelay)
    assert.equal(sim.duration, (medal ? 65000 : 90000) + sim.next)
    sim.advance(sim.next - 1)
    assert.equal(sim.state.tick, 0)
    sim.advance(sim.next)
    const first = sim.time
    for (const stale of [0, -1, NaN, first, first + 0.1, Infinity, '5000']) sim.advance(stale)
    assert.equal(sim.time, first)
    assert.equal(sim.state.tick, 1)
    sim.advance(sim.duration - 1)
    assert.equal(sim.result, null)
    assert.equal(sim.next, sim.duration)
    sim.advance(sim.duration)
    assert.equal(sim.result, 'timeout')
    assert.equal(sim.time, sim.duration)
    assert.equal(sim.next, Infinity)
    assert.equal(sim.score, 0)
  })
}

test('a late straight bite accepts an input through 99ms and settles at 100ms', () => {
  const trapped = () => {
    const sim = snakeSimulation(false, 0xffffffff)
    sim.state.body = [25, 24, 12, 13, 14, 26, 38]
    sim.advance(sim.next)
    assert.equal(sim.next, sim.time + 100)
    assert.equal(sim.state.tick, 0)
    return sim
  }
  const saved = trapped()
  const token = { seq: 1, tick: 1 }
  saved.advance(saved.next - 1)
  saved.move(2, token)
  assert.equal(saved.result, null)
  assert.equal(saved.state.body[0], 37)
  assert.equal(saved.next, saved.time + saved.state.interval)
  saved.advance(saved.next)
  assert.equal(saved.state.tick, 2)
  const tooLate = trapped()
  const due = tooLate.next
  tooLate.advance(due)
  tooLate.move(2, token)
  tooLate.advance(tooLate.duration)
  assert.equal(tooLate.time, due)
  assert.equal(tooLate.result, 'crash')
  assert.equal(tooLate.next, Infinity)
  assert.equal(tooLate.state.tick, 0)
})

test('seeds 0 and 0xffffffff are distinct, stable and independent across concurrent rounds', () => {
  const left = snakeSimulation(false, 0)
  const right = snakeSimulation(false, 0xffffffff)
  const again = snakeSimulation(false, 0)
  for (const sim of [right, left, again]) {
    sim.advance(sim.next + 3 * sim.state.interval)
    sim.move(0, { seq: 1, tick: 5 })
  }
  for (const sim of [left, right, again]) sim.advance(sim.next + sim.state.interval)
  assert.deepEqual(left.state, again.state)
  assert.equal(left.state.food, 31)
  assert.equal(right.state.food, 129)
  assert.equal(left.state.earned, 3)
  assert.equal(left.score, 0)
  left.advance(left.duration)
  assert.equal(left.result, 'timeout')
  assert.equal(left.score, 3)
  assert.equal(again.result, null)
})

test('a queued corner and a crash settle at identical times on the legacy socket clock', (t) => {
  const start = 1_000_000
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: start })
  const legacy = { medal: false }
  const sim = snakeSimulation(false, 0)
  let final
  snake(legacy, {
    send() {},
    finish(_, result, score) {
      final = { result, score, time: Date.now() - start }
    },
  })
  assert.equal(legacy.deadline, start + sim.duration)
  const advance = () => {
    t.mock.timers.tick(sim.next - sim.time)
    sim.advance(sim.next)
    assert.deepEqual(sim.state, legacy.state)
  }
  const move = (dir, seq, tick) => {
    legacy.move(dir, { seq, tick })
    sim.move(dir, { seq, tick })
  }
  move(0, 1, 2)
  move(3, 2, 3)
  advance()
  advance()
  advance()
  move(2, 3, 4)
  advance()
  assert.deepEqual(final, { result: 'crash', score: 0, time: 2000 + commitDelay + 3 * 295 })
  assert.deepEqual(final, { result: sim.result, score: sim.score, time: sim.time })
})
