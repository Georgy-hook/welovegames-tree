import { growth, projectBranch } from './growth.js'
import { anchor, reach } from './attachments.js'

// Normalized x and y span 80 and 100 world units respectively.
export const distance2 = (a, b) => ((a.x - b.x) * 0.8) ** 2 + (a.y - b.y) ** 2
export const inside = ({ x, y }) => y >= 0.17 && y <= 0.87 && Math.abs(x - 0.5) <= reach(y)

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
    result.push({
      base,
      dx,
      dy,
      branchIndex,
      front,
      rows,
      acrossX: (-dy * offset) / 0.8,
      acrossY: dx * 0.8 * offset,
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

// Keep the foremost hook where multiple branches project into one cell.
export function seats(model, diameter) {
  const cells = new Map()
  for (const b of boughs(model)) {
    for (let k = Math.ceil(steps * 0.16); k <= steps; k++) {
      for (let j = -b.rows; j <= b.rows; j++) {
        const p = seat(b, k / steps, j, diameter)
        if (!inside(p)) continue
        const key = Math.floor(p.x * 100) + 128 * Math.floor((p.y - diameter * p.scale * 0.004) * 125)
        if ((cells.get(key)?.depth ?? -1) < p.depth) cells.set(key, p)
      }
    }
  }
  return Array.from(cells.values())
}

// x is independent of ornament size. Invert it along each old shoot to
// recover the branch and fraction even after the inventory size changed.
function recover(item, past, diameter) {
  let best,
    error = Infinity
  for (const b of past) {
    if (Math.abs(item.x - 0.5) > Math.abs(b.dx) + Math.abs(b.acrossX) * b.rows + 1e-10) continue
    for (let row = -b.rows; row <= b.rows; row++) {
      const t = Math.round(((item.x - b.base.x - row * b.acrossX) / b.dx) * steps) / steps
      if (!(t >= 0.16 && t <= 1)) continue
      const p = seat(b, t, row, diameter)
      if (Math.abs(p.x - item.x) > 1e-10) continue
      const d = Math.abs(item.y - p.y)
      if (d < error && d <= 0.04) {
        best = { branchIndex: b.branchIndex, t, row }
        error = d
      }
    }
  }
  return best
}

// At most 150 shared ornaments can arrive from different growth stages.
// Keep only projected boughs, independent of tint, day or player identity.
const oldBoughs = new Map()
function atHeight(model, height) {
  if (height === model.height) return boughs(model)
  const key = [model.seed, model.species, height].join('/')
  let result = oldBoughs.get(key)
  if (result) oldBoughs.delete(key)
  else {
    result = boughs(growth({ ...model, height }))
    if (oldBoughs.size >= 160) oldBoughs.delete(oldBoughs.keys().next().value)
  }
  oldBoughs.set(key, result)
  return result
}

export function growthTargets(items, model, diameter) {
  const now = new Map(boughs(model).map((b) => [b.branchIndex, b]))
  const history = new Map()
  return items.map((item) => {
    const height = item.placedHeight || model.height
    if (!history.has(height)) history.set(height, atHeight(model, height))
    const old = recover(item, history.get(height), diameter)
    if (!old || !now.has(old.branchIndex)) return anchor(item, model.height)
    return seat(now.get(old.branchIndex), old.t, old.row, diameter)
  })
}
