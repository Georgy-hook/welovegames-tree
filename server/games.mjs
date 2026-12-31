import { match } from './match.mjs'
import { snake } from './snake.mjs'
import { startLocalSnake } from './snakeReceipt.mjs'
import { randomUUID } from 'node:crypto'
import { memory } from './memory.mjs'
import { duel, sampleTransport } from './duel.mjs'
import { lights } from './lights.mjs'
import { catchRun } from './catch.mjs'
import { arcade, kinds, coinLimit, coinWindow, rulesFor } from '../shared/arcade.mjs'

const solo = { memory, snake, match, lights, catch: catchRun }

// Exactly one active game per player, across all of their tabs.
export function attachGames(io, { player, reward, settle, restorePayments, arcadeRandom }) {
  const games = new Map()
  const pages = new Map()
  const payments = new Map()
  // Keep the last public result for its own connection only. A missing
  // final packet must be recoverable without running the settlement twice.
  const finalReplies = new WeakMap()
  let waiting = null

  function send(g, extra = {}) {
    const packet = {
      id: g.id,
      kind: g.kind,
      medal: g.medal,
      request: g.request,
      ...g.state,
      remaining: Math.max(0, g.deadline - Date.now()),
      ...extra,
    }
    if (packet.result && g.request != null) finalReplies.set(g.socket, packet)
    g.socket.emit('game', packet)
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
    // A restart never extends the original deadlines.
    const ms = Math.max(1, entries.at(-1).time + coinWindow - Date.now())
    const timer = setTimeout(() => payments.delete(pid), ms)
    timer.unref()
    payments.set(pid, { entries, timer })
  }

  restorePayments?.(remember)

  function historyFor(pid, now) {
    return (payments.get(pid)?.entries ?? []).filter((p) => p.time > now - coinWindow)
  }

  // Use relative deadlines for older clients and a server timestamp so a
  // delayed snapshot never restarts its original countdown.
  // The client can count down without polling or trusting its wall clock.
  function wallet(history, now) {
    return history.map((p) => [p.time + coinWindow - now, p.amount])
  }

  function finish(g, result, score) {
    if (games.get(g.pid) !== g) return
    remove(g)
    const now = Date.now()
    const history = historyFor(g.pid, now)
    const balance = coinLimit - history.reduce((n, p) => n + p.amount, 0)
    const coins = Math.min(balance, arcade[g.kind].max, score)
    // A duel always has the same targets, timing and scoring in both modes.
    // The medal threshold is personal and never affects the other player.
    const badge =
      g.medal && result === 'win' && (g.kind !== 'snow' || g.state.mine >= rulesFor('snow', true).goal)
    const attempt = result === 'win' && (!g.medal || badge) ? winningMark(g, now) : null
    // historyFor returns a new list. Commit it with the reward, then swap
    // the in-memory list. A failed write cannot use up any allowance.
    if (coins) history.push({ time: now, amount: coins })
    let personal
    try {
      if (settle) {
        if (coins || attempt) personal = settle(g.pid, coins, attempt, history)
      } else if (coins) reward(g.pid, coins)
    } catch (error) {
      console.error('Game reward failed', error)
      send(g, { result: 'failed', coins: 0 })
      return
    }
    if (coins) {
      remember(g.pid, history)
      g.socket.to?.(g.pid).emit('game:wallet', wallet(history, now), now)
    }
    send(g, {
      result,
      coins,
      badge,
      personal,
      capped: coins < score,
      wallet: wallet(history, now),
      walletAt: now,
    })
  }

  function abandon(g) {
    remove(g)
    // A departing opponent is replaced in place, keeping scores and timers.
    g.quit?.()
  }
  const hooks = { player, send, finish, random: arcadeRandom }
  io.on('connection', (socket) => {
    const pid = socket.data.playerId
    // A reconnect may beat the stale transport's heartbeat timeout. Only the
    // same page, with the same authenticated player, can retire that socket.
    const tab = socket.handshake?.auth?.arcadeTab
    const page = typeof tab === 'string' && /^[a-f0-9-]{32,36}$/i.test(tab) ? pid + ':' + tab : null
    if (page) {
      // Retire stale transports even before their delayed first start arrives.
      const previous = pages.get(page)
      pages.set(page, socket)
      const old = games.get(pid)
      if (previous && old?.socket === previous) abandon(old)
    }
    let latestRequest
    const current = () => {
      const g = games.get(pid)
      if (g?.socket === socket) return g
    }
    function leave(request) {
      const g = current()
      if (!g || (request != null && request !== g.request)) return
      abandon(g)
    }
    socket.on('disconnect', () => {
      if (page && pages.get(page) === socket) pages.delete(page)
      leave()
    })
    socket.on('game:leave', leave)
    socket.on('game:sync', (request) => {
      if (!Number.isSafeInteger(request) || request !== latestRequest) return
      if (page && pages.get(page) !== socket) return
      const g = current()
      if (g?.request === request) return send(g)
      const result = finalReplies.get(socket)
      if (result?.request === request) socket.emit('game', result)
    })
    socket.on('game:balance', (ack) => {
      const now = Date.now()
      const entries = wallet(historyFor(pid, now), now)
      if (typeof ack === 'function') ack(entries, now)
      else socket.emit('game:wallet', entries, now)
    })
    socket.on('game:start', (kind, request, medal = false, protocol) => {
      if (page && pages.get(page) !== socket) return
      if (request != null && !Number.isSafeInteger(request)) return
      if (!kinds.includes(kind) || typeof medal !== 'boolean') return
      // A retry can arrive after Leave, or after a result is already visible.
      // Only a retry of the currently owned round may refresh its state.
      if (request != null) {
        const existing = current()
        if (
          existing &&
          request === existing.request &&
          kind === existing.kind &&
          medal === existing.medal
        )
          return send(existing)
        if (latestRequest != null && request <= latestRequest) return
        latestRequest = request
      }
      if (games.has(pid)) {
        socket.emit('game', { kind, request, medal, result: 'busy', coins: 0 })
        return
      }
      const g = { id: randomUUID(), pid, socket, kind, request, medal, state: {}, deadline: 0 }
      finalReplies.delete(socket)
      games.set(pid, g)
      if (kind === 'snake' && protocol === 'local-snake-v1' && Number.isSafeInteger(request))
        return startLocalSnake(g, hooks)
      if (kind !== 'snow') return solo[kind](g, hooks)
      sampleTransport(g, () => games.get(pid) === g)
      // A busy event loop can dispatch a new start before the queue timer runs.
      if (waiting && waiting.deadline <= Date.now()) {
        const expired = waiting
        waiting = null
        clearTimeout(expired.timer)
        duel(expired, null, hooks)
      }
      if (waiting) {
        const other = waiting
        waiting = null
        clearTimeout(other.timer)
        duel(other, g, hooks)
      } else {
        waiting = g
        g.state.searching = true
        g.deadline = Date.now() + 8000
        send(g)
        g.timer = setTimeout(() => {
          waiting = null
          duel(g, null, hooks)
        }, 8000)
      }
    })
    socket.on('game:move', (id, move, turn) => {
      const g = current()
      if (g && id === g.id && Number.isInteger(move)) g.move?.(move, turn)
    })
    socket.on('game:snake', (id, turns, elapsed) => {
      const g = current()
      if (g && id === g.id) g.verifySnake?.(turns, elapsed)
    })
  })
}

// No client timestamps or move counters are used in a personal record.
// Subtract remaining time from the active part only, excluding countdowns.
function winningMark({ kind, medal, state, deadline }, now) {
  const value =
    kind === 'snow'
      ? state.mine
      : kind === 'catch'
        ? state.caught
        : kind === 'match'
          ? state.turn
          : Math.max(1, rulesFor(kind, medal).seconds * 1000 - Math.max(0, deadline - now))
  return { kind, medal, value }
}
