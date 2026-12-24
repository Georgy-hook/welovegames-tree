import { depthAt } from './support.js'
import { projectBranch } from './growth.js'
import { growthScale } from './stages.js'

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

// Frontmost needles in a small brush around the strand. The cord can dip
// behind stray sprays, without being drawn through the centre of the tree.
function skin(surface, x, y) {
  const u = Math.round((0.5 + x / 80) * surface.width)
  const v = Math.round((1 - y / 100) * surface.height)
  let a = 0,
    b = 0,
    c = 0
  for (let j = -4; j <= 4; j += 2) {
    for (let i = -4; i <= 4; i += 2) {
      const d = depthAt(surface, u + i, v + j)
      if (d >= a) {
        c = b
        b = a
        a = d
      } else if (d >= b) {
        c = b
        b = d
      } else c = Math.max(c, d)
    }
  }
  return (c / 255 - 0.5) * 88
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
      Math.sin(angle * 1.3 + (seed % 11) + drift) * loop * 0.87
    const row = Math.floor(y)
    const r = radiiByHeight[row] + (radiiByHeight[row + 1] - radiiByHeight[row]) * (y - row)
    // The ends disappear into real boughs. The rest winds around the back,
    // where it is occluded by both the needles and the trunk in the depth buffer.
    const tuck = 0.69 + 0.31 * clamp(Math.min(i, samples - i) / 4, 0, 1)
    const x = Math.sin(angle) * r * 0.97 * tuck
    let z = front * (r + width * 0.23) * tuck
    if (surface && front > 0) {
      const d = skin(surface, x, y)
      if (d > 0) z = Math.max(z, Math.min(r + 6, d + width * 0.41) * tuck)
    }
    points.push({ x, y, z, front: front > 0.12 })
  }
  if (style.pins?.length) bindToBranches(points, model, style.pins, surface, width)
  // Soften the steps of the sampled depth map; retain the side silhouette.
  return points.map((p, i) => {
    if (!i || i === samples || !p.front) return p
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
// Saved clients and guests use the same positions without a depth readback.
const branchesByModel = new WeakMap()
function branches(model) {
  if (branchesByModel.has(model)) return branchesByModel.get(model)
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
function fitPins(model, pins) {
  const shoots = branches(model)
  const placed = []
  function nearest(pin, gap) {
    let best,
      score = Infinity
    for (const b of shoots) {
      const d = dist(b, pin)
      if (d > score || (d === score && b.z <= best.z)) continue
      if (placed.some((q) => dist(q.target, b) < gap)) continue
      score = d
      best = b
    }
    return best
  }
  const sites = pins.map((pin) => ({ pin, target: nearest(pin, 0) })).filter((s) => s.target)
  sites.sort((a, b) => dist(a.pin, a.target) - dist(b.pin, b.target))
  for (const site of sites) {
    if (placed.some((q) => dist(q.target, site.target) < 9)) {
      site.target = nearest(site.pin, 9) ?? nearest(site.pin, 7) ?? nearest(site.pin, 5) ?? site.target
    }
    placed.push(site)
  }
  return placed.sort((a, b) => a.pin.slot - b.pin.slot)
}
const project = (p) => ({ x: 50 + p.x / 0.8, y: 100 - p.y })

// Keep the anchors on the front half of the helix. Hide the two ends of the
// winding inside the foliage instead of offering detached handles.
export function strandAnchors(path, pins = []) {
  const handles = new Map()
  for (const { slot } of pins) {
    if (path[slot]) handles.set(slot, { slot, ...project(path[slot]), pinned: true })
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
    for (const k of [mid - 11, mid + 11, mid]) {
      if (k < start || k > stop) continue
      const p = project(path[k])
      if ([...handles.values()].some((h) => Math.abs(k - h.slot) < 8 || dist(h, p) < 9)) continue
      if (handles.size < 15) handles.set(k, { slot: k, ...p, pinned: false })
    }
    i = end
  }
  return [...handles.values()].sort((a, b) => a.slot - b.slot)
}

export function branchHooks(model, selected, handles) {
  if (!selected) return []
  const hooks = []
  const candidates = branches(model)
    .map((p) => {
      const d = dist(p, selected)
      // Prefer a nearby twig on this turn over pulling straight down through the next.
      const cost = d + Math.max(0, Math.abs(p.y - selected.y) - 6)
      return { ...p, d, cost }
    })
    .sort((a, b) => a.cost - b.cost)
  for (const p of candidates) {
    if (p.d < 9 || p.d > 23) continue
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
      const best = candidates.find(
        (p) =>
          p.d <= 32 && p.d >= 9 && handles.every((h) => h.slot === selected.slot || dist(p, h) >= gap),
      )
      if (best) return [{ x: best.x, y: best.y }]
    }
  }
  return hooks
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

function bindToBranches(path, model, pins, surface, width) {
  const knots = []
  for (const { pin, target } of fitPins(model, pins)) {
    const p = path[pin.slot]
    if (!p) continue
    const x = (target.x - 50) * 0.8,
      y = 100 - target.y
    const z = Math.max(target.z, surface ? skin(surface, x, y) - width * 0.11 : 0)
    knots.push({ slot: pin.slot, dx: x - p.x, dy: y - p.y, dz: z - p.z })
  }
  // Fade each adjustment to zero at the next hook, so moving a single
  // attachment cannot pull its neighbours off their selected branches.
  for (let k = 0; k < knots.length; k++) {
    const { slot, dx, dy, dz } = knots[k]
    const left = Math.min(15, slot - (knots[k - 1]?.slot ?? 0))
    const right = Math.min(15, (knots[k + 1]?.slot ?? path.length - 1) - slot)
    for (let i = slot - left + 1; i < slot + right; i++) {
      const p = path[i]
      const t = (i - slot) / (i < slot ? left : right)
      const weight = 0.5 + 0.5 * Math.cos(Math.PI * t)
      p.x += dx * weight
      p.y += dy * weight
      p.z += dz * weight
      if (i === slot) p.front = true
    }
  }
  if (surface)
    for (const p of path) {
      if (p.front) p.z = Math.max(p.z, skin(surface, p.x, p.y) + 0.11 * width)
    }
}
