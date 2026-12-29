// Games already subtracts inbound latency from end. Reserve the return trip
// and one frame for the player's last visible opportunity to press.
const frame = 16

// Each block of four shows all four themes. Across the loop, each theme
// leads into every other theme exactly once. Both seats use the server turn,
// including when a bot takes someone's place.
const themes = [
  'bets',
  'casino',
  'gust',
  'syberia',
  'casino',
  'bets',
  'syberia',
  'gust',
  'casino',
  'syberia',
  'bets',
  'gust',
]

export function targetTheme(turn) {
  return Number.isInteger(turn) && turn > 0 ? themes[(turn - 1) % themes.length] : null
}

// The return trip and the paint margin have already been deducted. Keep
// the same warning threshold after a shorter deadline replaces a snapshot.
export function warningTime(clock) {
  return clock.end - clock.duration / 4
}

// Some browsers report epoch milliseconds instead of performance time.
function pressTime(stamp, now) {
  return stamp > 0 && stamp <= now ? stamp : now
}

// A practice throw is local to matchmaking. Never carry a queued event into
// the next prompt. The first tap starts the drill, without counting reading time.
export function practiceThrow(drill, cell, stamp, now, end, choice) {
  const pressed = pressTime(stamp, now)
  if (drill.target < 0 || pressed < drill.start || now >= end) return drill
  if (!Number.isInteger(cell) || cell < 0 || cell > 2) return drill
  const hit = cell === drill.target
  return {
    target: -1,
    next: (drill.target + 1 + choice) % 3,
    throws: (drill.throws ?? 0) + 1,
    cell,
    hit,
    reaction: hit && drill.start > 0 ? Math.round(pressed - drill.start) : null,
  }
}

// Use only the frame already reserved by throwWindow. A busy main thread
// must not discard a press made on the last visible frame, or carry a press
// made during preparation into the next turn. No client time goes on the wire.
export function canThrow(clock, stamp, now) {
  if (!clock || now >= clock.end + frame) return false
  const pressed = pressTime(stamp, now)
  return pressed >= clock.start && pressed < clock.end
}

// Show the same server-measured time as the results screen, only on the
// throw that actually set the record. A stale local shot is not a win.
export function personalBest(g, shot) {
  if (
    !g.hit ||
    !g.fastest ||
    !shot ||
    shot.id !== g.id ||
    shot.turn !== g.turn ||
    shot.cell !== g.hitCell
  )
    return null
  return shot.previousBest == null || g.fastest < shot.previousBest ? g.fastest : null
}

// The server sends a private row and never repeats the previous cell. Keep
// the winning tile intact if that row contains it, even after a reconnect.
export function hintCells(g) {
  if (!g.hit || g.target >= 0 || !Number.isInteger(g.hintRow) || g.hintRow < 0 || g.hintRow > 2)
    return []
  const first = g.hintRow * 3
  return [first, first + 1, first + 2].filter((cell) => cell !== g.hitCell)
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
