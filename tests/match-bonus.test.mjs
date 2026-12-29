import { test } from 'node:test'
import assert from 'node:assert/strict'
import { match, prepare } from '../server/match.mjs'
import { createMatchInput, matchSelection } from '../shared/match-input.mjs'

function controller(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 })
  const sent = [],
    pending = []
  const input = createMatchInput((cell) => pending.push(cell), Date.now)
  const sync = (turn, id = 1) =>
    input.sync(
      {
        id,
        turn,
        received: Date.now(),
        latency: 5,
        end: 60000,
        choices: [
          [0, 1, 2],
          [6, 7, 8],
        ],
      },
      (cell) => sent.push([turn, cell]),
    )
  sync(0)
  return { ...input, sync, sent, pending, tick: (ms) => t.mock.timers.tick(ms) }
}

test('Match: a new deal does not highlight a group under a stale cursor', () => {
  const hover = { cell: 6, turn: 1 }
  assert.equal(matchSelection(1, null, hover), 6)
  assert.equal(matchSelection(2, null, hover), null)
  assert.equal(matchSelection(2, 0, hover), 0)
})

test('Match: tab switches preserve a sent group but cancel an unsent selection', (t) => {
  const { press, sync, sent, pending, tick, suspend } = controller(t)
  press(0)
  suspend()
  press(6)
  assert.equal(pending.at(-1), 0)
  tick(200)
  sync(1)
  press(6)
  suspend()
  tick(230)
  assert.equal(pending.at(-1), null)
  assert.deepEqual(sent, [[0, 0]])
})

test('Match: a last-second tap waits for the server cooldown even if the frame margin runs out', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 })
  const sent = []
  const input = createMatchInput(() => {}, Date.now)
  const g = { id: 1, end: 1237, latency: 10, choices: [[0, 1, 2]] }
  const send = (i) => sent.push([i, Date.now()])
  input.sync({ ...g, turn: 0, received: Date.now() }, send)
  input.press(0)
  t.mock.timers.tick(20)
  input.sync({ ...g, turn: 1, received: Date.now() }, send)
  input.press(1)
  t.mock.timers.tick(219 - 20)
  assert.deepEqual(sent, [[0, 1000]])
  t.mock.timers.tick(1)
  assert.deepEqual(sent.at(-1), [1, 1220])
  assert.ok(Date.now() + g.latency < g.end)
})

test('Match: early selection is visible through a refill, double taps never spend two turns', (t) => {
  const { press, sync, sent, pending, tick } = controller(t)
  press(4)
  press(0)
  press(1)
  tick(20)
  sync(1)
  tick(90)
  press(0)
  assert.deepEqual(pending, [0, null])
  press(6)
  press(8)
  assert.equal(pending.at(-1), 6)
  tick(131)
  assert.deepEqual(sent, [[0, 0]])
  tick(1)
  assert.deepEqual(sent, [
    [0, 0],
    [1, 6],
  ])
  sync(2)
  assert.equal(pending.at(-1), null)
})

test('Match: hiding or switching rounds discards buffered choices and a stall never resends', (t) => {
  const { press, sync, sent, pending, tick, reset } = controller(t)
  sync(1)
  press(2)
  reset()
  tick(300)
  sync(2)
  press(6)
  sync(0, 2)
  tick(300)
  assert.deepEqual(sent, [])
  press(6)
  tick(1500)
  assert.equal(pending.at(-1), null)
  assert.deepEqual(sent, [[0, 6]])
})

function start(medal, random) {
  const g = { medal }
  const results = []
  match(g, {
    random,
    send() {},
    finish(game, result, coins) {
      clearTimeout(game.timer)
      results.push({ result, coins })
    },
  })
  return { g, results }
}

function round(t, medal = false, random) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 0 })
  const { g, results } = start(medal, random)

  // Two isolated groups: a row of zeros and three ones. Keep actual
  // turn/bonus history while replacing random refills between moves.
  function deal(count, bonus = 1) {
    const board = Array.from({ length: 36 }, (_, i) => 2 + ((i + Math.floor(i / 6)) % 2))
    board.fill(0, 0, count)
    board.fill(1, 33)
    Object.assign(g.state, prepare(board, 1 - bonus))
  }
  return { g, s: g.state, results, deal, tick: (ms) => t.mock.timers.tick(ms) }
}

test('Six unlocks the next move only, with no charge spent on rejected input', (t) => {
  const { g, s, deal, tick } = round(t)
  assert.equal(s.largest, 0)
  deal(5)
  g.move(2, 0)
  assert.equal(s.allBonus, false)
  assert.equal(s.gain, 5)
  tick(220)
  deal(6)
  g.move(5, 1)
  assert.equal(s.gain, 6)
  assert.equal(s.allBonus, true)
  deal(3)
  tick(219)
  g.move(0, 2)
  tick(1)
  g.move(1, 1)
  g.move(12, 2)
  assert.equal(s.turn, 2)
  assert.equal(s.allBonus, true)
  g.move(1, 2)
  assert.equal(s.gain, 6)
  assert.equal(s.multiplier, 2)
  assert.equal(s.allBonus, false)
  tick(220)
  deal(3)
  g.move(0, 3)
  assert.equal(s.gain, 3)
  assert.equal(s.multiplier, 1)
  assert.equal(s.largest, 6)
  assert.equal(s.score, 20)
})

test('A wildcard can be renewed without stacking and can win on the very last move', (t) => {
  const { g, s, deal, tick, results } = round(t)
  Object.assign(s, { turn: 9, score: 40 })
  deal(6)
  g.move(0, 9)
  tick(220)
  deal(7, 0)
  g.move(6, 10)
  assert.equal(s.gain, 14)
  assert.equal(s.allBonus, true)
  tick(220)
  deal(6)
  g.move(0, 11)
  assert.equal(s.score, 72)
  assert.equal(s.allBonus, false)
  assert.equal(s.largest, 7)
  tick(60_000)
  g.move(0, 12)
  assert.deepEqual(results, [{ result: 'win', coins: 30 }])
})

test('A pending wildcard does not add a move, time or coins', (t) => {
  const { g, s, deal, tick, results } = round(t)
  deal(6, 0)
  tick(59_999)
  g.move(0, 0)
  assert.equal(s.allBonus, true)
  tick(1)
  assert.equal(s.allBonus, false)
  assert.deepEqual(results, [{ result: 'timeout', coins: 4 }])
})

test('A medal needs 84 points in 10 moves and can be won on the final millisecond', (t) => {
  const { g, s, deal, tick, results } = round(t, true)
  assert.equal(s.goal, 84)
  assert.equal(s.moves, 10)
  assert.equal(g.deadline, 45_000)
  for (let turn = 0; turn < 9; turn++) {
    deal(4, 0)
    g.move(0, turn)
    tick(220)
  }
  assert.equal(s.score, 72)
  assert.deepEqual(results, [])
  tick(44_999 - Date.now())
  deal(6, 0)
  g.move(0, 9)
  tick(1)
  assert.equal(s.score, 84)
  assert.deepEqual(results, [{ result: 'win', coins: 30 }])
})

test('Medal loss stops on move 10 and limits partial rewards to 24 coins', (t) => {
  const { g, s, deal, tick, results } = round(t, true)
  Object.assign(s, { turn: 9, score: 80 })
  deal(3)
  g.move(0, 9)
  assert.equal(s.score, 83)
  tick(220)
  g.move(0, 10)
  tick(45_000)
  assert.deepEqual(results, [{ result: 'loss', coins: 24 }])
})

test('Medal timeout is enforced even with moves left and a wildcard ready', (t) => {
  const { g, s, deal, tick, results } = round(t, true)
  Object.assign(s, { turn: 8, score: 76 })
  deal(6)
  g.move(0, 8)
  assert.equal(s.allBonus, true)
  tick(45_000)
  g.move(s.choices[0][0], 9)
  assert.equal(s.score, 82)
  assert.deepEqual(results, [{ result: 'timeout', coins: 24 }])
})

test('Medal deals support a real winning line through refills without exposing the draw sequence', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 0 })
  const publicKeys = new Set([
    'board',
    'choices',
    'bonus',
    'reset',
    'bonusSize',
    'allBonus',
    'turn',
    'score',
    'goal',
    'moves',
    'largest',
    'gain',
    'multiplier',
    'picked',
    'fall',
  ])
  let sawReset = false
  function play(seed, bonusFirst) {
    const { g, results } = start(true, (bound) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return Math.floor((seed / 2 ** 32) * bound)
    })
    const s = g.state
    for (let turn = 0; turn < 10 && !results.length; turn++) {
      for (const key of Object.keys(s)) assert.ok(publicKeys.has(key), 'Unexpected state key ' + key)
      sawReset ||= s.reset
      const gain = (cells) => cells.length * (s.allBonus || s.board[cells[0]] === s.bonus ? 2 : 1)
      const group = bonusFirst
        ? s.choices.find(([i]) => s.board[i] === s.bonus)
        : s.choices.slice().sort((a, b) => gain(b) - gain(a))[0]
      g.move(group[0], turn - 1)
      g.move(group.at(-1), turn)
      assert.equal(s.picked, group.at(-1))
      t.mock.timers.tick(220)
    }
    return results[0].result === 'win'
  }
  for (let seed = 1; seed <= 16; seed++) {
    const greedy = play(seed, false)
    const targeted = play(seed, true)
    assert.ok(greedy || targeted, 'No winning strategy for seed ' + seed)
  }
  assert.ok(sawReset)
})

test('Four unwinnable streams of triples trigger a bounded, playable medal fallback', (t) => {
  let tiles = 0
  const { g, s, tick, results } = round(t, true, (bound) => {
    // Each attempt starts with a single triple above a checkerboard.
    // Every simulated refill reproduces exactly that triple.
    if (bound === 12) return 2
    if (bound !== 4) return 0
    const i = tiles++ % 36
    return i < 3 ? 2 : (i + Math.floor(i / 6)) % 2
  })
  assert.equal(tiles, 5 * 36)
  const first = s.choices.find((group) => group.includes(0))
  assert.equal(first.length, 15)
  g.move(first.at(-1), 0)
  assert.equal(s.score, 30)
  for (let turn = 1; turn < 10 && !results.length; turn++) {
    tick(220)
    g.move(s.choices.find(([i]) => s.board[i] === s.bonus)[0], turn)
  }
  assert.deepEqual(results, [{ result: 'win', coins: 30 }])
})
