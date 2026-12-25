import { contactRadius } from './glassProfile.js'
import { glassBody } from './tinselShapes.js'

const clamp = (n) => Math.min(1, Math.max(0, n))

// Dragging follows the visible outline. Project the whole swipe onto each
// neighbour, including the last pointerup, even when both ends are clear.
export function sweepGlass(from, to, target, reach, dt) {
  const dx = to.x - from.x,
    dy = to.y - from.y
  const d2 = dx * dx + dy * dy
  if (d2 < (0.002 * reach) ** 2) return
  const x = target.x - from.x,
    y = target.y - from.y
  const t = (x * dx + y * dy) / d2
  if (t <= 0) return
  const u = Math.min(1, t)
  const gap = Math.hypot(x - u * dx, y - u * dy) / reach
  if (gap > 1) return
  const distance = Math.sqrt(d2)
  const speed = (distance * 1000) / (reach * Math.max(12, Math.min(100, dt)))
  const strength = (0.22 + 0.78 * clamp(speed / 10)) * (1 - 0.42 * gap * gap)
  // A nearly vertical stroke brushes the glass away from the contact side.
  const side = Math.sign(Math.abs(dx) > distance * 0.28 ? dx : x - u * dx || dy)
  return { side, strength }
}

// Bring only the lifted glass towards the viewer as the hand passes over
// a neighbour. Its loop travels with it. Fixed ornaments keep their hooks.
export function carriedDepth(body, neighbours) {
  let z = body.z + (body.lift || 0)
  for (const other of neighbours) {
    if (other === body) continue
    const radius = body.r + other.r + 0.05
    const d2 = (body.x - other.x) ** 2 + (body.y - other.y) ** 2
    if (d2 >= radius * radius) continue
    z = Math.max(z, other.z + (other.lift || 0) + Math.sqrt(radius * radius - d2))
  }
  return z - body.z
}

// The resting positions can be on different layers of the crown. Compare
// the two pendulums on their actual arcs, not the DOM interaction circles.
function separation(a, b, angleA, angleB) {
  const p = glassBody(a.mount, a.shape, angleA)
  const q = glassBody(b.mount, b.shape, angleB)
  const x = q.x - p.x,
    y = q.y - p.y,
    z = q.z - p.z
  const d = Math.hypot(x, y, z) || 1e-6
  const nx = x / d,
    ny = y / d,
    nz = z / d
  return (
    d -
    contactRadius(a.shape, a.mount.size, nx, ny, nz, angleA, a.mount.x / 110 + 1.55 * angleA) -
    contactRadius(b.shape, b.mount.size, -nx, -ny, -nz, angleB, b.mount.x / 110 + 1.55 * angleB)
  )
}

export function approach(a, b, angleA, angleB, dt) {
  const size = (a.mount.size + b.mount.size) / 2
  let before = separation(a, b, a.angle, b.angle)
  // Revisit skipped 30 Hz keyframes on slow devices. At the end of a
  // long frame the glass could already be on the way back from contact.
  if (a.driver && dt > 34) {
    let previous = a.elapsed
    for (let k = Math.floor(previous * 0.03) + 1; k < (a.elapsed + dt) * 0.03; k++) {
      const ms = k / 0.03
      const neighbour = b.angle + ((angleB - b.angle) * (ms - a.elapsed)) / dt
      const gap = separation(a, b, a.driver.angles[k], neighbour)
      const hit = impact(a, b, size, before, gap, ms - previous)
      if (hit) return hit
      previous = ms
      before = gap
    }
    dt -= previous - a.elapsed
  }
  return impact(a, b, size, before, separation(a, b, angleA, angleB), dt)
}

function impact(a, b, size, before, after, dt) {
  // A slight visual overlap can already exist on an old saved tree. Rest
  // or separation alone must never create energy.
  if (after > 0 || after >= before) return
  const closing = ((before - after) * 1000) / (size * Math.max(dt, 5))
  if (closing < 0.055) return
  const side = Math.sign(b.mount.x - a.mount.x)
  if (!side) return
  // Convert centre speed to angular impulse, allowing some energy to
  // dissipate at the contact and sharing momentum according to shell size.
  const impulse = Math.min(1.35, 1.48 * closing)
  return {
    side,
    strength: clamp(impulse / 1.35),
    kick: (impulse * a.mount.size) / size,
    recoil: (impulse * b.mount.size) / size,
  }
}
