import { anchor, reach } from './attachments.js'
import { growth } from './growth.js'
import { distance2, growthTargets, seats, inside, coverage } from './perches.js'

function closest(options, point, allowed) {
  let best,
    score = Infinity
  for (const option of options) {
    const d = distance2(option, point)
    if (d < score && (!allowed || allowed(option))) {
      best = option
      score = d
      if (score === 0) break
    }
  }
  return best
}

// Group hooks in 5 × 5 world-unit squares. Removal can swap indices
// within a square because distance ties use the original sampling order.
function hookGrid(options, gap2) {
  const cells = new Array(16 * 20)
  const active = []
  for (let i = 0; i < options.length; i++) {
    const p = options[i]
    const x = Math.floor(p.x * 16)
    const y = Math.floor(p.y * 20)
    const key = y * 16 + x
    if (!cells[key]) {
      const cell = { x: (x + 0.5) / 16, y: (y + 0.5) / 20, indices: [] }
      cells[key] = cell
      active.push(cell)
    }
    cells[key].indices.push(i)
  }
  const radius = Math.ceil(Math.sqrt(gap2) * 20)
  function remove(point) {
    const x = Math.floor(point.x * 16)
    const y = Math.floor(point.y * 20)
    for (let row = Math.max(0, y - radius); row <= Math.min(19, y + radius); row++) {
      for (let col = Math.max(0, x - radius); col <= Math.min(15, x + radius); col++) {
        const cell = cells[row * 16 + col]
        if (!cell) continue
        const ids = cell.indices
        for (let i = ids.length - 1; i >= 0; i--) {
          if (distance2(options[ids[i]], point) < gap2) {
            ids[i] = ids[ids.length - 1]
            ids.pop()
          }
        }
      }
    }
  }
  function find(point) {
    let best = -1,
      score = Infinity
    for (const cell of active) {
      if (!cell.indices.length) continue
      // Slightly expand the bounds for floating-point rounding at edges.
      const dx = Math.max(0, Math.abs(point.x - cell.x) * 0.8 - 0.025000000001)
      const dy = Math.max(0, Math.abs(point.y - cell.y) - 0.025000000001)
      if (dx * dx + dy * dy > score) continue
      for (const i of cell.indices) {
        const d = distance2(options[i], point)
        if (d < score || (d === score && i < best)) {
          best = i
          score = d
        }
      }
    }
    return options[best]
  }
  function remaining() {
    const available = new Uint8Array(options.length)
    for (const cell of active) for (const i of cell.indices) available[i] = 1
    return options.filter((_, i) => available[i])
  }
  return { remove, find, remaining }
}

// Reuse the same free list throughout a drag. A move releases its old
// footprint only after the other decorations have found their places.
function pack(hanging, targets, selected, options, diameter, legacy) {
  // 80% width, plus room for independent sway of 5% per bauble.
  const gap2 = (diameter * 0.0089) ** 2
  const occupied = []
  const grid = hookGrid(options, gap2)
  const clear = (p) => occupied.every((q) => distance2(p, q) >= gap2)
  function take(point) {
    occupied.push(point)
    grid.remove(point)
  }
  // An exact saved spot wins over automatic repairs to old or stacked
  // placements, including when a new item precedes them in inventory.
  const positions = hanging.map((item) => ({ item }))
  const priority = targets.map((_, i) => i)
  const error = (i) => distance2(targets[i], hanging[i])
  if (!legacy) priority.sort((a, b) => error(a) - error(b))
  for (const i of priority) {
    const point = targets[i]
    if ((legacy || (point.branchIndex != null && inside(point))) && clear(point)) {
      take(point)
      positions[i].point = point
    }
  }
  for (let i = 0; i < positions.length; i++) {
    if (positions[i].point) continue
    const point = grid.find(targets[i])
    if (!point) return
    take(point)
    positions[i].point = point
  }

  const free = grid.remaining()
  // Only when a whole camera page is full, relocate its least faithful
  // match to the other page. Leave the released hook for the preview.
  for (const visible of [(p) => p.y <= 0.51, (p) => p.y >= 0.49]) {
    if (free.some(visible)) continue
    const index = priority.findLast((i) => visible(positions[i].point))
    if (index == null) return
    const release = positions[index].point
    const replacement = closest(free, release)
    if (!replacement) return
    occupied.splice(occupied.indexOf(release), 1)
    occupied.push(replacement)
    let n = 0
    for (const q of free) if (distance2(q, replacement) >= gap2) free[n++] = q
    free.length = n
    positions[index].point = replacement
    free.push(release)
  }
  if (!free.some((p) => p.y <= 0.51)) return
  let start
  if (selected) {
    const index = positions.findIndex(({ item }) => item.id === selected.id)
    if (index >= 0) {
      start = positions[index].point
      positions.splice(index, 1)
      occupied.splice(occupied.indexOf(start), 1)
      for (const p of options) if (distance2(p, start) < gap2 && clear(p)) free.push(p)
      free.push(start)
    }
  }
  return { diameter, positions, nearest: preview(free, legacy && clear), start }
}

// Only keep the final list during pointer moves, not the packing grid.
function preview(free, clear) {
  return (point, allowed) => {
    if (clear && (!allowed || allowed(point)) && clear(point)) return point
    return closest(free, point, allowed) ?? closest(free, point)
  }
}

const areas = new WeakMap()

export function arrange(items, height, selected, model) {
  const hanging = items.filter((item) => item.x != null)
  const count = hanging.length + (selected && !hanging.some((item) => item.id === selected.id) ? 1 : 0)
  if (model && !count) return { diameter: 10, positions: [], nearest: (p) => p }
  const tree = model ?? growth({ height })
  // Estimate the area from the projected canopy, so the narrowest
  // saplings need not squeeze as many ornaments into the same row.
  if (!areas.has(tree)) areas.set(tree, coverage(tree))
  const size = Math.min(44, Math.sqrt(areas.get(tree)) * 0.68)
  let diameter = Math.min(10.2 - Math.min(20, count) * 0.04, size / Math.sqrt(Math.max(1, count)))
  for (let attempt = 0; attempt < 15; attempt++) {
    const targets = model
      ? growthTargets(hanging, model, diameter)
      : hanging.map((item) => anchor(item, height))
    const options = seats(tree, diameter)
    const result = pack(
      hanging,
      targets,
      selected,
      model ? options : options.map(({ x, y }) => ({ x, y })),
      diameter,
      !model,
    )
    if (result) return result
    diameter *= 0.88
  }
  throw new RangeError('No visible branch space for this inventory')
}

export function visiblePosition(pos, size, page, detail) {
  const edge = detail ? 0.965 / size - 0.06 : 1
  const y = Math.min(0.87, page ? edge : 1, Math.max(0.17, page ? 0 : 1 - edge, pos.y))
  return { x: Math.min(0.5 + reach(y), Math.max(0.5 - reach(y), pos.x)), y }
}
