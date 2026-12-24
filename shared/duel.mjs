// Games already subtracts inbound latency from end. Reserve the return trip
// and one frame for the player's last visible opportunity to press.
const frame = 16

// Use only the frame already reserved by throwWindow. A busy main thread
// must not discard a press made on the last visible frame, or carry a press
// made during preparation into the next turn. No client time goes on the wire.
export function canThrow(clock, stamp, now) {
  if (!clock || now >= clock.end + frame) return false
  // Some browsers report epoch milliseconds instead of performance time.
  const pressed = stamp > 0 && stamp <= now ? stamp : now
  return pressed >= clock.start && pressed < clock.end
}

export function duelPhase(g, shot, open) {
  if (!g.turn) return 'ready'
  if (g.hit) return 'hit'
  if (g.tooSoon) return 'early'
  if (g.missed || g.missedCell >= 0) return 'miss'
  const submitted = shot?.turn === g.turn && shot.id === g.id
  if (g.target < 0) {
    if (submitted) return 'late'
    return g.hit === false ? 'rival' : 'timeout'
  }
  if (submitted) return 'pending'
  return open ? 'aim' : 'timeout'
}

export function throwWindow(previous, g, now) {
  if (g.target < 0 || g.missed) return null
  const latency = g.latency ?? 0
  const end = g.end - latency - frame
  // An opponent missing or leaving sends another snapshot of this target.
  // Only accept earlier deadlines and keep the original animation origin.
  if (previous?.turn === g.turn && previous.id === g.id) {
    return end < previous.end ? { ...previous, end } : previous
  }
  const duration = Math.max(1, g.duration - 2 * latency - frame)
  return { id: g.id, turn: g.turn, start: now, end, duration }
}
