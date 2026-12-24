export const HINT = 16
export const RESTORE = 17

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

  function pump() {
    if (sent || !queue.length) return
    const time = now()
    const { cell, at } = queue[0]
    // Never replay stale taps after a suspended tab or a stalled connection.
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
    if (cell < HINT && time < nextTap) {
      clearTimeout(timer)
      timer = setTimeout(pump, Math.ceil(nextTap - time))
      return
    }
    sent = queue[0]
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
      // The server rejects two taps within 85 ms. Counting from receipt
      // also covers changes in latency between successive sends.
      if (sent.cell < HINT) nextTap = now() + 90
      queue.shift()
      sent = null
      notify(queue.map((item) => item.cell))
      pump()
    }
  }

  function press(cell) {
    const at = now()
    if (!state || state.blocked || state.result || queue.length >= 4) return
    if (cell < HINT && last?.cell === cell && at - last.at < 310) return
    // A restore or a hint changes the meaning of the next tap. Wait for it.
    if (queue.at(-1)?.cell >= HINT) return
    last = { cell, at }
    queue.push(last)
    notify(queue.map((item) => item.cell))
    pump()
  }
  return { press, sync, reset }
}
