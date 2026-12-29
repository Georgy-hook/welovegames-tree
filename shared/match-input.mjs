import { groups, settle } from './match-fill.mjs'

export const MATCH_DELAY = 220

// A stationary cursor still belongs to the old deal after a refill.
export function matchSelection(turn, pending, active) {
  return pending ?? (active?.turn === turn ? active.cell : null)
}

// Show just one connection, on the original emotes. This leaves the rest of
// the board legible on a phone. Ignore existing groups that only fall as a unit.
export function matchConnection(g, group) {
  const { board, fall } = settle(g.board, group, 6)
  let best
  for (const landing of groups(board, 6)) {
    if (best && landing.length <= best.landing.length) continue
    if (landing.every((i) => fall[i] === fall[landing[0]])) continue
    const source = landing.map((i) => i - 6 * fall[i])
    if (g.choices.some((before) => source.every((i) => before.includes(i)))) continue
    best = { source, landing }
  }
  return best
}

// Hints and the keyboard, mouse and touch previews all use the same deal.
// The bonus is applied once, and collecting six extends it only if play continues.
export function matchPlans(g) {
  const cells = []
  let hint
  for (const group of g.choices) {
    const double = g.allBonus || g.board[group[0]] === g.bonus
    const gain = group.length * (double ? 2 : 1)
    const win = g.score + gain >= g.goal
    const continues = !win && g.turn + 1 < g.moves
    const unlocks = continues && group.length >= g.bonusSize
    const plan = { group, gain, win, unlocks, join: continues ? matchConnection(g, group) : null }
    for (const cell of group) cells[cell] = plan
    // A missed tap should always reveal a possible finish in the last move.
    // At equal scores favour a wildcard, then the larger guaranteed follow-up.
    if (
      !hint ||
      gain > hint.gain ||
      (gain === hint.gain && unlocks && !hint.unlocks) ||
      (gain === hint.gain &&
        unlocks === hint.unlocks &&
        (plan.join?.source.length ?? 0) > (hint.join?.source.length ?? 0))
    )
      hint = plan
  }
  return { cells, hint }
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
    return true
  }
  return { press, sync, reset, suspend }
}
