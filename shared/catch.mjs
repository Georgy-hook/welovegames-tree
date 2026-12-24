// Estimate when a tap needs to leave the device, allowing one frame for
// compositing and input. Freeze this for the round so falling waves stay in sync.
export function catchLead(g) {
  const lag = g.latency ?? g.received + g.remaining - g.end
  return Math.min(500, Math.max(0, lag)) + 16
}

// Last press wins, including a second thumb arriving before the first lifts.
// An older pointerup or keyup must not cancel the newly held direction.
export function createSledHold() {
  let owner, timer
  function stop(id) {
    if (id !== undefined && id !== owner) return
    clearTimeout(timer)
    owner = undefined
  }
  function hold(id, advance) {
    stop()
    owner = id
    function repeat() {
      if (advance()) timer = setTimeout(repeat, 115)
    }
    if (advance()) timer = setTimeout(repeat, 170)
  }
  return { hold, stop }
}
