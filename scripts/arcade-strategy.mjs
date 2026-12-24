// The browser and network tests make decisions from the same public packets.
// No private decks, input hooks, server-side solutions or clock manipulation.
import { affects, HINT, RESTORE } from '../shared/lights.mjs'
import { ahead, col, row, size } from '../shared/snake.mjs'

const axis = (d) => Math.min(Math.abs(d), size - Math.abs(d))
function steer(g, novice) {
  const goal = !novice && g.power && !g.shield ? g.power.cell : g.food
  function cost(dir) {
    const next = ahead(g.body[0], dir)
    if (!novice && g.body.includes(next) && next !== g.body.at(-1)) return Infinity
    return axis(col(next) - col(goal)) + axis(row(next) - row(goal))
  }
  const best = [g.dir, (g.dir + 1) % 4, (g.dir + 3) % 4].reduce((a, b) => (cost(a) <= cost(b) ? a : b))
  if (best !== g.dir) return best
}

// Return one input per actionable snapshot. A newer packet cancels a pending
// reaction, e.g. when the opponent wins while a snowball is still being aimed.
export function choose(g, seat, seen) {
  const novice = seat % 3 === 1
  if (g.kind === 'memory') {
    g.cards.forEach((value, i) => {
      if (value) seen[i] = value
    })
    if (g.blocked) return
    if (g.hint != null) return g.hint
    if (g.first != null && g.hintReady) return 16
    const hidden = g.cards.flatMap((v, i) => (v ? [] : [i]))
    const pair = hidden.find(
      (i) =>
        seen[i] &&
        (g.first != null
          ? seen[i] === g.cards[g.first]
          : hidden.some((j) => i !== j && seen[i] === seen[j])),
    )
    return pair ?? hidden.find((i) => !seen[i]) ?? hidden[0]
  }
  if (g.kind === 'snake') return steer(g, novice)
  if (g.kind === 'snow') {
    if (g.searching || g.target < 0 || g.missed) return
    return (g.turn + seat) % 7 === 0 ? (g.target + 1) % 9 : g.target
  }
  if (g.kind === 'match') {
    const score = (group) => group.length * (g.allBonus || g.board[group[0]] === g.bonus ? 2 : 1)
    return novice ? g.choices[0][0] : g.choices.reduce((a, b) => (score(a) >= score(b) ? a : b))[0]
  }
  if (g.kind === 'lights') {
    if (g.blocked) return
    if (g.hint != null) return g.hint
    if (g.canRestore) return RESTORE
    if (g.medal ? g.hintsLeft > 0 : g.hintAt == null || g.remaining <= g.hintAt) return HINT
    const dark = g.lamps.flatMap((lit, i) => (lit ? [] : [i]))
    return dark[(seat + g.turn) % dark.length]
  }
  const row = g.rows[0]
  if (row && (!novice || row.kind === 'shield' || g.wave % 3)) return row.lane
}

// The ordinary opening deal is exactly two taps from its goal.
// Pick moves outside that pair to exercise undo without solving the board.
export function detours({ lamps, size, distance }) {
  if (size !== 3 || distance !== 2) throw Error('Expected the ordinary first board')
  return lamps.flatMap((_, a) =>
    lamps.some((_, b) =>
      lamps.every((lit, x) => Number(lit) ^ Number(affects(size, a, x)) ^ Number(affects(size, b, x))),
    )
      ? []
      : [a],
  )
}

// Independent shortest route, using only the lit lamps and displayed distance.
export function toggle({ lamps, size, distance }) {
  const mask = lamps.reduce((mask, lit, i) => (lit ? mask : mask | (1 << i)), 0)
  const moves = lamps.map((_, i) =>
    lamps.reduce((m, _, j) => (affects(size, i, j) ? m | (1 << j) : m), 0),
  )
  function search(board, first, depth) {
    if (depth === 0) return !board
    for (let i = first; i <= moves.length - depth; i++)
      if (search(board ^ moves[i], i + 1, depth - 1)) return true
    return false
  }
  const i = moves.findIndex((m, i) => search(mask ^ m, i + 1, distance - 1))
  if (i < 0) throw Error('Unsolvable board')
  return i
}
