export const HINT = 16

// Submit the first two cards together if needed, but never send a third with
// the same token. Keep at most one more pair until the current match is known.
export function createMemoryInput(notify, now = () => performance.now()) {
  let state, send, timer
  let picks = []
  let sent = 0
  let expires = Infinity

  function reset(silent = false) {
    clearTimeout(timer)
    expires = Infinity
    picks = state?.first != null ? [state.first] : []
    sent = picks.length
    if (!silent) notify([])
  }

  function pump() {
    clearTimeout(timer)
    const pending = picks.filter((i) => i === HINT || !state.cards[i])
    notify(pending)
    if (!pending.length) {
      expires = Infinity
      return
    }
    if (expires === Infinity) expires = now() + 1800
    timer = setTimeout(reset, Math.max(0, expires - now()))
    while (sent < picks.length && sent < 2) {
      // H can follow a fast tap, but only spend it on a confirmed first card.
      if (picks[sent] === HINT && state.first == null) return
      send(picks[sent++])
    }
  }

  function sync(g, move) {
    const prev = state
    state = g
    send = move
    if (prev === g) return
    if (!prev || prev.id !== g.id || g.blocked || g.result || now() >= g.end || now() >= expires)
      return reset()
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
    if (!state || state.blocked || state.result || now() >= state.end) return
    if (now() >= expires) reset()
    if (picks.length >= 4 || picks.includes(HINT) || picks.includes(i)) return
    if (i === HINT) {
      if (!state.hintReady || picks.length % 2 !== 1) return
    } else if (!Number.isInteger(i) || state.cards[i] !== 0) return
    picks.push(i)
    pump()
  }

  return { press, sync, reset }
}
