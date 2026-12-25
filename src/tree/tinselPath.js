import { drape, flank, needleSupport } from './tinselSupport.js'
import { projectBranch, sameTree } from './growth.js'
import { growthScale } from './stages.js'
import { pullWeight } from './tinselPhysics.js'

const tau = 2 * Math.PI
const clamp = (x, a, b) => Math.min(b, Math.max(a, x))

// Scale relative to the needles as well as the camera. Loose coils carry
// a fuller fringe. Leave more visible branches between five tight coils.
export function foilScale(model, turns) {
  return (1.76 + 0.86 * growthScale(model.height)) * (turns > 3 ? 1 - (turns - 3) * 0.068 : 1)
}

export function shuffleTinsel(tree, prior, random = Math.random) {
  const max = tree.height < 150 ? 2 : tree.height < 350 ? 3 : 5
  return {
    turns: 1 + Math.floor(random() * max),
    phase: ((prior?.phase ?? tree.seed % 360) + 71 + Math.floor(random() * 218)) % 360,
    sag: 12 + Math.floor(random() * 76),
  }
}

export function pullStyle(style, dx, dy) {
  return {
    ...style,
    phase: ((Math.round(style.phase + dx * 450) % 360) + 360) % 360,
    sag: clamp(Math.round(style.sag + dy * 240), 0, 100),
  }
}

// Orthographic units, measured from the trunk foot. Follow this particular
// tree's tier lengths, including the imprint of grafted shapes and odd seeds.
function radii(model) {
  const width = new Float32Array(101)
  const weight = new Float32Array(101)
  for (const { yaw, pitch, origin, length, needles } of model.branches) {
    if (pitch < 1 || Math.cos(yaw) < 0) continue
    const radius = Math.sin(pitch) * (length + needles * 0.64)
    const y = origin + Math.cos(pitch) * length
    for (let k = Math.max(0, Math.ceil(y - 12)); k <= Math.min(100, y + 12); k++) {
      const w = (1 - Math.abs(y - k) / 12) ** 2
      weight[k] += w
      width[k] += radius * w
    }
  }
  return width.map((r, i) => clamp(r / (weight[i] || 1), 4, 36))
}

export function tinselPath(model, style, surface) {
  if (!style?.turns) return []
  const { turns, phase, sag } = style
  surface = mapFor(model, surface)
  const radiiByHeight = radii(model)
  const samples = 72 * turns
  const points = []
  const seed = model.seed >>> 0
  const drift = Math.log2(Math.max(110, model.height) / 110)
  const bearing = (phase * Math.PI) / 180 + 0.27 * Math.sin(seed % 51)
  const width = foilScale(model, turns)
  for (let i = 0; i <= samples; i++) {
    const s = i / samples
    const angle = tau * (s * turns - 0.5) + bearing
    const front = Math.cos(angle)
    const loop = Math.sin(s * Math.PI)
    const scallop = ((0.5 + 0.5 * Math.cos(angle * 2 + (seed % 23))) * sag) / 100
    const y =
      74 -
      54 * s -
      (2 + 5.2 / turns) * loop * scallop +
      Math.sin(angle + 0.3 * Math.sin(angle) + (seed % 11) + drift) * loop * 0.87
    const row = Math.floor(y)
    let r = radiiByHeight[row] + (radiiByHeight[row + 1] - radiiByHeight[row]) * (y - row)
    const side = Math.sin(angle)
    if (surface) {
      const edge = flank(surface, side, y)
      if (edge > 0) r = Math.min(37.4, 0.15 * r + 0.85 * edge)
    }
    // The ends disappear into real boughs. The rest winds around the back,
    // where it is occluded by both the needles and the trunk in the depth buffer.
    const tuck = 0.69 + 0.31 * clamp(Math.min(i, samples - i) / 4, 0, 1)
    const x = side * r * 0.97 * tuck
    const z = front * (r + width * 0.23) * tuck
    points.push({ x, y, z, front: front > 0.12 && i > 1 && i < samples - 1 })
  }
  if (style.pins?.length) bindToBranches(points, model, style.pins, surface, sag)
  if (surface) {
    drape(points, surface, width, style.pins && new Set(style.pins.map((p) => p.slot)))
    return points
  }
  // Before the first GPU measurement, use the smoothed branch envelope.
  return points.map((p, i) => {
    if (!i || i === samples || !p.front || style.pins?.some((pin) => pin.slot === i)) return p
    const depth = (j) => points[clamp(i + j, 0, samples)].z
    return { ...p, z: (depth(-2) + 2 * depth(-1) + 4 * p.z + 2 * depth(1) + depth(2)) * 0.1 }
  })
}

export function onStrand(path, box, x, y) {
  if (!path || !box.width || !box.height) return false
  const radius = clamp(box.height * 0.033, 9, 21)
  return path.some(
    (p) =>
      p.front &&
      Math.hypot(
        box.left + (0.5 + p.x / 80) * box.width - x,
        box.top + (1 - p.y / 100) * box.height - y,
      ) <= radius,
  )
}

// A pin is a requested camera coordinate plus a stable index along the braid.
// Resolve it against this seed's front shoots on growth and on every graft.
// Use the measured seat only while it describes this exact canopy.
function mapFor(model, surface) {
  const tree = surface?.model
  if (tree && (tree.height !== model.height || !sameTree(tree, model))) return null
  return surface
}
// Keep enough of the shoot under the attachment to support the knot.
const extent = (map, side, y) => Math.max(0, flank(map, side, y) - 1.6) / 0.8
const branchesByModel = new WeakMap()
function branches(model, surface) {
  const map = mapFor(model, surface)
  const key = map ?? model
  if (branchesByModel.has(key)) return branchesByModel.get(key)
  if (map) {
    const supported = []
    // The front shoots cover more than just the projected branch axes.
    // Test the possible attachment coordinates on the real needle field.
    for (let y = 21; y <= 82; y++) {
      const left = Math.max(7, Math.ceil(50 - extent(map, -1, 100 - y)))
      const right = Math.min(93, Math.floor(50 + extent(map, 1, 100 - y)))
      for (let x = left; x <= right; x++) {
        if (needleSupport(map, (x - 50) * 0.8, 100 - y)) supported.push({ x, y })
      }
    }
    // Preserve the deterministic projection as a fallback on an incomplete readback.
    const options = supported.length ? supported : branches(model)
    branchesByModel.set(key, options)
    return options
  }
  const choices = []
  for (const b of model.branches) {
    if (b.pitch < 1 || Math.cos(b.yaw) < 0.14) continue
    for (const fraction of [0.56, 0.89, 1 + (0.32 * b.needles) / b.length]) {
      const p = projectBranch(b, fraction)
      const x = Math.round(p.x * 100),
        y = Math.round(p.y * 100)
      if (x < 7 || x > 93 || y < 21 || y > 82) continue
      choices.push({ x, y, z: Math.cos(b.yaw) * Math.sin(b.pitch) * b.length * fraction })
    }
  }
  branchesByModel.set(model, choices)
  return choices
}
const dist = (a, b) => Math.hypot((a.x - b.x) * 0.8, a.y - b.y)
// A graft can put two old positions next to the very same shoot. Reserve
// exact matches first, then relocate only the pins that need a new branch.
// Preserve the original saved coordinates so a later graft can restore them.
function fitPins(model, pins, surface) {
  const shoots = branches(model, surface)
  // Match a narrow graft to its nearest shoulder at the same height before
  // searching. A pin beyond this shape should not jump to a much wider tier.
  function desired(pin) {
    if (!surface) return pin
    const limit = extent(surface, pin.x - 50, 100 - pin.y)
    if (Math.abs(pin.x - 50) <= limit) return pin
    return { ...pin, x: 50 + Math.sign(pin.x - 50) * limit }
  }
  const placed = []
  function nearest(pin, gap) {
    let best,
      score = Infinity
    for (const b of shoots) {
      if (Math.abs(b.y - pin.y) > score) continue
      let d = dist(b, pin)
      if (d > score) continue
      if (surface) {
        d += 0.8 * Math.abs(b.y - pin.y)
        if ((b.x - 50) * (pin.x - 50) < 0) d += 3
      }
      if (placed.length) {
        let space = 9
        for (const q of placed) space = Math.min(space, dist(q.target, b))
        if (space < gap) continue
        // Relax the handle spacing before jumping to the opposite side
        // of a narrow graft. Favour the local side of the same whorl.
        d += (9 - space) * 1.15
      }
      if (d > score || (d === score && (surface || b.z <= best.z))) continue
      if (surface && d === 0) return b
      score = d
      best = b
    }
    return best
  }
  const sites = pins
    .map((pin) => {
      const wish = desired(pin)
      return { pin, wish, target: nearest(wish, 0) }
    })
    .filter((s) => s.target)
  sites.sort((a, b) => dist(a.pin, a.target) - dist(b.pin, b.target))
  for (const site of sites) {
    if (placed.some((q) => dist(q.target, site.target) < (surface ? 6.5 : 9))) {
      const gaps = surface ? [5, 3] : [9, 7, 5]
      for (const gap of gaps) {
        const replacement = nearest(site.wish, gap)
        if (!replacement) continue
        site.target = replacement
        break
      }
    }
    placed.push(site)
  }
  return placed.sort((a, b) => a.pin.slot - b.pin.slot)
}
const project = (p) => ({ x: 50 + p.x / 0.8, y: 100 - p.y })

function coversFace(point, occupied) {
  return occupied?.some((q) => dist(point, q) < q.radius + 1.65)
}

// Offer the front part of each turn and keep every saved knot accessible.
// If an ornament has since been placed on a knot, outline it at the rim.
export function strandAnchors(path, pins = [], occupied) {
  const handles = new Map()
  for (const { slot } of pins) {
    if (!path[slot]) continue
    const handle = { slot, ...project(path[slot]), pinned: true }
    if (coversFace(handle, occupied)) handle.covered = true
    handles.set(slot, handle)
  }
  for (let i = 1; i < path.length - 1; i++) {
    if (!path[i].front || (path[i - 1].front && i > 1)) continue
    let end = i
    while (path[end + 1]?.front) end++
    // Leave room for the curve to relax before it tucks into the tree.
    // A turn can straddle the seam, so keep its midpoint inside the free span.
    const start = Math.max(i + 1, 10)
    const stop = Math.min(end - 1, path.length - 11)
    const mid = clamp(Math.round((i + end) / 2), start, stop)
    const focus = [mid - 11, mid + 11, mid]
    // Offer another exposed part of this turn if a usual grip sits on a print.
    if (
      occupied?.length &&
      focus.some((k) => k >= start && k <= stop && coversFace(project(path[k]), occupied))
    ) {
      for (let d = 1; d <= 6; d++) focus.push(mid - d, mid + d, mid - 11 + d, mid + 11 - d)
    }
    const before = handles.size
    for (const k of focus) {
      if (handles.size - before >= 3 || handles.size >= 15) break
      if (k < start || k > stop) continue
      const p = project(path[k])
      if (coversFace(p, occupied)) continue
      if ([...handles.values()].some((h) => Math.abs(k - h.slot) < 8 || dist(h, p) < 9)) continue
      handles.set(k, { slot: k, ...p, pinned: false })
    }
    i = end
  }
  // A fully dressed sapling must still be editable. Fall back to an
  // unlit rim only if no unobstructed grip exists on the entire strand.
  if (!handles.size && occupied?.length)
    return strandAnchors(path, pins).map((point) => ({ ...point, covered: true }))
  return [...handles.values()].sort((a, b) => a.slot - b.slot)
}

export function branchHooks(model, selected, handles, surface, occupied) {
  if (!selected) return []
  const hooks = []
  const candidates = []
  for (const p of branches(model, surface)) {
    const d = dist(p, selected)
    if (d < 9 || d > 32 || coversFace(p, occupied)) continue
    // Prefer a nearby twig on this turn over pulling straight down through the next.
    const cost = d + Math.max(0, Math.abs(p.y - selected.y) - 6)
    candidates.push({ ...p, d, cost })
  }
  candidates.sort((a, b) => a.cost - b.cost)
  for (const p of candidates) {
    if (p.d > 23) continue
    if (
      handles.some((h) => h.slot !== selected.slot && dist(p, h) < 9) ||
      hooks.some((h) => dist(p, h) < 11)
    )
      continue
    if (
      handles.some((h) => Math.abs(h.slot - selected.slot) < 23 && (p.x - h.x) * (selected.x - h.x) < 0)
    )
      continue
    hooks.push({ x: p.x, y: p.y })
    if (hooks.length >= 7) break
  }
  if (!hooks.length) {
    // At the narrow leader a neighbour on the previous turn may occupy
    // both adjacent shoots. Offer a more distant accessible hook instead.
    for (const gap of [9, 8, 7, 6]) {
      const best = candidates.find((p) =>
        handles.every((h) => h.slot === selected.slot || dist(p, h) >= gap),
      )
      if (best) return [{ x: best.x, y: best.y }]
    }
    if (occupied?.length) {
      // Only offer the least obstructed fallback, with a transparent centre.
      const options = branchHooks(model, selected, handles, surface)
      const clearance = (p) => Math.min(...occupied.map((q) => dist(p, q) - q.radius))
      options.sort((a, b) => clearance(b) - clearance(a))
      if (options.length) return [{ ...options[0], covered: true }]
    }
  }
  return hooks
}

// A zoomed drag can reach another tier. Search the cached shoots directly
// without sorting or advertising an extra row of markers on every move.
export function distantHook(model, selected, handles, surface, occupied, point) {
  if (!selected || !Number.isFinite(point?.x) || !Number.isFinite(point?.y)) return null
  if (occupied?.some((q) => dist(point, q) < q.radius)) return null
  let best = null
  let limit = 6.7 ** 2
  for (const p of branches(model, surface)) {
    const dy = p.y - point.y
    if (dy * dy > limit) continue
    const dx = (p.x - point.x) * 0.8
    const d2 = dx * dx + dy * dy
    if (d2 > limit || (best && d2 === limit) || dist(p, selected) < 9) continue
    if (handles.some((h) => h.slot !== selected.slot && dist(p, h) < (h.pinned === false ? 6 : 9)))
      continue
    if (coversFace(p, occupied)) continue
    best = p
    limit = d2
    if (d2 === 0) break
  }
  return best && { x: best.x, y: best.y }
}

export function withPin(style, slot, point) {
  const pins = (style.pins || []).filter((p) => p.slot !== slot)
  if (point) pins.push({ slot, x: point.x, y: point.y })
  pins.sort((a, b) => a.slot - b.slot)
  if (!pins.length) {
    const { pins: _, ...auto } = style
    return auto
  }
  return { ...style, pins }
}

function bindToBranches(path, model, pins, surface, sag) {
  const knots = []
  for (const { pin, target } of fitPins(model, pins, surface)) {
    const p = path[pin.slot]
    if (!p) continue
    const x = (target.x - 50) * 0.8,
      y = 100 - target.y
    const z = target.z ?? p.z
    knots.push({ slot: pin.slot, x, y, dx: x - p.x, dy: y - p.y, dz: z - p.z })
  }
  // A cord takes the shortest hanging arc between hooks on the same
  // face. Overlapping pulls used to double back, particularly on vertical
  // runs. Only the two free ends of a run return to the original helix.
  for (let k = 0; k < knots.length; k++) {
    const { slot, x, y, dx, dy, dz } = knots[k]
    const distance = Math.hypot(dx, dy)
    const left = Math.min(15, slot - (knots[k - 1]?.slot ?? 0))
    const right = Math.min(15, (knots[k + 1]?.slot ?? path.length - 1) - slot)
    for (let i = slot - left + 1; i < slot + right; i++) {
      const p = path[i]
      const t = (i - slot) / (i < slot ? left : right)
      const weight = pullWeight(t, distance)
      p.x += dx * weight
      p.y += dy * weight
      p.z += dz * weight
      if (i === slot) {
        p.x = x
        p.y = y
        p.front = true
      }
    }
  }
  for (let k = 1; k < knots.length; k++) {
    const a = knots[k - 1],
      b = knots[k]
    const steps = b.slot - a.slot
    if (steps > 34) continue
    let visible = true
    for (let i = a.slot + 1; i < b.slot && visible; i++) visible = path[i].front
    if (!visible) continue
    const fall = Math.min(5.5, Math.abs(b.x - a.x) * (0.045 + (0.19 * sag) / 100))
    for (let j = 1; j < steps; j++) {
      const p = path[a.slot + j]
      const t = j / steps
      p.x = a.x + (b.x - a.x) * t
      p.y = a.y + (b.y - a.y) * t - 4 * t * (1 - t) * fall
    }
  }
}
