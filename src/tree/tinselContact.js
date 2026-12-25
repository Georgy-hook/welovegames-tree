import { threadRadius } from './tinselShapes.js'

// Coordinates are those of the camera (80 × 100, looking down -Z). The
// spring keeps its unloaded positions, the visible strand carries the load.
// A moved ornament must be able to uncover the exact original loop again.
const margin = 0.16
const clamp = (x) => Math.max(0, Math.min(1, x))

// Project the entire edge behind the glass. Testing just the two samples
// lets a long segment cut through the face during a fast pull. The closest
// point of its XY projection gives a safe depth for both ends of the edge.
// A short rounded shoulder keeps a grazing contact from snapping into place.
function recess(path, x, y, z, radius, strand, depth) {
  const size = radius + strand + margin
  let pressure = 0
  const side = size + 0.7
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i]
    if (
      (a.x < x - side && b.x < x - side) ||
      (a.x > x + side && b.x > x + side) ||
      (a.y < y - side && b.y < y - side) ||
      (a.y > y + side && b.y > y + side)
    )
      continue
    const dx = b.x - a.x,
      dy = b.y - a.y
    const t = clamp(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1))
    const d2 = (a.x + t * dx - x) ** 2 + (a.y + t * dy - y) ** 2
    if (d2 >= side * side) continue
    const limit = z - Math.sqrt(Math.max(0, size * size - d2))
    const fade = d2 <= size * size ? 1 : (side - Math.sqrt(d2)) / 0.7
    if (!depth) {
      // Share the compression between cord and free-hanging glass. Use
      // the depth at the contact, not a distant endpoint on a steep span.
      pressure = Math.max(pressure, (a.z + (b.z - a.z) * t - limit) * fade)
    } else {
      depth[i - 1] = Math.min(depth[i - 1], a.z + (limit - a.z) * fade)
      depth[i] = Math.min(depth[i], b.z + (limit - b.z) * fade)
    }
  }
  return pressure
}

// Test relative travel, not the distance between two pointer events. This
// also catches a quick swipe across the glass on a device missing frames.
function strike(previous, path, body, from, radius, held) {
  let best,
    energy = 0
  for (let i = 1; i < path.length - 1; i++) {
    const p = path[i],
      q = previous[i]
    if (!p.front || !q.front) continue
    // A pendulum returning on its own must not start another swing.
    if (!held && (p.x - q.x) ** 2 + (p.y - q.y) ** 2 < 0.001) continue
    const x = q.x - from.x,
      y = q.y - from.y
    const vx = p.x - body.x - x,
      vy = p.y - body.y - y
    const v2 = vx * vx + vy * vy
    if (v2 < 0.004) continue
    const t = clamp(-(vx * x + vy * y) / v2)
    const gap = (x + t * vx) ** 2 + (y + t * vy) ** 2
    if (gap > radius * radius) continue
    // A deeply occluded back loop cannot strike a front ornament.
    const z = (q.z - from.z) * (1 - t) + (p.z - body.z) * t
    if (z < -radius - 1.6) continue
    const speed = Math.sqrt(v2)
    const force = Math.min(1, speed / 2.5) * (1 - (0.65 * gap) / (radius * radius))
    if (force <= energy) continue
    energy = force
    const side = Math.abs(vx) > speed * 0.22 ? Math.sign(vx) : Math.sign(x + vx * t || vy)
    best = { i, side, force, dx: vx / speed, dy: vy / speed, held }
  }
  return best
}

export function createThreadContact() {
  let prior, previous, drawn, depth
  const hits = new Map()
  function reset() {
    if (prior) for (const body of prior) body.lift = 0
    prior = previous = drawn = depth = undefined
    hits.clear()
  }
  function fit(path, bodies, kind, width, now, pulling, onHit) {
    if (!bodies?.length) {
      reset()
      return path
    }
    const ready = path.length === previous?.length
    if (!ready) {
      previous = path.map((p) => ({ ...p }))
      drawn = path.map((p) => ({ ...p }))
      depth = new Float64Array(path.length)
      hits.clear()
    }
    for (let i = 0; i < path.length; i++) depth[i] = path[i].z
    const strand = threadRadius(kind, width)
    for (const body of bodies) {
      const { x, y, z, r, mount } = body
      // The glass can come forward on its flexible wire. Keep the eyelet
      // on its original twig and the print, shell and metalwork together.
      const pressure = recess(path, x, y, z, r, strand)
      body.lift = Math.min(mount.size * 0.72, pressure * 0.8)
      recess(path, x, y, z + body.lift, r, strand, depth)
      // The loop is narrower and can run backwards to a recessed needle.
      // Protect just the neck, leaving the neighbouring boughs visible.
      const pin = Math.min(mount.pin, mount.z + body.lift)
      recess(path, mount.x, mount.y - mount.size * 0.07, pin, mount.size * 0.14, strand, depth)
      const held = body.id === 'preview'
      if (!ready || !onHit || (!pulling && !held)) continue
      const key = body.source ?? body.id
      const before = prior?.find((q) => (q.source ?? q.id) === key)
      if (!before) continue
      if (held && Math.hypot(before.x - x, before.y - y) < 0.05) continue
      const contact = strike(previous, path, body, before, r + strand, held)
      const last = hits.get(key)
      if (!contact) continue
      if (last && (now - last.time < 225 || now - last.seen < 100)) {
        last.seen = now
        continue
      }
      hits.set(key, { time: now, seen: now })
      onHit(body, contact)
    }
    // A free span dips smoothly into contact. Limit the depth gradient
    // only on deflected samples, never flatten the actual needle relief.
    for (const dir of [1, -1]) {
      for (let i = dir === 1 ? 1 : path.length - 2; i >= 0 && i < path.length; i += dir) {
        const p = path[i],
          q = path[i - dir]
        if (depth[i - dir] >= q.z || !p.front) continue
        const reach = Math.hypot(p.x - q.x, p.y - q.y)
        depth[i] = Math.min(depth[i], depth[i - dir] + 1.6 * reach + 0.75)
      }
    }
    for (let i = 0; i < path.length; i++) {
      const p = path[i],
        q = drawn[i],
        prev = previous[i]
      q.x = prev.x = p.x
      q.y = prev.y = p.y
      q.front = prev.front = p.front
      prev.z = p.z
      q.z = depth[i]
    }
    if (hits.size && prior !== bodies) {
      for (const [key, last] of hits) if (now - last.seen > 225) hits.delete(key)
    }
    prior = bodies
    return drawn
  }
  return { fit, reset }
}
