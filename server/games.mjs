import { match } from './match.mjs'
import { snake } from './snake.mjs'
import { randomInt, randomUUID } from 'node:crypto'

const LIMIT = 150
const WINDOW = 300_000

// Exactly one active game per player, across all of their tabs.
export function attachGames(io, { player, reward }) {
  const games = new Map()
  const payments = new Map()
  let waiting = null

  function send(g, extra = {}) {
    g.socket.emit('game', {
      id: g.id,
      kind: g.kind,
      request: g.request,
      ...g.state,
      remaining: Math.max(0, g.deadline - Date.now()),
      ...extra,
    })
  }

  function remove(g) {
    clearTimeout(g.timer)
    clearTimeout(g.pending)
    if (waiting === g) waiting = null
    games.delete(g.pid)
  }

  // Keep only one expiration timer per player. Its closure must not retain
  // a completed round, its socket, or the opponent for the next five minutes.
  function remember(pid, entries) {
    clearTimeout(payments.get(pid)?.timer)
    const timer = setTimeout(() => payments.delete(pid), WINDOW)
    timer.unref()
    payments.set(pid, { entries, timer })
  }

  function finish(g, result, score) {
    if (games.get(g.pid) !== g) return
    remove(g)
    const now = Date.now()
    const history = (payments.get(g.pid)?.entries ?? []).filter((p) => p.time > now - WINDOW)
    const balance = LIMIT - history.reduce((n, p) => n + p.amount, 0)
    const coins = Math.min(balance, score)
    if (coins) {
      try {
        reward(g.pid, coins)
      } catch (error) {
        console.error('Game reward failed', error)
        send(g, { result: 'failed', coins: 0 })
        return
      }
      history.push({ time: now, amount: coins })
      remember(g.pid, history)
    }
    send(g, { result, coins, capped: coins < score })
  }

  io.on('connection', (socket) => {
    const pid = socket.data.playerId
    const current = () => {
      const g = games.get(pid)
      if (g?.socket === socket) return g
    }
    function leave(request) {
      const g = current()
      if (!g || (request != null && request !== g.request)) return
      remove(g)
      // A departing opponent is replaced in place, keeping scores and timers.
      g.quit?.()
    }
    socket.on('disconnect', () => leave())
    socket.on('game:leave', leave)
    socket.on('game:start', (kind, request) => {
      if (request != null && !Number.isSafeInteger(request)) return
      if (!['memory', 'snow', 'snake', 'match'].includes(kind)) return
      if (games.has(pid)) {
        const existing = current()
        if (existing && request != null && request === existing.request && kind === existing.kind)
          return send(existing)
        socket.emit('game', { kind, request, result: 'busy', coins: 0 })
        return
      }
      const g = { id: randomUUID(), pid, socket, kind, request, state: {}, deadline: 0 }
      games.set(pid, g)
      if (kind === 'memory') memory(g)
      if (kind === 'match') match(g, { send, finish })
      if (kind === 'snake') snake(g, { send, finish })
      if (kind === 'snow') {
        // A busy event loop can dispatch a new start before the queue timer runs.
        if (waiting && waiting.deadline <= Date.now()) {
          const expired = waiting
          waiting = null
          clearTimeout(expired.timer)
          duel(expired, null)
        }
        if (waiting) {
          const other = waiting
          waiting = null
          clearTimeout(other.timer)
          duel(other, g)
        } else {
          waiting = g
          g.state.searching = true
          g.deadline = Date.now() + 8000
          send(g)
          g.timer = setTimeout(() => {
            waiting = null
            duel(g, null)
          }, 8000)
        }
      }
    })
    socket.on('game:move', (id, move, turn) => {
      const g = current()
      if (g && id === g.id && Number.isInteger(move)) g.move?.(move, turn)
    })
  })

  function memory(g) {
    const deck = Array.from({ length: 16 }, (_, i) => 1 + (i % 8))
    for (let i = 15; i > 0; i--) {
      const j = randomInt(i + 1)
      ;[deck[i], deck[j]] = [deck[j], deck[i]]
    }
    const s = (g.state = { cards: Array(16).fill(0), pairs: 0, tries: 0, turn: 0, blocked: false })
    let first = null
    let last = -Infinity
    g.deadline = Date.now() + 60_000
    const expired = () => finish(g, 'timeout', s.pairs * 2)
    g.timer = setTimeout(expired, 60_000)
    send(g)
    g.move = (i, turn) => {
      const now = Date.now()
      if (s.blocked || g.pending || s.cards[i] !== 0 || now >= g.deadline) return
      if (turn != null && turn !== s.turn) return
      // Two taps can arrive together on mobile. Space them without losing the second.
      const wait = last + 90 - now
      if (wait > 0) {
        if (now + wait < g.deadline) {
          g.pending = setTimeout(() => {
            g.pending = null
            g.move(i, turn)
          }, wait)
        }
        return
      }
      last = now
      s.cards[i] = deck[i]
      if (first === null) first = i
      else {
        s.turn = ++s.tries
        const other = first
        first = null
        if (deck[other] === deck[i]) {
          if (++s.pairs === 8) return finish(g, 'win', 30)
        } else {
          s.blocked = true
          clearTimeout(g.timer)
          g.timer = setTimeout(
            () => {
              const left = g.deadline - Date.now()
              if (left <= 0) return expired()
              s.cards[other] = s.cards[i] = 0
              s.blocked = false
              send(g)
              g.timer = setTimeout(expired, left)
            },
            Math.min(650, g.deadline - now),
          )
        }
      }
      send(g)
    }
  }

  function duel(a, b) {
    const seats = [a, b]
    const scores = [0, 0]
    const names = seats.map((g) => g && player(g.pid).name)
    let turn = 0,
      target = -1,
      winner = null,
      hitCell = -1
    let timer, botTimer, opened
    const attempts = [0, 0]
    const each = (fn) =>
      seats.forEach((g, i) => {
        if (g) fn(g, i)
      })

    function render(done = false) {
      each((g, i) => {
        g.state = {
          rival: seats[1 - i] ? names[1 - i] : null,
          mine: scores[i],
          theirs: scores[1 - i],
          turn,
          target,
          hitCell,
          missed: target >= 0 && attempts[i] === turn,
          hit: winner === null ? null : winner === i,
        }
        if (!done) return send(g)
        const lead = scores[i] - scores[1 - i]
        finish(g, lead === 0 ? 'draw' : lead > 0 ? 'win' : 'loss', scores[i] * 2 + (lead > 0 ? 8 : 0))
      })
    }

    function resolve(i) {
      clearTimeout(timer)
      clearTimeout(botTimer)
      if (i !== null) scores[i]++
      winner = i
      hitCell = i === null ? -1 : target
      target = -1
      render(turn === 12)
      if (turn < 12) timer = setTimeout(pop, randomInt(600, 1100))
    }
    function bot(i) {
      botTimer = setTimeout(() => resolve(Date.now() - opened < 1650 ? i : null), randomInt(500, 1050))
    }
    function pop() {
      turn++
      winner = null
      hitCell = -1
      target = randomInt(9)
      opened = Date.now()
      render()
      timer = setTimeout(() => resolve(null), 1650)
      const empty = seats.indexOf(null)
      if (empty >= 0) bot(empty)
    }
    each((g, i) => {
      g.move = (cell, round) => {
        if (target < 0 || turn !== round || attempts[i] === turn || cell < 0 || cell > 8) return
        const elapsed = Date.now() - opened
        if (elapsed >= 1650) return resolve(null)
        attempts[i] = turn
        if (cell === target && elapsed >= 90) resolve(i)
        else {
          g.state.missed = true
          send(g)
        }
      }
      g.quit = () => {
        seats[i] = null
        if (!seats[1 - i]) {
          clearTimeout(timer)
          clearTimeout(botTimer)
        } else {
          render()
          if (target >= 0 && attempts[i] !== turn) bot(i)
        }
      }
    })
    render()
    timer = setTimeout(pop, 1900)
  }
}
