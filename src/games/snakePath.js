import { col, row, size, streakSteps } from '../../shared/snake.mjs'

// The number counts centres reached. The fuse may only burn as far as
// the head is already gliding. If prediction stalls, both stop together.
export function streakFuse(streak, current, center, frame, start, now) {
  if (!streak || current.count !== streak.count) return null
  const elapsed = center.tick - streak.tick
  if (elapsed < 0 || elapsed >= streakSteps) return null
  const remaining = streakSteps - elapsed
  return {
    remaining,
    target: frame.tick > center.tick ? remaining - 1 : remaining,
    duration: Math.max(0, Math.min(frame.interval, start + frame.interval - now)),
  }
}

// A cell is still the only unit the server collides with. The same small
// piece of artwork is repeated along the travelled path to fill the joins.
export const steps = 3
const corner = 0.4
export const delta = (a, b) => b - a - Math.round((b - a) / size) * size
export const heading = (dx, dy) => ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360
export const unwrap = (angle, next) => angle + ((((next - angle) % 360) + 540) % 360) - 180

// Unwrap the whole trail once. Crossing two seams in the same bend must
// have the same tangent as crossing two ordinary cells in the middle.
export function makeTrail(frame) {
  const { body, dir, grew, previousTail, tick } = frame
  const last = body.length - 1
  const trail = []
  let x = col(body[0]),
    y = row(body[0])
  for (let i = 0; i <= body.length; i++) {
    const cell = body[i] ?? (grew ? body[last] : (previousTail ?? body[last]))
    x += delta(x, col(cell))
    y += delta(y, row(cell))
    trail.push({ x, y })
  }
  const pieces = []
  for (let i = 0; i <= last * steps; i++) {
    const n = Math.floor(i / steps)
    const a = trail[n],
      b = trail[n + 1],
      c = trail[Math.min(n + 2, body.length)]
    const hx = -size * Math.floor(a.x / size),
      hy = -size * Math.floor(a.y / size)
    const head = i === 0,
      tail = i === last * steps
    // A hat can straddle the edge before its centre does. Allocate copies
    // only on the affected axes. The viewport masks the exact portion outside.
    const wrapAxis = (a, b, c, h) => {
      const pad = head || tail ? 0.34 : -0.06
      return Math.min(a, b, c) + h <= pad ? size : Math.max(a, b, c) + h >= size - 1 - pad ? -size : 0
    }
    const wx = wrapAxis(a.x, b.x, i % steps ? c.x : b.x, hx)
    const wy = wrapAxis(a.y, b.y, i % steps ? c.y : b.y, hy)
    const copies = [[hx, hy]]
    if (wx) copies.push([hx + wx, hy])
    if (wy) copies.push([hx, hy + wy])
    if (wx && wy) copies.push([hx + wx, hy + wy])
    pieces.push({ i, part: head ? 'head' : tail ? 'tail' : 'segment', copies })
  }
  const lastBend = grew || previousTail == null || previousTail === body[last] ? last - 1 : last
  // A full straight glide is a rigid translation. Include the outgoing tip:
  // it may still be turning even when the visible cells form a straight line.
  const dx = trail[0].x - trail[1].x
  const dy = trail[0].y - trail[1].y
  const straight =
    !grew &&
    tick > 0 &&
    trail.every(({ x, y }, i) => x + i * dx === trail[0].x && y + i * dy === trail[0].y)
  return { dir, grew, tick, last, lastBend, trail, pieces, stride: straight ? { dx, dy } : null }
}

// Evaluate position and the *forward* tangent together. Straight segments
// stay on the grid. A short quadratic through a corner turns progressively
// while keeping the outline inside the cell. Reuse out on every frame.
export function sampleTrail(path, index, phase, out = {}, tailHold = 0) {
  const { trail, last, grew, dir } = path
  const head = index === 0,
    tail = index === last * steps
  const end = last + (grew ? 0 : 1 - phase) - tailHold
  const along = index / steps + 1 - phase
  const u = tail ? end : Math.min(along, end)
  const n = Math.max(0, Math.min(last, Math.floor(u)))
  const a = trail[n],
    b = trail[n + 1]
  const f = u - n
  let dx = b.x - a.x,
    dy = b.y - a.y
  let x = a.x + f * dx,
    y = a.y + f * dy
  if (!head) {
    if (tail) {
      // The tip points to the body, even while stationary during growth.
      // Reach the new heading exactly at the end of the last straight.
      const prev = trail[last - 1],
        base = trail[last],
        after = trail[last + 1]
      const w = Math.min(1, Math.max(0, (end - last) * steps))
      dx = (after.x - base.x) * w + (base.x - prev.x) * (1 - w)
      dy = (after.y - base.y) * w + (base.y - prev.y) * (1 - w)
    } else {
      const k = Math.round(u)
      const d = u - k
      if (k > 0 && k <= path.lastBend && Math.abs(d) < corner) {
        const p = trail[k - 1],
          q = trail[k],
          r = trail[k + 1]
        const ax = q.x - p.x,
          ay = q.y - p.y
        const bx = r.x - q.x,
          by = r.y - q.y
        const w = (d + corner) / (2 * corner)
        const offset = (corner - Math.abs(d)) ** 2 / (4 * corner)
        x += (bx - ax) * offset
        y += (by - ay) * offset
        dx = ax + (bx - ax) * w
        dy = ay + (by - ay) * w
      } else if (n === last && (grew || (!dx && !dy))) {
        dx = a.x - trail[n - 1].x
        dy = a.y - trail[n - 1].y
      }
    }
  }
  out.x = x
  out.y = y
  out.angle = head ? dir * 90 : heading(-dx, -dy)
  out.hidden = !head && !tail && end - along < 0.08
  return out
}

export function followPhase(motion, path, start, interval, now) {
  const { tick, grew, last } = path
  const target = tick ? Math.max(0, Math.min(1, (now - start) / interval)) : 1
  // A second queued turn, a server confirmation or picking up snow can
  // adjust the pace. Never send the visible body backwards along a cell.
  const phase = tick === motion.tick ? Math.max(motion.phase, target) : target
  const travel = tick - 1 + phase
  const tail = travel - last + (grew ? 1 - phase : 0)
  // Growing on a late turn leaves the old tip just ahead of its pivot.
  // Hold it there until the next glide catches it instead of rewinding it.
  const lead = (motion.tail ?? tail) - tail
  // Cancelling a predicted leaf or shield trim restores several whole cells.
  // That change in length is not forward motion of the tail.
  const hold = lead >= 1 ? 0 : Math.min(0.35, Math.max(0, lead))
  motion.tick = tick
  motion.phase = phase
  motion.tail = tail + hold
  motion.hold = hold
  return phase
}
