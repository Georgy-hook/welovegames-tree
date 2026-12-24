export const MATCH_DELAY = 220

// A stationary cursor still belongs to the old deal after a refill.
export function matchSelection(turn, pending, active) {
  return pending ?? (active?.turn === turn ? active.cell : null)
}

// Once the next deal is visible a new group may be selected during the drop.
// Never infer a new group from coordinates pressed on the previous board.
export function createMatchInput(notify, now = () => performance.now()) {
  let state, send, pending, last, timer

  function reset(silent = false) {
    clearTimeout(timer)
    if (pending && !silent) notify(null)
    pending = null
  }

  function suspend() {
    if (pending !== last) reset()
  }

  function sync(g, move) {
    if (g.id !== state?.id || g.result) last = null
    if (g.id !== state?.id || g.turn !== state?.turn || g.result) reset()
    state = g
    send = move
  }

  function press(cell) {
    const at = now()
    if (!state || state.result || pending || at >= state.end) return
    // A fast local acknowledgement can arrive between two contacts of a
    // double tap. Still accept a distinct early choice during that interval.
    if (last?.cell === cell && at - last.at < 180) return
    if (!state.choices.some((group) => group.includes(cell))) return
    const choice = (pending = { cell, at })
    notify(cell)
    // Saving a final frame must not push the command inside the server's
    // 220 ms cooldown. Measure between actual sends, not queued taps.
    const earliest = last ? last.dispatched + MATCH_DELAY : at
    const latest = state.end - (state.latency ?? 0) - 20
    const ready = state.turn
      ? Math.min(state.received + MATCH_DELAY + 2, Math.max(earliest, latest))
      : at
    function dispatch() {
      if (pending !== choice) return
      const time = now()
      if (globalThis.document?.hidden || time >= state.end || time - at > 1200) return reset()
      if (time < ready) {
        timer = setTimeout(dispatch, Math.ceil(ready - time))
        return
      }
      choice.dispatched = time
      last = choice
      timer = setTimeout(reset, 1200)
      send(cell)
    }
    dispatch()
  }
  return { press, sync, reset, suspend }
}
