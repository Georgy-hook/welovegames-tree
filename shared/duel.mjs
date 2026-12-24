// Games already subtracts inbound latency from end. Reserve the return trip
// and one frame for the player's last visible opportunity to press.
const frame = 16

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
