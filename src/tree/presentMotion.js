const duration = 0.96
export const maxRoll = 0.2
// Fit the GLB's 0.029 bevel on a 0.95-wide body, allowing for its faceted arc.
const bevel = 0.032

// Exact damped spring between touches. Keep the two quadratures at the last
// impulse so sampling at 30 Hz, 120 Hz or after a skipped frame gives one pose.
function spring(frequency, drag, kick, limit) {
  let a = 0
  let b = 0

  function state(t) {
    if (t >= duration) return [0, 0]
    const c = Math.cos(frequency * t)
    const s = Math.sin(frequency * t)
    // Ease the last fraction of a degree to zero with no final snap.
    const u = Math.min(1, (duration - t) / 0.18)
    const decay = Math.exp(-drag * t) * u * u * (3 - 2 * u)
    return [decay * (a * c + b * s), decay * (b * c - a * s)]
  }

  return {
    angle: (t) => state(t)[0],
    push(t, direction) {
      const [position, momentum] = state(t)
      // Bound the entire future envelope by limiting only the new impulse.
      a = position
      const room = Math.sqrt(Math.max(0, limit * limit - a * a))
      b = Math.max(-room, Math.min(room, momentum + direction * kick))
    },
  }
}

export function createRock() {
  const box = spring(17, 4.5, 0.19, maxRoll)
  const ribbon = spring(27, 5.3, 0.09, 0.13)
  let start = -Infinity
  const elapsed = (nowMs) => Math.max(0, (nowMs - start) / 1000)

  return {
    tap(nowMs, direction = 1) {
      const t = elapsed(nowMs)
      // A touch on the right tips the lid right. The bow initially lags behind.
      const side = direction < 0 ? -1 : 1
      box.push(t, -side)
      ribbon.push(t, side)
      start = nowMs
    },
    sample(nowMs, yaw = 0, depth = 1, round = false) {
      const t = elapsed(nowMs)
      if (t >= duration) return { active: false, x: 0, y: 0, angle: 0, bow: 0 }

      const angle = box.angle(t)
      // Support of the inset footprint after yaw. Roll the rounded bottom
      // edge along the snow by its arc length, keeping the lowest point at y=0.
      const reach = round
        ? 0.5 - bevel
        : (0.5 - bevel) * Math.abs(Math.cos(yaw)) + (depth / 2 - bevel) * Math.abs(Math.sin(yaw))
      const rise = 1 - Math.cos(angle)
      const x = bevel * (Math.sin(angle) - angle) - Math.sign(angle) * reach * rise
      const y = reach * Math.abs(Math.sin(angle)) + bevel * rise
      return { active: true, x, y, angle, bow: ribbon.angle(t) }
    },
    reset() {
      start = -Infinity
    },
  }
}
