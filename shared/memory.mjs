export const HINT = 16
export const MISS_MS = 560
const BUFFER_MS = 200

// Submit the first two cards together if needed, but never send a third with
// the same token. Keep at most one more pair until the current match is known.
export function createMemoryInput(notify, now = () => performance.now()) {
  let state, send, timer
  let picks = []
  let sent = 0
  let expires = Infinity
  let bufferAt = Infinity
  let buffered = false

  function reset(silent = false) {
    clearTimeout(timer)
    expires = Infinity
    picks = state?.first != null ? [state.first] : []
    sent = picks.length
    bufferAt = Infinity
    if (!silent) notify([], false, buffered)
  }

  // Measure from the visible miss, not from either tap. A stalled connection
  // must not apply an old selection when the board finally comes back.
  function miss() {
    reset(true)
    buffered = false
    const closes = (state.received ?? now()) + MISS_MS
    bufferAt = closes - BUFFER_MS
    expires = Math.min(state.end, closes + BUFFER_MS)
    function update() {
      const time = now()
      if (time >= expires) return reset()
      const ready = time >= bufferAt
      notify([], ready, false)
      timer = setTimeout(update, Math.ceil((ready ? expires : Math.min(bufferAt, expires)) - time))
    }
    update()
  }

  function pump() {
    clearTimeout(timer)
    const pending = picks.filter((i) => i === HINT || !state.cards[i])
    notify(pending, false, buffered)
    if (!pending.length) {
      expires = Infinity
      return
    }
    if (expires === Infinity) expires = now() + 1800
    timer = setTimeout(reset, Math.max(0, expires - now()))
    if (state.blocked) return
    while (sent < picks.length && sent < 2) {
      // H can follow a fast tap, but only spend it on a confirmed first card.
      if (picks[sent] === HINT && state.first == null) return
      send(picks[sent++])
    }
  }

  // Keep the cards already sent under this turn. A new tap after a quick
  // return can then wait for their result instead of reusing their token.
  function suspend() {
    if (state?.blocked) return reset()
    if (picks.length <= sent) return
    picks.length = sent
    pump()
  }

  function sync(g, move) {
    const prev = state
    state = g
    send = move
    if (prev === g) return
    if (g.result || now() >= g.end) return reset()
    if (g.blocked) {
      if (prev?.id === g.id && prev.blocked && prev.turn === g.turn) return
      return miss()
    }
    if (!prev || prev.id !== g.id || now() >= expires) return reset()
    if (prev.blocked) {
      if (prev.turn !== g.turn || g.first != null || g.cards[picks[0]]) return reset()
      expires = Infinity
    }
    if (prev.turn !== g.turn) {
      if (
        g.turn !== prev.turn + 1 ||
        g.pairs !== prev.pairs + 1 ||
        !g.cards[picks[0]] ||
        g.cards[picks[0]] !== g.cards[picks[1]]
      )
        return reset()
      picks = picks.slice(2)
      sent = 0
      expires = Infinity
    } else if (g.first !== null && (g.first !== picks[0] || (g.hint != null && picks[1] === HINT))) {
      // A hint does not advance the turn. The same first card remains open.
      return reset()
    }
    pump()
  }

  function press(i) {
    if (!state || state.result || globalThis.document?.hidden || now() >= state.end) return
    if (now() >= expires) reset()
    if (state.blocked && (now() < bufferAt || picks.length || i === HINT)) return
    if (picks.length >= 4 || picks.includes(HINT) || picks.includes(i)) return
    if (i === HINT) {
      if (!state.hintReady || picks.length % 2 !== 1) return
    } else if (!Number.isInteger(i) || state.cards[i] !== 0) return
    if (state.blocked) buffered = true
    picks.push(i)
    pump()
  }

  return { press, sync, reset, suspend }
}
