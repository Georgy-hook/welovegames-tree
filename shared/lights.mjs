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

// Use the very same taps as the optimistic board. A second cross can cancel
// part of the first, but it can't spill into the next level after a win.
export function forecastLamps(lamps, size, first, second) {
  const valid = (i) => Number.isInteger(i) && i >= 0 && i < lamps.length
  if (!valid(first)) return null
  const once = projectLamps({ lamps, size }, [first])
  const pair = valid(second) && second !== first && !once.every(Boolean)
  const result = pair ? projectLamps({ lamps: once, size }, [second]) : once
  return {
    count: pair ? 2 : 1,
    lit: result.filter(Boolean).length,
    effects: result.map((lit, i) => {
      if (lit !== lamps[i]) return lit ? 'on' : 'off'
      return once[i] !== lamps[i] ? 'same' : null
    }),
  }
}

// Keep a single position, never a global ban on a lamp. A bad tap can be
// correct later. Only mark an acknowledged step away from a best position.
export function trackLightMiss(memory, before, cell, after) {
  if (before.id !== after.id || before.level !== after.level || after.blocked) return null
  if (after.turn !== before.turn + 1 || after.action !== 'tap') return memory
  if (memory && after.distance < memory.distance) return null
  if (
    before.canRestore ||
    !Number.isInteger(cell) ||
    cell < 0 ||
    cell >= before.lamps.length ||
    after.distance <= before.distance
  )
    return memory
  const expected = projectLamps(before, [cell])
  if (expected.some((lit, i) => lit !== after.lamps[i])) return memory
  const board = before.lamps.join('')
  const cells = memory?.board === board ? memory.cells : 0
  return { board, distance: before.distance, cells: cells | (1 << cell) }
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
  // Physical N (Т on a Russian keyboard) is printed on the bulb. Keep the
  // previous H binding as well. Some on-screen keyboards only supply key.
  if (e.code === 'KeyN' || e.code === 'KeyH') return HINT
  if (e.code === 'KeyR') return RESTORE
  if (!e.code || e.code === 'Unidentified') {
    const key = e.key?.toLowerCase()
    if (['n', 'т', 'h', 'р'].includes(key)) return HINT
    if (key === 'r' || key === 'к') return RESTORE
  }
  return null
}

// Keep exactly one command per authoritative turn. Re-read the current move
// callback on every acknowledgement; it closes over the new turn token.
export function createLightInput(notify, now = () => performance.now(), onTap) {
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

  function press(cell, stamp) {
    const at = now()
    if (!state || state.blocked || state.result || at >= state.end || queue.length >= 4) return
    if (cell === HINT && rechargeAt(state) - at > HINT_BUFFER) return
    // The main thread can be busy on release. Measure a double tap
    // from the original contacts, keeping dispatch on the local clock.
    const contact = Number.isFinite(stamp) && stamp >= 0 && stamp <= at ? stamp : at
    if (cell < HINT && last?.cell === cell && contact >= last.contact && contact - last.contact < 310)
      return
    // A restore or a hint changes the meaning of the next tap. Wait for it.
    if (queue.at(-1)?.cell >= HINT) return
    const before =
      queue.length && state.lamps
        ? projectLamps(
            state,
            queue.map(({ cell }) => cell),
          )
        : state.lamps
    if (before?.every(Boolean)) return
    last = { cell, at, contact }
    queue.push(last)
    notify(queue.map((item) => item.cell))
    pump()
    // Only the accepted local cross owns its attack. An acknowledgement
    // also notifies the view, but must never trigger the same bulbs again.
    if (cell < HINT && before) onTap?.(state, before, cell, at)
  }
  return { press, sync, reset, suspend }
}
