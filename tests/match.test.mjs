import { test } from 'node:test'
import assert from 'node:assert/strict'
import { groups } from '../server/match-fill.mjs'
import { collapse, match, prepare } from '../server/match.mjs'

test('Match joins bent groups but excludes diagonals, pairs and row wrap', () => {
  const board = [0, 1, 2, 3, 1, 0, 3, 3, 1, 0, 3, 0, 0, 1, 2, 0]
  assert.deepEqual(
    groups(board, 4).map((g) => g.sort((a, b) => a - b)),
    [[3, 6, 7, 10]],
  )
  assert.equal(groups(Array(36).fill(0), 6)[0].length, 36)
})

test('Match drops tiles within their own columns and refills empty columns', () => {
  const board = Array.from({ length: 36 }, (_, i) => i)
  const { board: next, fall } = collapse(board, [0, 6, 12, 18, 24, 30, 7, 25], () => -1)
  assert.deepEqual(
    next.filter((_, i) => i % 6 === 0),
    Array(6).fill(-1),
  )
  assert.deepEqual(
    next.filter((_, i) => i % 6 === 1),
    [-1, -1, 1, 13, 19, 31],
  )
  assert.deepEqual(
    fall.filter((_, i) => i % 6 === 1),
    [2, 2, 2, 1, 1, 0],
  )
  assert.deepEqual(
    next.filter((_, i) => i % 6 > 1),
    board.filter((_, i) => i % 6 > 1),
  )
})

test('Match replaces a stuck board and chooses an available new request', () => {
  const stuck = Array.from({ length: 36 }, (_, i) => (Math.floor(i / 6) + i) % 2)
  const deal = prepare(stuck)
  assert.equal(deal.reset, true)
  assert.ok(deal.choices.some(([i]) => deal.board[i] === deal.bonus))
  assert.equal(prepare(Array(18).fill(0).concat(Array(18).fill(1)), 0).bonus, 1)
})

function game(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 })
  const results = []
  const g = {}
  match(g, {
    send() {},
    finish(g, result, coins) {
      clearTimeout(g.timer)
      results.push({ result, coins })
    },
  })
  return { g, s: g.state, results, tick: (ms) => t.mock.timers.tick(ms) }
}

test('Match rejects invalid, duplicate, stale and too fast moves, then pays once on timeout', (t) => {
  const { g, s, results, tick } = game(t)
  Object.assign(s, prepare([0, 0, 0, ...Array(32).fill(1), 2], 1))
  for (const cell of [-1, 35, 36, NaN, '0']) g.move(cell, 0)
  g.move(0)
  assert.equal(s.turn, 0)
  g.move(1, 0)
  assert.equal(s.score, 6)
  g.move(s.choices[0][0], 1)
  tick(500)
  g.move(s.choices[0][0], 0)
  assert.equal(s.turn, 1)
  tick(59_500)
  g.move(s.choices[0][0], 1)
  assert.deepEqual(results, [{ result: 'timeout', coins: 2 }])
})

test('Match can always be won by choosing the bonus emote', (t) => {
  const { g, s, results, tick } = game(t)
  for (let turn = 0; turn < 12 && !results.length; turn++) {
    const cells = s.choices.find(([i]) => s.board[i] === s.bonus)
    assert.ok(cells.length >= 3)
    const score = s.score
    g.move(cells.at(-1), turn)
    assert.equal(s.score, score + cells.length * 2)
    tick(500)
  }
  tick(60_000)
  assert.deepEqual(results, [{ result: 'win', coins: 30 }])
})

test('Match scores non-bonus groups once and pays for partial progress on the last move', (t) => {
  const { g, s, results } = game(t)
  Object.assign(s, prepare([0, 0, 0, ...Array(33).fill(1)], 0), { turn: 11, score: 34 })
  g.move(0, 11)
  assert.equal(s.score, 37)
  assert.deepEqual(results, [{ result: 'loss', coins: 12 }])
})
