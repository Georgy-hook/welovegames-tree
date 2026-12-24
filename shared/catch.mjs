// The rim makes contact before the row closes. Leave one rendering frame
// for input and compensate for the trip to the server, once per round.
export const catchWindow = 90

// The old wave disappears before its acknowledgement. Consume its existing
// protection in the preview, but never assume that a new shield was caught.
export function catchCue(g, passed) {
  const ahead = passed != null && passed === g.rows[0]?.at
  const shield = Math.max(0, g.shield - Number(ahead))
  return { cue: g.rows[Number(ahead)], shield, ahead }
}

export function catchLead(g) {
  const lag = g.latency ?? g.received + g.remaining - g.end
  return Math.min(500, Math.max(0, lag)) + 16 + catchWindow
}

// Both clocks use the same linear slide. A reversal starts at the current
// physical position, even when two commands arrive within one frame.
export function sledPosition(slide, now) {
  const progress = Math.max(0, Math.min(1, (now - slide.start) / slide.duration))
  return slide.from + (slide.to - slide.from) * progress
}

export function steerSled(slide, to, start) {
  const from = slide ? sledPosition(slide, start) : to
  return { from, to, start, duration: 52 + 12 * Math.abs(from - to) }
}

export const sledRepeatDelay = 136
export const sledRepeatInterval = 100

// Coalesce drag samples only. Releasing a pointer or hiding the game commits
// the visible lane immediately, before the browser can suspend its timer.
export function createSledSender(send, initial = null, now = () => performance.now()) {
  let sent = initial
  let pending = null
  let due = 0
  let timer
  function cancel() {
    clearTimeout(timer)
    pending = null
  }
  function flush() {
    if (pending === null) return
    sent = pending
    cancel()
    due = now() + 35
    send(sent)
  }
  function select(lane, coalesce) {
    cancel()
    if (lane === sent) return
    pending = lane
    const wait = coalesce ? due - now() : 0
    if (wait > 0) timer = setTimeout(flush, wait)
    else flush()
  }
  return { select, flush, cancel }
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
      if (advance()) timer = setTimeout(repeat, sledRepeatInterval)
    }
    if (advance()) timer = setTimeout(repeat, sledRepeatDelay)
  }
  return { hold, stop }
}
