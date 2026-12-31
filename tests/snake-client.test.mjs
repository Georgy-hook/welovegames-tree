import { test } from 'node:test'
import assert from 'node:assert/strict'
import { playSnake } from '../src/games/snakeClient.js'
import { snakeSimulation } from '../shared/snakeRound.mjs'
import { commitDelay } from '../shared/snake.mjs'

function game(t, medal = false) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 12345 })
  const frames = []
  const receipts = []
  const initial = { kind: 'snake', medal, snakeSeed: 0, id: 'a', request: 9 }
  const client = playSnake(
    initial,
    Date.now(),
    (s) => frames.push(s),
    (turns, elapsed) => receipts.push({ turns, elapsed }),
    Date,
  )
  return { client, frames, receipts, tick: (ms) => t.mock.timers.tick(ms) }
}

test('local steering keeps earlier snapshots intact and never sends an abandoned round', (t) => {
  const { client, frames, receipts, tick } = game(t)
  client.turn(0, { seq: 1, tick: 1 })
  client.turn(1, { seq: 2, tick: 2 })
  tick(2000 + commitDelay)
  assert.equal(frames[0].body[0], 65)
  assert.deepEqual(frames[0].queued, [1])
  const initial = structuredClone(frames[0])
  tick(frames[0].interval)
  assert.equal(frames[1].body[0], 66)
  assert.deepEqual(frames[0], initial)
  client.stop()
  client.turn(2, { seq: 3, tick: 3 })
  tick(100000)
  assert.equal(frames.length, 2)
  assert.deepEqual(receipts, [])
})

for (const medal of [false, true]) {
  test('a suspended tab catches up without stale frames or resubmission, medal=' + medal, (t) => {
    const { client, frames, receipts, tick } = game(t, medal)
    const sim = snakeSimulation(medal, 0)
    assert.equal(client.end, Date.now() + sim.duration)
    tick(5000)
    sim.advance(5000)
    assert.equal(frames.length, 1)
    assert.deepEqual(frames[0].body, sim.state.body)
    tick(sim.duration)
    client.turn(0, { seq: 1, tick: 1 })
    tick(5000)
    assert.deepEqual(receipts, [{ turns: [], elapsed: sim.duration }])
    assert.equal(frames.length, 1)
  })
}

test('a same-ms pair of turns reproduces the exact local crash on replay', (t) => {
  const { client, frames, receipts, tick } = game(t)
  client.turn(0, { seq: 1, tick: 1 })
  client.turn(3, { seq: 2, tick: 2 })
  tick(2000 + commitDelay + 295)
  client.turn(2, { seq: 3, tick: 3 })
  tick(1000)
  assert.equal(receipts.length, 1)
  const { turns, elapsed } = receipts[0]
  assert.equal(turns.length, 3)
  assert.equal(turns[0][0], turns[1][0])
  const sim = snakeSimulation(false, 0)
  for (const [at, dir, seq, step] of turns) {
    sim.advance(at)
    sim.move(dir, { seq, tick: step })
  }
  sim.advance(elapsed)
  assert.equal(sim.result, 'crash')
  assert.equal(sim.time, elapsed)
  assert.equal(frames.at(-1).tick, 2)
})
