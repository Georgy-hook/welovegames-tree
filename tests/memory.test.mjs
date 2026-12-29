import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { memory } from '../server/memory.mjs'
import { canRequestMemoryHint, createMemoryInput, HINT } from '../shared/memory.mjs'

function round(t, { legacy = false, medal = false } = {}) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 })
  // Keep the shuffle at identity so both perfect play and mistakes are reproducible.
  t.mock.method(crypto, 'randomInt', (max) => max - 1)
  const g = legacy ? {} : { request: 73, medal }
  const results = []
  const frames = []
  memory(g, {
    send: ({ state }) => frames.push(structuredClone(state)),
    finish: (_, result, coins) => results.push({ result, coins }),
  })
  const tick = (ms) => t.mock.timers.tick(ms)
  function pick(i, j) {
    const turn = g.state.turn
    g.move(i, turn)
    g.move(j, turn)
    tick(90)
  }
  return { g, s: g.state, results, frames, tick, pick }
}

test('Memory validates turns, duplicates and two rapid taps after a successful match', (t) => {
  const { g, s, frames, tick, pick } = round(t)
  for (const i of [-1, 16, 99, '0', 0.5, null, NaN]) g.move(i, 0)
  for (const turn of [undefined, null, '0', 1, -1]) g.move(0, turn)
  assert.equal(frames.length, 1)
  assert.deepEqual(s.cards, Array(16).fill(0))
  pick(0, 8)
  g.move(2, 0)
  g.move(1, 1)
  g.move(1, 1)
  g.move(9, 1)
  g.move(2, 1)
  tick(89)
  assert.equal(s.first, 1)
  assert.equal(s.cards.filter(Boolean).length, 3)
  tick(1)
  assert.equal(s.cards[2], 0)
  assert.equal(s.tries, 2)
  assert.equal(s.pairs, 2)
  assert.equal(s.streak, 2)
  assert.equal(s.hintReady, true)
})

test('Memory banks one hint through a miss and never reveals unrelated cards', (t) => {
  const { g, s, pick, tick, frames } = round(t)
  pick(1, 9)
  g.move(2, 1)
  g.move(16, 1)
  assert.equal(s.hint, null)
  g.move(10, 1)
  tick(90)
  g.move(16, 2)
  assert.equal(s.hintReady, true)
  assert.equal(s.hint, null)
  g.move(3, 2)
  g.move(4, 2)
  g.move(16, 2)
  tick(90)
  assert.equal(s.blocked, true)
  assert.equal(s.streak, 0)
  assert.equal(s.bestStreak, 2)
  g.move(8, 3)
  g.move(16, 3)
  tick(560)
  assert.equal(s.first, null)
  assert.equal(s.hintReady, true)
  g.move(8, 3)
  g.move(16, 2)
  assert.equal(s.hint, null)
  g.move(16, 3)
  assert.equal(s.hint, 0)
  assert.equal(s.hintUsed, true)
  assert.equal(s.hintReady, false)
  assert.equal(s.cards.filter(Boolean).length, 5)
  assert.equal(s.tries, 3)
  const count = frames.length
  g.move(16, 3)
  assert.equal(frames.length, count)
  g.move(s.hint, 3)
  tick(90)
  assert.equal(s.hint, null)
  assert.equal(s.pairs, 3)
  pick(3, 11)
  assert.equal(s.streak, 2)
  assert.equal(s.hintReady, false)
})

test('Memory honors an on-time last tap without delaying the win past 60 seconds', (t) => {
  const { g, s, pick, tick, results } = round(t)
  for (let i = 0; i < 7; i++) pick(i, i + 8)
  tick(g.deadline - Date.now() - 1)
  g.move(7, 7)
  g.move(15, 7)
  assert.equal(s.bestStreak, 8)
  tick(1000)
  g.move(7, 8)
  assert.deepEqual(results, [{ result: 'win', coins: 30 }])
})

test('Memory expires during a mismatch once, without a late board update', (t) => {
  const { g, frames, results, tick, pick } = round(t)
  pick(1, 9)
  tick(g.deadline - Date.now() - 200)
  pick(2, 3)
  const count = frames.length
  tick(110)
  assert.deepEqual(results, [{ result: 'timeout', coins: 2 }])
  g.move(4, 2)
  tick(1000)
  assert.equal(frames.length, count)
  assert.equal(results.length, 1)
})

test('Memory rejects a move at the deadline even before the expiration callback runs', (t) => {
  const { g, s, results } = round(t)
  g.move(0, 0)
  t.mock.timers.setTime(g.deadline)
  g.move(8, 0)
  assert.equal(s.tries, 0)
  assert.deepEqual(results, [{ result: 'timeout', coins: 0 }])
})

test('Memory retains unnumbered legacy card moves, without unnumbered bonus commands', (t) => {
  const { g, s, tick } = round(t, { legacy: true })
  for (let i = 0; i < 2; i++) {
    g.move(i)
    g.move(i + 8)
    tick(90)
  }
  g.move(2)
  g.move(16)
  assert.equal(s.hintReady, true)
  assert.equal(s.hint, null)
})

function misses(game, count) {
  for (let i = 0; i < count; i++) {
    game.pick(0, 1)
    game.tick(560)
  }
}

test('Memory medal awards a win on the last move made just before the deadline', (t) => {
  const game = round(t, { medal: true })
  const { g, s, pick, tick, results } = game
  assert.equal(g.deadline - Date.now(), 38_000)
  assert.equal(s.moves, 15)
  misses(game, 7)
  for (let i = 0; i < 7; i++) pick(i, i + 8)
  tick(g.deadline - Date.now() - 1)
  g.move(7, 14)
  g.move(16, 14)
  assert.equal(s.tries, 14)
  g.move(15, 14)
  assert.equal(s.tries, 15)
  tick(1000)
  assert.deepEqual(results, [{ result: 'win', coins: 30 }])
})

test('Memory medal counts the last successful pair toward partial rewards', (t) => {
  const game = round(t, { medal: true })
  misses(game, 14)
  game.pick(1, 9)
  game.pick(2, 10)
  game.tick(40_000)
  assert.equal(game.s.tries, 15)
  assert.deepEqual(game.results, [{ result: 'loss', coins: 2 }])
})

test('Memory medal ends on a final miss without scheduling another reveal', (t) => {
  const game = round(t, { medal: true })
  misses(game, 14)
  game.pick(0, 1)
  assert.deepEqual(game.results, [{ result: 'loss', coins: 0 }])
  const sent = game.frames.length
  game.tick(40_000)
  assert.equal(game.frames.length, sent)
  assert.equal(game.results.length, 1)
})

test('Memory still counts an accepted second tap when the timer callback runs late', (t) => {
  const { g, s, tick, results } = round(t, { medal: true })
  tick(g.deadline - Date.now() - 100)
  g.move(8, 0)
  g.move(0, 0)
  t.mock.timers.setTime(g.deadline)
  g.move(1, 1)
  tick(1000)
  assert.equal(s.tries, 1)
  assert.equal(s.cards[1], 0)
  assert.deepEqual(results, [{ result: 'timeout', coins: 2 }])
})

test('Memory classic keeps its full minute and unlimited moves', (t) => {
  const game = round(t)
  assert.equal(game.g.deadline - Date.now(), 60_000)
  misses(game, 16)
  game.pick(1, 9)
  assert.equal(game.s.tries, 17)
  assert.deepEqual(game.results, [])
  game.tick(60_000)
  assert.deepEqual(game.results, [{ result: 'timeout', coins: 2 }])
})

// Drive the actual server with the token from the last rendered frame. Tests
// release the frames manually to exercise transport delay and batched commits.
function client(game) {
  const { g, frames } = game
  const sent = []
  const pending = []
  let buffering, seen
  const input = createMemoryInput((cells, ready, _buffered, visited) => {
    pending.push(cells)
    buffering = ready
    seen = visited
  }, Date.now)
  function show(frame = frames.at(-1), extra) {
    input.sync({ ...frame, id: 'memory', end: g.deadline, ...extra }, (i) => {
      sent.push([i, frame.turn])
      g.move(i, frame.turn)
    })
  }
  show()
  return { ...input, sent, pending, show, canBuffer: () => buffering, seen: () => seen }
}

test('Memory: seen markers remember only confirmed misses and reset between rounds', (t) => {
  const game = round(t)
  const { press, show, seen, suspend } = client(game)
  game.pick(0, 8)
  show()
  for (const i of [1, 15, 2, 10]) press(i)
  assert.equal(seen(), 0)
  game.tick(90)
  show()
  const missed = (1 << 1) | (1 << 15)
  assert.equal(seen(), missed)
  game.tick(560)
  show()
  suspend()
  assert.equal(seen(), missed)
  game.pick(15, 5)
  show()
  assert.equal(seen(), missed | (1 << 5))
  show(game.frames[0], { id: 'new-round' })
  assert.equal(seen(), 0)
})

test('Memory: a medal run has no seen markers', (t) => {
  const game = round(t, { medal: true })
  const { show, seen } = client(game)
  game.pick(1, 2)
  show()
  game.tick(560)
  show()
  assert.equal(seen(), 0)
})

test('Memory: the hint button and H stay in sync through a queued third card', (t) => {
  const game = round(t)
  game.pick(0, 8)
  game.pick(1, 9)
  const { press, pending, show, sent } = client(game)
  const ready = () => canRequestMemoryHint(game.frames.at(-1), pending.at(-1))
  assert.equal(ready(), false)
  press(2)
  assert.equal(ready(), true)
  press(10)
  assert.equal(ready(), false)
  press(3)
  assert.equal(ready(), true)
  show()
  assert.deepEqual(pending.at(-1), [10, 3])
  assert.equal(ready(), true)
  press(HINT)
  assert.equal(ready(), false)
  game.tick(90)
  show()
  show()
  assert.deepEqual(sent, [
    [2, 2],
    [10, 2],
    [3, 3],
    [HINT, 3],
  ])
  assert.equal(game.s.hint, 11)
  assert.equal(ready(), false)
})

test('Memory: a late tap during a visible miss queues only the next first card at 200 ms RTT', (t) => {
  const { tick, s, ...game } = round(t, { medal: true })
  const { press, sent, pending, show, canBuffer } = client(game)
  for (const i of [0, 1, 2, 10]) press(i)
  tick(90)
  tick(200)
  const miss = game.frames.at(-1)
  show()
  assert.deepEqual(pending.at(-1), [])
  tick(359)
  press(3)
  assert.equal(canBuffer(), false)
  assert.deepEqual(pending.at(-1), [])
  tick(1)
  assert.equal(canBuffer(), true)
  // The actual server has unlocked already. The player still sees the miss.
  assert.equal(s.blocked, false)
  for (const i of [0, 1, HINT, 4, 4, 12]) press(i)
  show(miss)
  assert.equal(canBuffer(), false)
  assert.deepEqual(pending.at(-1), [4])
  assert.equal(sent.length, 2)
  tick(200)
  show()
  press(4)
  assert.deepEqual(sent.slice(2), [[4, 1]])
  assert.equal(s.first, 4)
  assert.equal(s.tries, 1)
  tick(200)
  show()
  assert.deepEqual(pending.at(-1), [])
  press(12)
  assert.equal(s.pairs, 1)
  assert.equal(s.tries, 2)
})

for (const reason of ['hidden', 'stalled', 'replay', 'expired', 'result', 'different turn']) {
  test('Memory: cancels the next first card after a miss when ' + reason, (t) => {
    const game = round(t)
    const { press, sent, pending, show, reset } = client(game)
    game.pick(0, 1)
    show()
    game.tick(400)
    press(2)
    assert.deepEqual(pending.at(-1), [2])
    if (reason === 'hidden') reset()
    game.tick(reason === 'stalled' ? 400 : 160)
    const extra = {
      replay: { id: 'replacement' },
      expired: { end: Date.now() },
      result: { result: 'timeout' },
      'different turn': { turn: 2 },
    }
    show(game.frames.at(-1), extra[reason])
    assert.deepEqual(pending.at(-1), [])
    assert.deepEqual(sent, [])
    assert.equal(game.s.tries, 1)
  })
}

test('Memory: two fast pairs get distinct tokens at 200 ms RTT, even across a delayed first reveal', (t) => {
  const game = round(t)
  const { tick, frames, s } = game
  const { press, sent, pending, show } = client(game)
  press(0)
  press(0)
  tick(120)
  press(8)
  tick(80)
  show(frames[1])
  tick(40)
  press(1)
  press(1)
  assert.deepEqual(sent, [
    [0, 0],
    [8, 0],
  ])
  assert.deepEqual(pending.at(-1), [8, 1])
  tick(80)
  show(frames[2])
  tick(40)
  press(9)
  tick(200)
  show()
  assert.deepEqual(sent, [
    [0, 0],
    [8, 0],
    [1, 1],
    [9, 1],
  ])
  assert.equal(s.pairs, 2)
  assert.deepEqual(pending.at(-1), [])
})

test('Memory: a quick return preserves the sent pair, but only fresh taps follow it', (t) => {
  const game = round(t)
  const { press, sent, show, pending, suspend } = client(game)
  for (const i of [0, 8, 1, 9]) press(i)
  game.tick(100)
  suspend()
  assert.deepEqual(pending.at(-1), [0, 8])
  press(2)
  assert.equal(sent.length, 2)
  game.tick(100)
  show(game.frames[1])
  assert.deepEqual(pending.at(-1), [8, 2])
  game.tick(90)
  show()
  assert.deepEqual(sent, [
    [0, 0],
    [8, 0],
    [2, 1],
  ])
  assert.equal(game.s.first, 2)
})

test('Memory: at most one pair waits for a successful reveal, never across a miss', (t) => {
  const game = round(t)
  const { tick, s } = game
  const { press, sent, show, pending } = client(game)
  for (const i of [0, 8, 1, 2, 3]) press(i)
  assert.deepEqual(pending.at(-1), [0, 8, 1, 2])
  tick(200)
  show()
  press(4)
  press(12)
  tick(200)
  show()
  assert.equal(s.blocked, true)
  assert.deepEqual(pending.at(-1), [])
  press(3)
  tick(560)
  show()
  assert.deepEqual(sent, [
    [0, 0],
    [8, 0],
    [1, 1],
    [2, 1],
  ])
  press(3)
  assert.equal(s.first, 3)
})

test('Memory: H waits for the first reveal and protects the hinted card from premature Enter', (t) => {
  const game = round(t)
  const { pick, tick, s } = game
  pick(1, 9)
  pick(2, 10)
  const { press, sent, pending, show } = client(game)
  press(HINT)
  press(8)
  press(HINT)
  press(HINT)
  press(4)
  assert.deepEqual(sent, [[8, 2]])
  tick(200)
  show()
  press(5)
  press(HINT)
  assert.deepEqual(sent, [
    [8, 2],
    [HINT, 2],
  ])
  assert.deepEqual(pending.at(-1), [HINT])
  tick(200)
  show()
  assert.equal(s.hint, 0)
  assert.deepEqual(pending.at(-1), [])
  press(0)
  assert.equal(s.pairs, 3)
  assert.equal(s.hintUsed, true)
  assert.equal(s.tries, 3)
})

for (const reason of ['hidden', 'stalled', 'replay', 'expired', 'result']) {
  test('Memory: discards the next pair when ' + reason, (t) => {
    const game = round(t)
    const { tick, frames } = game
    const { press, show, sent, reset, pending } = client(game)
    for (const i of [0, 8, 1, 9]) press(i)
    tick(200)
    if (reason === 'hidden') reset()
    if (reason === 'stalled') tick(1800)
    const extra = {
      replay: { id: 'replacement' },
      expired: { end: Date.now() },
      result: { result: 'timeout' },
    }
    show(frames.at(-1), extra[reason])
    assert.deepEqual(pending.at(-1), [])
    assert.deepEqual(sent, [
      [0, 0],
      [8, 0],
    ])
  })
}

test('Memory: a late acknowledgement cannot revive buffered taps before the watchdog runs', (t) => {
  const game = round(t)
  const { press, show, sent } = client(game)
  for (const i of [1, 9, 3, 11]) press(i)
  game.tick(100)
  t.mock.timers.setTime(Date.now() + 1800)
  show()
  assert.deepEqual(sent, [
    [1, 0],
    [9, 0],
  ])
})

test('Memory: a hint requested behind the next card is cancelled when the current pair misses', (t) => {
  const game = round(t)
  game.pick(0, 8)
  game.pick(1, 9)
  const { press, show, sent } = client(game)
  for (const i of [2, 3, 4, HINT]) press(i)
  game.tick(200)
  show()
  game.tick(560)
  show()
  assert.deepEqual(sent, [
    [2, 2],
    [3, 2],
  ])
  assert.equal(game.s.hintReady, true)
})
