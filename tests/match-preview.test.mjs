import { test } from 'node:test'
import assert from 'node:assert/strict'
import { groups } from '../shared/match-fill.mjs'
import { matchPlans } from '../shared/match-input.mjs'
import { collapse, prepare } from '../server/match.mjs'

function deal(changes = {}) {
  const board = Array.from({ length: 36 }, (_, i) => 2 + ((i + Math.floor(i / 6)) % 2))
  // The top zero drops three rows to connect with two stationary zeros.
  for (const [row, v] of [0, 1, 1, 1, 0, 0].entries()) board[row * 6] = v
  const g = {
    board,
    bonus: 1,
    allBonus: false,
    score: 0,
    goal: 72,
    bonusSize: 6,
    turn: 0,
    moves: 12,
    ...changes,
  }
  return { ...g, choices: groups(g.board, 6) }
}

test('Match previews connect the original emotes before gravity, then the actual landing sites', () => {
  const g = deal()
  const { cells, hint } = matchPlans(g)
  assert.equal(cells[6], hint)
  assert.equal(cells[12], cells[6])
  assert.equal(cells[18], cells[6])
  assert.equal(cells[0], undefined)
  assert.equal(hint.gain, 6)
  assert.deepEqual(hint.join, { source: [0, 24, 30], landing: [18, 24, 30] })
})

test('Match never promises connections from unknown spawns or unchanged groups', () => {
  const { board } = deal()
  board.fill(0, 0, 18)
  board.fill(1, 18)
  const { cells } = matchPlans(deal({ board }))
  assert.ok(!cells[0].join)
  assert.ok(!cells[35].join)
})

test('Match distinguishes a winning group, wildcard renewal and final-move shortfall', () => {
  const { board } = deal()
  for (let i = 5; i < board.length; i += 6) board[i] = 0
  const g = deal({ board })
  const { cells, hint } = matchPlans(g)
  assert.equal(hint, cells[5], 'same points as the doubled triple but unlocks all ×2')
  assert.equal(hint.unlocks, true)
  assert.equal(hint.gain, 6)
  const final = matchPlans({ ...g, turn: 11, score: 64, allBonus: true })
  assert.equal(final.cells[6].gain, 6, 'wildcard never stacks with the regular bonus')
  assert.equal(final.cells[6].win, false)
  assert.equal(final.cells[6].join, null)
  assert.equal(final.hint, final.cells[5])
  assert.equal(final.hint.gain, 12)
  assert.equal(final.hint.win, true)
  assert.equal(final.hint.unlocks, false)
  const earlyWin = matchPlans({ ...g, score: 66 })
  assert.equal(earlyWin.hint.win, true)
  assert.equal(earlyWin.hint.unlocks, false)
  assert.equal(earlyWin.cells[6].join, null)
})

test('Match recommendations on different refills only rely on the current board', () => {
  let seed = 193
  const random = (bound) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return Math.floor((seed / 2 ** 32) * bound)
  }
  let checked = 0
  for (let n = 0; n < 300; n++) {
    const board = Array.from({ length: 36 }, () => random(4))
    const g = deal({ board, bonus: random(4), allBonus: n % 2 === 0 })
    const original = structuredClone(g)
    const { cells, hint } = matchPlans(g)
    assert.deepEqual(g, original)
    for (const group of g.choices) {
      const { join, gain } = cells[group[0]]
      assert.ok(hint.gain >= gain)
      if (!join) continue
      checked++
      const { source, landing } = join
      assert.ok(source.length >= 3)
      assert.equal(source.length, landing.length)
      assert.equal(
        source.some((cell) => group.includes(cell)),
        false,
      )
      assert.equal(
        g.choices.some((prior) => source.every((cell) => prior.includes(cell))),
        false,
      )
      for (const draw of [() => 0, () => 3, () => random(4)]) {
        const next = collapse(board, group, draw)
        const ready = prepare(next.board, g.bonus, random)
        assert.equal(ready.reset, false)
        assert.ok(ready.choices.some((choice) => landing.every((cell) => choice.includes(cell))))
        assert.deepEqual(
          landing.map((i) => i - 6 * next.fall[i]),
          source,
        )
      }
    }
  }
  assert.ok(checked > 200)
})
