import { randomInt } from 'node:crypto'
import { rulesFor } from '../shared/arcade.mjs'
import { affects, HINT, RESTORE } from '../shared/lights.mjs'

function popcount(bits) {
  let count = 0
  for (; bits; bits &= bits - 1) count++
  return count
}

// A bit marks a dark lamp. Every toggle is reversible, so breadth-first search
// from zero gives exact distances and a useful first move for every reachable
// board. Only 512 + 4096 states, once per process; no solver in the input loop.
function solve(size) {
  const count = size * size
  const masks = Array.from({ length: count }, (_, i) => {
    let mask = 0
    for (let j = 0; j < count; j++) if (affects(size, i, j)) mask |= 1 << j
    return mask
  })
  const distance = new Int8Array(1 << count).fill(-1)
  const hint = new Uint8Array(1 << count)
  const boards = [0]
  distance[0] = 0
  for (const board of boards) {
    for (const [i, mask] of masks.entries()) {
      const next = board ^ mask
      if (distance[next] === -1) {
        distance[next] = distance[board] + 1
        hint[next] = i
        boards.push(next)
      } else if (
        distance[next] === distance[board] + 1 &&
        popcount(board) < popcount(next ^ masks[hint[next]])
      ) {
        // Among equally short solutions, prefer lighting more lamps immediately.
        hint[next] = i
      }
    }
  }
  return { size, masks, distance, hint, boards }
}

const small = solve(3)
const large = solve(4)
function level(table, steps, minDark, maxDark, openings = null) {
  const pool = table.boards.filter(
    (b) =>
      table.distance[b] === steps &&
      popcount(b) >= minDark &&
      popcount(b) <= maxDark &&
      (steps !== 2 || (b & table.masks[table.hint[b]]) === table.masks[table.hint[b]]) &&
      (openings === null ||
        table.masks.filter((m) => table.distance[b ^ m] < steps).length === openings),
  )
  return { ...table, pool, steps }
}

// The opening board shows two non-overlapping crosses. Later levels require
// overlapping toggles, including moves that can temporarily darken more lamps.
const regular = [level(small, 2, 6, 7), level(small, 3, 3, 6), level(large, 5, 6, 10)]
// A 4×4 board six taps from the goal has 14–16 valid first steps. Avoid
// automatic progress on every opening, keeping 88 finals and 350 middle boards.
const challenge = [regular[1], level(large, 4, 5, 11, 8), level(large, 6, 5, 11, 14)]

export function lights(g, { send, finish }) {
  const { seconds, max } = rulesFor('lights', g.medal)
  const levels = g.medal ? challenge : regular
  const total = levels.reduce((sum, level) => sum + level.steps, 0)
  const s = (g.state = {
    turn: 0,
    taps: 0,
    cleared: 0,
    streak: 0,
    bestStreak: 0,
    hint: null,
    hintAt: null,
    action: null,
    charged: false,
    closer: false,
    blocked: false,
  })
  let table, board, best
  let points = 0
  let savedHint = false
  let done = false
  let lastTap = -Infinity

  function refresh() {
    s.lamps = table.masks.map((_, i) => !(board & (1 << i)))
    s.distance = table.distance[board]
    s.canRestore = s.distance > table.distance[best]
  }

  function startLevel() {
    table = levels[s.cleared]
    board = best = table.pool[randomInt(table.pool.length)]
    s.level = s.cleared + 1
    s.size = table.size
    if (g.medal) s.hintsLeft = 1 + Number(savedHint)
    s.blocked = s.closer = s.charged = false
    s.action = null
    refresh()
    send(g)
  }

  function end(result) {
    if (done) return
    done = true
    clearTimeout(g.pending)
    clearTimeout(g.timer)
    finish(g, result, Math.floor((max * points) / total))
  }

  function complete() {
    s.cleared++
    s.action = 'clear'
    if (s.cleared === levels.length) return end('win')
    s.blocked = true
    g.pending = setTimeout(() => {
      g.pending = null
      if (Date.now() >= g.deadline) return end('timeout')
      s.turn++
      startLevel()
    }, 520)
    send(g)
  }

  const duration = seconds * 1000
  g.deadline = Date.now() + duration
  g.timer = setTimeout(() => end('timeout'), duration)
  g.move = (i, turn) => {
    const now = Date.now()
    if (done || s.blocked || now >= g.deadline || turn !== s.turn || !Number.isInteger(i)) return
    if (i === HINT) {
      if (s.hint !== null) return
      if (g.medal) {
        if (!s.hintsLeft) return
        // Use the level hint before spending the bonus that carries over.
        if (--s.hintsLeft === 0) savedHint = false
      } else {
        if (s.hintAt !== null && g.deadline - now > s.hintAt) return
        // Remaining time at recharge, in the same clock as the round countdown.
        s.hintAt = g.deadline - now - 8000
      }
      s.hint = table.hint[board]
      s.action = 'hint'
      s.closer = s.charged = false
    } else if (i === RESTORE) {
      if (!s.canRestore) return
      board = best
      s.hint = null
      s.streak = 0
      s.action = 'restore'
      s.closer = s.charged = false
      refresh()
    } else {
      if (i < 0 || i >= table.masks.length || now - lastTap < 85) return
      lastTap = now
      board ^= table.masks[i]
      s.hint = null
      s.taps++
      s.action = 'tap'
      s.closer = table.distance[board] < s.distance
      s.streak = s.closer ? s.streak + 1 : 0
      if (g.medal) {
        s.charged = s.streak === 3 && s.bestStreak < 3
        if (s.charged) {
          savedHint = true
          s.hintsLeft++
        }
      } else {
        s.charged = s.streak > 0 && s.streak % 3 === 0
        if (s.charged) s.hintAt = null
      }
      s.bestStreak = Math.max(s.streak, s.bestStreak)
      // Only a new shortest distance pays. Repeating moves cannot farm points.
      if (table.distance[board] < table.distance[best]) {
        best = board
        points++
      }
      refresh()
    }
    s.turn++
    if (!board) return complete()
    send(g)
  }
  startLevel()
}
