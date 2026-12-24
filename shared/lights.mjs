export const HINT = 16
export const RESTORE = 17
export const HINT_BUFFER = 150

// Project taps only. The server still owns the distance, score and best board.
// Adjacent crosses may overlap, and a solved board consumes no further taps.
export function projectLamps({ lamps, size }, pending) {
  let next = lamps
  for (const cell of pending) {
    if (cell >= HINT) break
    next = next.map((lit, i) => (affects(size, cell, i) ? !lit : lit))
    if (next.every(Boolean)) break
  }
  return next
}

export function rechargeAt(g) {
  return g.medal || g.hintAt == null ? 0 : g.received + g.remaining - g.hintAt
}

// Both the pointer preview and the authoritative server toggle this exact cross.
export function affects(size, from, to) {
  return (
    Math.abs((from % size) - (to % size)) + Math.abs(Math.floor(from / size) - Math.floor(to / size)) <=
    1
  )
}

export function lightShortcut(e) {
  if (
    e.defaultPrevented ||
    e.repeat ||
    e.isComposing ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey ||
    e.shiftKey ||
    e.target?.isContentEditable ||
    e.target?.closest?.('input,textarea,select,[role="textbox"],[inert]')
  )
    return null
  if (e.code === 'KeyH') return HINT
  if (e.code === 'KeyR') return RESTORE
  return null
}

// Keep exactly one command per authoritative turn. Re-read the current move
// callback on every acknowledgement; it closes over the new turn token.
export function createLightInput(notify, now = () => performance.now()) {
  const queue = []
  let state, send, timer, sent, last
  let nextTap = 0

  function reset(silent = false) {
    clearTimeout(timer)
    if (!silent && queue.length) notify([])
    queue.length = 0
    sent = last = null
    nextTap = 0
  }

  // Hiding cancels only taps that have not left the device. Keep the
  // outstanding turn and its watchdog until the server answers, otherwise
  // the first tap on return can mistakenly consume the old reply.
  function suspend() {
    if (!sent) clearTimeout(timer)
    const keep = sent ? 1 : 0
    if (queue.length <= keep) return
    queue.length = keep
    last = sent
    notify(sent ? [sent.cell] : [])
  }

  function pump() {
    if (sent || !queue.length) return
    const time = now()
    const { cell, at } = queue[0]
    // Never replay stale taps after a suspended tab or a stalled connection.
    if (globalThis.document?.hidden) return suspend()
    if (time - at > 1800 || state.end <= time) return reset()
    if (
      (cell === RESTORE && !state.canRestore) ||
      (cell === HINT && (state.hint !== null || state.hintsLeft === 0))
    ) {
      // Discard a now-unavailable action but retain the server's tap cooldown.
      queue.length = 0
      last = null
      notify([])
      return
    }
    const readyAt = cell === HINT ? rechargeAt(state) : cell < HINT ? nextTap : 0
    if (time < readyAt) {
      clearTimeout(timer)
      timer = setTimeout(pump, Math.ceil(readyAt - time))
      return
    }
    sent = queue[0]
    sent.dispatched = time
    timer = setTimeout(reset, 1800)
    send(cell)
  }

  function sync(g, move) {
    const changed = state?.id !== g.id || state?.level !== g.level || g.blocked || g.result
    const ack = sent && state.turn !== g.turn
    state = g
    send = move
    if (changed) return reset()
    if (ack) {
      clearTimeout(timer)
      // Normally allow 90 ms after receipt for changes in latency. Near
      // the deadline spend only the available slack, still separating
      // sends by 90 ms and waiting for the authoritative turn every time.
      if (sent.cell < HINT) {
        const latest = state.end - (state.latency ?? 0) - 16
        nextTap = Math.min(now() + 90, Math.max(sent.dispatched + 90, latest))
      }
      queue.shift()
      sent = null
      notify(queue.map((item) => item.cell))
      pump()
    }
  }

  function press(cell) {
    const at = now()
    if (!state || state.blocked || state.result || at >= state.end || queue.length >= 4) return
    if (cell === HINT && rechargeAt(state) - at > HINT_BUFFER) return
    if (
      queue.length &&
      state.lamps &&
      projectLamps(
        state,
        queue.map(({ cell }) => cell),
      ).every(Boolean)
    )
      return
    if (cell < HINT && last?.cell === cell && at - last.at < 310) return
    // A restore or a hint changes the meaning of the next tap. Wait for it.
    if (queue.at(-1)?.cell >= HINT) return
    last = { cell, at }
    queue.push(last)
    notify(queue.map((item) => item.cell))
    pump()
  }
  return { press, sync, reset, suspend }
}
