import { anchor, reach } from './attachments.js'
import { growth } from './growth.js'
import { distance2, growthTargets, seats, inside } from './perches.js'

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

// Reuse the same free list throughout a drag. A move releases its old
// footprint only after the other decorations have found their places.
function pack(hanging, targets, selected, options, diameter, legacy) {
  // 80% width, plus room for independent sway of 5% per bauble.
  const gap2 = (diameter * 0.0089) ** 2
  const occupied = []
  const free = options.slice()
  const clear = (p) => occupied.every((q) => distance2(p, q) >= gap2)
  function take(point) {
    occupied.push(point)
    let n = 0
    for (const q of free) if (distance2(q, point) >= gap2) free[n++] = q
    free.length = n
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
    const point = closest(free, targets[i])
    if (!point) return
    take(point)
    positions[i].point = point
  }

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
    take(replacement)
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
  function nearest(point, allowed) {
    if (legacy && (!allowed || allowed(point)) && clear(point)) return point
    return closest(free, point, allowed) ?? closest(free, point)
  }
  return { diameter, positions, nearest, start }
}

const areas = new WeakMap()

export function arrange(items, height, selected, model) {
  const hanging = items.filter((item) => item.x != null)
  const count = hanging.length + (selected && !hanging.some((item) => item.id === selected.id) ? 1 : 0)
  if (model && !count) return { diameter: 10, positions: [], nearest: (p) => p }
  const tree = model ?? growth({ height })
  // Estimate the area from the projected canopy, so the narrowest
  // saplings need not squeeze as many ornaments into the same row.
  if (!areas.has(tree)) areas.set(tree, seats(tree, 2).length)
  const coverage = areas.get(tree)
  const size = Math.min(44, Math.sqrt(coverage) * 0.68)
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
