import crypto from 'node:crypto'
import { rulesFor } from '../shared/arcade.mjs'
import { MISS_MS } from '../shared/memory.mjs'

export function memory(g, { send, finish, random = crypto.randomInt }) {
  const { seconds, moves, goal, max } = rulesFor('memory', g.medal)
  const deck = Array.from({ length: 16 }, (_, i) => 1 + (i % 8))
  for (let i = deck.length - 1; i > 0; i--) {
    const j = random(i + 1)
    ;[deck[i], deck[j]] = [deck[j], deck[i]]
  }
  const s = (g.state = {
    cards: Array(16).fill(0),
    pairs: 0,
    tries: 0,
    moves,
    turn: 0,
    blocked: false,
    first: null,
    streak: 0,
    bestStreak: 0,
    hintReady: false,
    hintUsed: false,
    hint: null,
  })
  let openedAt
  let queued = null
  let ended = false
  function end(result) {
    if (ended) return
    ended = true
    clearTimeout(g.timer)
    clearTimeout(g.pending)
    finish(g, result, result === 'win' ? max : s.pairs * 2)
  }

  // The animation may be delayed by a busy event loop. Settle the already
  // accepted second tap before applying the deadline, but never accept a new one.
  function expire() {
    if (queued !== null) return revealSecond(queued)
    end('timeout')
  }

  function revealSecond(i) {
    if (ended) return
    clearTimeout(g.pending)
    g.pending = null
    queued = null
    const first = s.first
    s.first = s.hint = null
    s.cards[i] = deck[i]
    s.turn = ++s.tries
    if (deck[first] === deck[i]) {
      s.pairs++
      s.streak++
      s.bestStreak = Math.max(s.streak, s.bestStreak)
      if (s.pairs === goal) return end('win')
    } else s.streak = 0

    if (s.tries === moves) return end('loss')
    if (Date.now() >= g.deadline) return end('timeout')
    if (s.streak === 2 && !s.hintUsed) s.hintReady = true
    if (!s.streak) {
      s.blocked = true
      g.pending = setTimeout(() => {
        g.pending = null
        if (ended || Date.now() >= g.deadline) return end('timeout')
        s.cards[first] = s.cards[i] = 0
        s.blocked = false
        send(g)
      }, MISS_MS)
    }
    send(g)
  }

  g.deadline = Date.now() + seconds * 1000
  g.timer = setTimeout(expire, seconds * 1000)
  g.move = (i, turn) => {
    const now = Date.now()
    if (ended) return
    if (now >= g.deadline) return expire()
    if (s.blocked || g.pending || !Number.isInteger(i)) return
    // Older clients sent neither a request id nor a turn.
    if (turn !== s.turn && !(g.request == null && turn == null)) return
    if (i === 16) {
      if (!s.hintReady || s.first === null || turn !== s.turn) return
      s.hintReady = false
      s.hintUsed = true
      s.hint = deck.findIndex((value, j) => j !== s.first && value === deck[s.first])
      return send(g)
    }
    if (i < 0 || i >= deck.length || s.cards[i]) return
    if (s.first === null) {
      openedAt = now
      s.first = i
      s.cards[i] = deck[i]
      return send(g)
    }
    // Only the second tap waits. A fresh pair can start immediately after a hit.
    // Never push an on-time final tap beyond the deadline for the animation.
    const wait = openedAt + 90 - now
    if (wait > 0 && now + wait < g.deadline) {
      queued = i
      g.pending = setTimeout(() => revealSecond(i), wait)
    } else revealSecond(i)
  }
  send(g)
}
