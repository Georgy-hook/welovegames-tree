import { depthAt } from './support.js'

// The picking pass covers the same 80 x 100 frame for every device and zoom.
// Alpha encodes the foremost needle. Zero is a hole, not a branch at z = -44.
const world = (byte) => (byte / 255 - 0.5) * 88
const u = (map, x) => Math.floor((0.5 + x / 80) * map.width)
const v = (map, y) => Math.floor((1 - y / 100) * map.height)

export function needleSupport(map, x, y) {
  const col = u(map, x),
    row = v(map, y)
  const center = depthAt(map, col, row)
  if (center < 128) return false
  // Back-facing sprays sometimes project through an opening in front.
  // Leave them available for the back loop, never for a visible hook.
  let above = 0
  for (let j = -5; j <= 5; j += 2)
    for (let i = -5; i <= 5; i += 2) {
      if (depthAt(map, col + i, row + j) > center + 5 && ++above >= 4) return false
    }
  // A falling cord has a finite radius. Reject a deep crevice beside a
  // projecting spray even if the ray through the exact centre hits needles.
  for (let j = -10; j <= 10; j += 2)
    for (let i = -10; i <= 10; i += 2) {
      if (i * i + j * j <= 110 && depthAt(map, col + i, row + j) > center + 14) return false
    }
  let neighbours = 0
  for (let j = -2; j <= 2; j++) {
    for (let i = -2; i <= 2; i++) {
      if (i * i + j * j <= 4 && Math.abs(depthAt(map, col + i, row + j) - center) <= 8) neighbours++
    }
  }
  return neighbours >= 5
}

// Do not treat individual needles sticking out through holes as the entire
// silhouette. Measure left and right independently after the renderer has
// scaled and lifted the canopy. Only visit rows reached by this winding.
const edges = new WeakMap()
function edge(map, side, level) {
  let cache = edges.get(map)
  if (!cache) {
    cache = [new Map(), new Map()]
    edges.set(map, cache)
  }
  const rows = cache[side > 0 ? 1 : 0]
  const row = v(map, level)
  if (rows.has(row)) return rows.get(row)
  const step = side > 0 ? -1 : 1
  let reach = 0
  for (let col = step < 0 ? map.width - 1 : 0; (col - map.width / 2) * step < 0; col += step) {
    let filled = 0
    for (let j = -4; j <= 4; j++) if (depthAt(map, col, row + j) >= 128) filled++
    if (filled >= 5) {
      reach = 80 * Math.abs((col + 0.5) / map.width - 0.5)
      break
    }
  }
  rows.set(row, reach)
  return reach
}

export function flank(map, side, y) {
  const level = Math.floor(y)
  // Smooth in world space, not in device pixels. This also keeps the
  // radius from jumping from one side to another during pointer movement.
  const a = edge(map, side, level - 2)
  const b = edge(map, side, level - 1)
  const c = edge(map, side, level)
  const d = edge(map, side, level + 1)
  const e = edge(map, side, level + 2)
  const f = edge(map, side, level + 3)
  const t = y - level
  return ((a + 2 * b + 4 * c + 2 * d + e) * (1 - t) + (b + 2 * c + 4 * d + 2 * e + f) * t) * 0.1
}

// A pin may drag the outgoing tail beyond the tree. Guide that tail
// back under the needles as it turns away, and let the visible cord
// span narrow gaps rather than following every jagged cutout in a row.
function shoulders(path, map, slots, width) {
  for (let i = 0; i < path.length; i++) {
    const p = path[i]
    if (slots?.has(i)) continue
    const radius = flank(map, p.x, p.y)
    const inset = p.front ? width * 0.29 : width * 0.83
    if (radius) p.x = Math.sign(p.x) * Math.min(Math.abs(p.x), Math.max(1, radius - inset))
    if (!p.front) continue
    const col = u(map, p.x),
      row = v(map, p.y)
    const step = p.x < 0 ? 1 : -1
    const to = Math.abs(col - map.width * 0.5)
    for (let d = 0; d <= to; d++) {
      const x = col + d * step
      if (depthAt(map, x, row) < 128) continue
      if (
        depthAt(map, x + step, row) < 128 &&
        depthAt(map, x, row + 1) < 128 &&
        depthAt(map, x, row - 1) < 128
      )
        continue
      if (d > 0) {
        const snap = 80 * ((x + 0.5) / map.width - 0.5)
        const gap = Math.abs(snap - p.x)
        // The cord itself provides support through tiny holes.
        if (gap > width * 0.5) p.x = snap - Math.sign(snap - p.x) * width * 0.36
      }
      break
    }
  }
  // Sample the original neighbours on both sides. A forward-only filter
  // would tilt a mirrored curve towards the start of the strand.
  const close = path.map((p) => p.x)
  for (let i = 1; i < path.length - 1; i++) {
    if (slots?.has(i) || !path[i].front || !path[i - 1].front || !path[i + 1].front) continue
    const x = (close[i - 1] + close[i + 1]) * 0.5
    path[i].x += Math.max(-width * 0.3, Math.min(width * 0.3, (x - close[i]) * 0.62))
  }
}

// Record front depth, a supported tip and an outer bound for the centreline.
// A rope can span gaps between sprays, but a hook needs a real seat.
function contact(map, p, width, hook) {
  const col = u(map, p.x),
    row = v(map, p.y)
  const center = depthAt(map, col, row)
  let a = 0,
    b = 0,
    c = 0,
    tip = center
  const range = Math.max(1, Math.floor((width * map.height) / 100))
  for (let j = -range; j <= range; j += 2) {
    for (let i = -range; i <= range; i += 2) {
      const r2 = i * i + j * j
      if (r2 > range * range) continue
      const d = depthAt(map, col + i, row + j)
      if (d > tip) tip = d
      if (r2 > 40) continue
      if (d > a) {
        c = b
        b = a
        a = d
      } else if (d > b) {
        c = b
        b = d
      } else if (d > c) c = d
    }
  }
  if (tip < 128) return null
  if (hook && center < 128) return null
  const support = world(Math.max(center, c, 128))
  const low = Math.max(support + width * 0.28, world(tip) - width * 0.12)
  const high = world(Math.max(tip, center)) + width * 0.68
  const target = hook ? world(center) + width * 0.28 : Math.max(low, support + width * 0.46)
  return { low, high, target }
}

// Work from the final pinned XY positions. Limit smoothing at a supported
// spray; otherwise the filter itself buries a hook under the adjacent layer.
export function drape(path, map, width, slots) {
  shoulders(path, map, slots, width)
  const bounds = path.map((p, i) => {
    if (!p.front) return null
    const hook = slots?.has(i)
    const span = contact(map, p, width, hook)
    if (span) p.z = span.target
    return span
  })

  // Lay a taut span across the gap between two sprays. Bound that span
  // by the tallest needle within one strand radius, in either direction.
  for (const direction of [1, -1]) {
    for (let i = direction > 0 ? 1 : path.length - 2; i > 0 && i < path.length - 1; i += direction) {
      const b = bounds[i]
      if (!b || slots?.has(i)) continue
      const p = path[i],
        q = path[i - direction]
      const reach = Math.hypot(p.x - q.x, p.y - q.y)
      p.z = Math.min(b.high, Math.max(p.z, q.z - 0.58 * reach))
    }
  }

  // Turn away over the shoulder of the tree, instead of jumping to back
  // depth in a single segment. Interpolate only the occluded side.
  for (let i = 0; i < path.length; i++) {
    if (!path[i].front) continue
    for (const dir of [-1, 1]) {
      if (path[i + dir]?.front) continue
      let length = 0
      while (length < 6 && path[i + dir * (length + 1)] && !path[i + dir * (length + 1)].front) length++
      if (length < 2) continue
      for (let j = 1; j < length; j++) {
        const p = path[i + dir * j]
        p.z += (path[i].z - p.z) * (1 - j / length) ** 2
      }
    }
  }
  // Both cut ends tuck into the tree. Never bury a deliberately pinned end.
  for (const i of [0, path.length - 1]) {
    if (slots?.has(i)) continue
    const p = path[i]
    if (p.z <= 0) continue
    const d = depthAt(map, u(map, p.x), v(map, p.y))
    if (d >= 128) p.z = Math.min(p.z, world(d) - width * 1.35)
  }
  const depths = path.map((p) => p.z)
  const last = path.length - 1
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1; i < last; i++) {
      if (slots?.has(i)) continue
      const p = path[i]
      const b = bounds[i]
      const dz = (depths[i - 1] + depths[i + 1]) * 0.5
      const smooth = dz * 0.55 + depths[i] * 0.45
      p.z = b ? Math.max(b.low, Math.min(smooth, b.high)) : smooth
    }
    for (let i = 1; i < last; i++) depths[i] = path[i].z
  }
}
