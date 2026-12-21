import { randomInt } from 'node:crypto'
import { groups } from './match-fill.mjs'

const width = 6
const size = width * width
const nextTile = () => randomInt(4)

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

export function prepare(board, previous) {
  let choices = groups(board, width)
  const reset = !choices.length
  if (reset) {
    // A guaranteed legal move even if the random replacement is also stuck.
    board = Array.from({ length: size }, nextTile)
    if (!groups(board, width).length) board[0] = board[1] = board[2]
    choices = groups(board, width)
  }
  const available = [...new Set(choices.map(([i]) => board[i]))]
  const targets = available.length > 1 ? available.filter((v) => v !== previous) : available
  return { board, choices, reset, bonus: targets[randomInt(targets.length)] }
}

export function match(g, { send, finish }) {
  const s = (g.state = {
    ...prepare(Array.from({ length: size }, nextTile)),
    turn: 0,
    score: 0,
    goal: 72,
    moves: 12,
  })
  let last = 0
  let done = false
  function end(result) {
    if (done) return
    done = true
    finish(g, result, result === 'win' ? 30 : Math.floor(s.score / 3))
  }
  g.deadline = Date.now() + 60_000
  g.timer = setTimeout(() => end('timeout'), 60_000)
  g.move = (cell, turn) => {
    const now = Date.now()
    if (done || now >= g.deadline || turn !== s.turn || now - last < 220) return
    const cells = s.choices.find((group) => group.includes(cell))
    if (!cells) return
    last = now
    s.gain = cells.length * (s.board[cell] === s.bonus ? 2 : 1)
    s.score += s.gain
    s.turn++
    if (s.score >= s.goal) return end('win')
    if (s.turn >= s.moves) return end('loss')
    const { board, fall } = collapse(s.board, cells)
    Object.assign(s, prepare(board, s.bonus), { fall })
    send(g)
  }
  send(g)
}
