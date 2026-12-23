import { growth, projectBranch } from './growth.js'
import { anchor, reach } from './attachments.js'

// Normalized x and y span 80 and 100 world units respectively.
export const distance2 = (a, b) => ((a.x - b.x) * 0.8) ** 2 + (a.y - b.y) ** 2
export const inside = ({ x, y }) => y >= 0.17 && y <= 0.87 && Math.abs(x - 0.5) <= reach(y)

// Diameter is a percentage of the 80-unit-wide view. Reserve another 8%
// per pendulum for the horizontal excursion of the body around its eyelet.
export const MAX_OVERLAP = 0.3
export const minGap = (diameter) => diameter * 0.008 * (1 - MAX_OVERLAP + 2 * 0.08)
export const neighbourhood = (diameter) => diameter * 0.008 * 1.45

// Two neighbours can hang close together. A third would form a clump,
// even on the far side of the pair where it touches just one of them.
export function clearance(occupied, gap2, neighbourhood2, paired) {
  return (point) => {
    let neighbour = false
    for (const p of occupied) {
      const d = distance2(point, p)
      if (d >= neighbourhood2) continue
      if (d < gap2 || neighbour) return false
      const taken = paired
        ? paired.has(p)
        : occupied.some((q) => p !== q && distance2(p, q) < neighbourhood2)
      if (taken) return false
      neighbour = true
    }
    return true
  }
}

// Sample the front of each whorl, including half a needle spray beyond
// the wood. Each row is parallel to the spine, offset into its side shoots.
// Keep the same fractions as the branch lengthens. A player may save a grown
// ornament again in place, and the next load must be able to recover it too.
const steps = 32
const cache = new WeakMap()
function boughs(model) {
  if (cache.has(model)) return cache.get(model)
  const result = []
  model.branches.forEach((b, branchIndex) => {
    const front = Math.cos(b.yaw)
    if (b.pitch < 1 || front < 0) return
    const base = projectBranch(b, 0)
    const tip = projectBranch(b, 1 + (0.5 * b.needles) / b.length)
    const dx = tip.x - base.x,
      dy = tip.y - base.y
    const span = Math.hypot(dx * 0.8, dy)
    if (span < 0.001) return
    const rows = Math.max(1, Math.round(b.needles / 3))
    const offset = (b.needles * 0.004) / (span * rows)
    const acrossX = (-dy * offset) / 0.8
    const acrossY = dx * 0.8 * offset
    // Conservative bounds of the shoot including its outer rows. Recovery
    // accepts horizontal roundoff and up to 0.04 vertical displacement.
    const padX = Math.abs(acrossX) * rows + 1e-10
    const padY = Math.abs(acrossY) * rows + 0.040000000001
    result.push({
      base,
      minX: base.x + Math.min(dx * 0.16, dx) - padX,
      maxX: base.x + Math.max(dx * 0.16, dx) + padX,
      minY: base.y + Math.min(dy * 0.16, dy) - padY,
      maxY: base.y + Math.max(dy * 0.16, dy) + padY,
      dx,
      dy,
      branchIndex,
      front,
      rows,
      acrossX,
      acrossY,
    })
  })
  cache.set(model, result)
  return result
}

function seat(b, t, row, diameter) {
  const depth = t * b.front
  const scale = 0.9 + 0.1 * depth
  const x = b.base.x + b.dx * t + row * b.acrossX
  const y = b.base.y + b.dy * t + row * b.acrossY + diameter * scale * 0.004
  return { x, y, depth, branchIndex: b.branchIndex, t, scale }
}

// Keep the foremost hook in each cell, in order of first encounter.
// Inside the canopy 0 < x,y < 1 and the vertical shift is < 0.05.
// A zero sentinel leaves the first result at index one in the lookup table.
function sample(model, diameter, countOnly) {
  const cells = new Uint16Array(128 * 128)
  const result = []
  let count = 0
  for (const b of boughs(model)) {
    for (let k = Math.ceil(steps * 0.16); k <= steps; k++) {
      const t = k / steps
      const depth = t * b.front
      const scale = 0.9 + 0.1 * depth
      const shift = diameter * scale * 0.004
      const cx = b.base.x + b.dx * t
      const cy = b.base.y + b.dy * t
      for (let j = -b.rows; j <= b.rows; j++) {
        const x = cx + j * b.acrossX
        const y = cy + j * b.acrossY + shift
        if (!(y >= 0.17 && y <= 0.87 && Math.abs(x - 0.5) <= reach(y))) continue
        // Both cell coordinates are positive and fit in seven bits, so
        // integer truncation is floor and the row stride is 128.
        const key = ((x * 100) | 0) + (((y - shift) * 125) << 7)
        const index = cells[key]
        if (!index) {
          cells[key] = ++count
          if (!countOnly) result.push({ x, y, depth, branchIndex: b.branchIndex, t, scale })
          continue
        }
        if (countOnly) continue
        const previous = result[index - 1]
        if (previous.depth < depth) {
          previous.x = x
          previous.y = y
          previous.depth = depth
          previous.branchIndex = b.branchIndex
          previous.t = t
          previous.scale = scale
        }
      }
    }
  }
  return countOnly ? count : result
}

export const seats = (model, diameter) => sample(model, diameter, false)
export const coverage = (model) => sample(model, 2, true)

// x is independent of ornament size. Invert it along each old shoot to
// recover the branch and fraction even after the inventory size changed.
// The shared feed reuses saved coordinates even across fresh JSON snapshots.
// Cache only the horizontal matches, scoped to the exact old projection.
// Diameter still changes the vertical error and can change the winning row.
const matches = new WeakMap()
function candidates(past, { x, y }, diameter) {
  let index = matches.get(past)
  if (!index) {
    index = new Map()
    matches.set(past, index)
  }
  const cached = index.get(x)
  if (cached && cached.y === y && cached.max >= diameter) return cached.result
  // Cover even the largest first ornament when collecting candidate rows.
  const max = Math.max(11, diameter)
  const result = []
  for (const b of past) {
    if (y < b.minY || y > b.maxY + max * 0.004 || x < b.minX || x > b.maxX) continue
    for (let row = -b.rows; row <= b.rows; row++) {
      const t = Math.round(((x - b.base.x - row * b.acrossX) / b.dx) * steps) / steps
      if (!(t >= 0.16 && t <= 1)) continue
      if (Math.abs(b.base.x + b.dx * t + row * b.acrossX - x) <= 1e-10) result.push({ b, t, row })
    }
  }
  // Limit retained history even if every drag picks a different x.
  if (!cached && index.size >= 160) index.delete(index.keys().next().value)
  index.set(x, { y, max, result })
  return result
}

function recover(item, past, diameter) {
  let best,
    error = Infinity
  for (const { b, t, row } of candidates(past, item, diameter)) {
    if (item.y < b.minY || item.y > b.maxY + diameter * 0.004) continue
    const d = Math.abs(item.y - seat(b, t, row, diameter).y)
    if (d < error && d <= 0.04) {
      best = { branchIndex: b.branchIndex, t, row }
      error = d
    }
  }
  return best
}

// Up to 150 shared ornaments can arrive from different growth stages.
// Keep only projected boughs, independent of tint, day or player identity.
const oldBoughs = new Map()
const projectionKey = (model, height) => [model.seed, model.species, height].join('/')

function remember(key, projection) {
  oldBoughs.delete(key)
  oldBoughs.set(key, projection)
  if (oldBoughs.size > 160) oldBoughs.delete(oldBoughs.keys().next().value)
  return projection
}

// Only the canonical server model is safe to retain as a historical version.
// A draw in progress can have the same height and different branch lengths.
export function rememberPlacement(model) {
  remember(projectionKey(model, model.height), boughs(model))
}

function atHeight(model, height) {
  if (height === model.height) return boughs(model)
  const key = projectionKey(model, height)
  return remember(key, oldBoughs.get(key) ?? boughs(growth({ ...model, height }, { lights: false })))
}

export function growthTargets(items, model, diameter) {
  const now = new Map(boughs(model).map((b) => [b.branchIndex, b]))
  const history = new Map()
  let previous, old
  return items.map((item) => {
    const height = item.placedHeight || model.height
    if (!history.has(height)) history.set(height, atHeight(model, height))
    if (
      !previous ||
      previous.x !== item.x ||
      previous.y !== item.y ||
      previous.placedHeight !== item.placedHeight
    ) {
      old = recover(item, history.get(height), diameter)
      previous = item
    }
    if (!old || !now.has(old.branchIndex)) return anchor(item, model.height)
    return seat(now.get(old.branchIndex), old.t, old.row, diameter)
  })
}
