import { randomInt } from 'node:crypto'
import { rulesFor } from '../shared/arcade.mjs'
import { groups } from './match-fill.mjs'
import { MATCH_DELAY } from '../shared/match-input.mjs'

const width = 6
const size = width * width
const bonusSize = 6
const nextTile = () => randomInt(4)
const newBoard = (random) => Array.from({ length: size }, () => random(4))

export function collapse(board, cells, draw = nextTile) {
  const next = board.slice()
  const fall = Array(size).fill(0)
  for (const cell of cells) next[cell] = null
  for (let x = 0; x < width; x++) {
    let dst = size - width + x
    for (let i = dst; i >= 0; i -= width) {
      if (next[i] === null) continue
      fall[dst] = (dst - i) / width
      next[dst] = next[i]
      dst -= width
    }
    const distance = Math.floor(dst / width) + 1
    for (; dst >= 0; dst -= width) {
      next[dst] = draw()
      fall[dst] = distance
    }
  }
  return { board: next, fall }
}

export function prepare(board, previous, random = randomInt) {
  let choices = groups(board, width)
  const reset = !choices.length
  if (reset) {
    // A guaranteed legal move even if the random replacement is also stuck.
    board = newBoard(random)
    if (!groups(board, width).length) board[0] = board[1] = board[2]
    choices = groups(board, width)
  }
  const available = [...new Set(choices.map(([i]) => board[i]))]
  const targets = available.length > 1 ? available.filter((v) => v !== previous) : available
  return { board, choices, reset, bonus: targets[random(targets.length)] }
}

function multiplier(state, cells) {
  return state.allBonus || state.board[cells[0]] === state.bonus ? 2 : 1
}

function refill(state, cells, random) {
  const { board, fall } = collapse(state.board, cells, () => random(4))
  return { ...prepare(board, state.bonus, random), fall, allBonus: cells.length >= bonusSize }
}

function canWin(start, advance, goal, moves, preferBonus) {
  let state = start
  let score = 0
  for (let turn = 1; turn <= moves; turn++) {
    const value = (cells) => cells.length * multiplier(state, cells)
    const cells = preferBonus
      ? state.choices.find(([i]) => state.board[i] === state.bonus)
      : state.choices.reduce((a, b) => (value(b) > value(a) ? b : a))
    score += value(cells)
    // Every future board, even a free replacement, offers a doubled triple.
    if (score + 6 * (moves - turn) >= goal) return true
    if (turn < moves) state = advance(state, cells, turn)
  }
  return false
}

function medalDeal(goal, moves, random) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const start = prepare(newBoard(random), undefined, random)
    // Replay the same private draws for both strategies and the player. A
    // different move consumes its own number of draws without shifting later
    // turns. 12 is divisible by every possible bound (1–4), including bonuses.
    const turns = []
    function advance(state, cells, turn) {
      const draws = (turns[turn] ??= [])
      let index = 0
      return refill(state, cells, (bound) => (draws[index++] ??= random(12)) % bound)
    }
    if (canWin(start, advance, goal, moves, false) || canWin(start, advance, goal, moves, true))
      return { start, advance }
  }

  // Bounded fallback: the first 15 connected tiles pay at least 30 points.
  const board = newBoard(random)
  board.fill(board[0], 0, Math.ceil((goal - 6 * (moves - 1)) / 2))
  const start = prepare(board, undefined, random)
  start.bonus = board[0]
  return { start }
}

export function match(g, { send, finish, random = randomInt }) {
  const { seconds, goal, moves, max } = rulesFor('match', g.medal)
  const { start, advance } = g.medal
    ? medalDeal(goal, moves, random)
    : { start: prepare(newBoard(random), undefined, random) }
  const s = (g.state = {
    ...start,
    turn: 0,
    score: 0,
    goal,
    moves,
    bonusSize,
    allBonus: false,
    largest: 0,
  })
  let last = -Infinity
  let done = false
  function end(result) {
    if (done) return
    done = true
    s.allBonus = false
    finish(g, result, result === 'win' ? max : Math.min(24, Math.floor(s.score / 3)))
  }
  g.deadline = Date.now() + seconds * 1000
  g.timer = setTimeout(() => end('timeout'), seconds * 1000)
  g.move = (cell, turn) => {
    const now = Date.now()
    if (done || now >= g.deadline || turn !== s.turn || now - last < MATCH_DELAY) return
    const cells = s.choices.find((group) => group.includes(cell))
    if (!cells) return
    last = now
    // Score with the current request first. A large group can renew the next
    // turn's wildcard, but it never stacks with the regular multiplier.
    s.multiplier = multiplier(s, cells)
    s.gain = cells.length * s.multiplier
    s.largest = Math.max(s.largest, cells.length)
    s.score += s.gain
    s.turn++
    if (s.score >= s.goal) return end('win')
    if (s.turn >= s.moves) return end('loss')
    Object.assign(s, advance ? advance(s, cells, s.turn) : refill(s, cells, random))
    send(g)
  }
  send(g)
}
