import { anchor, reach } from './attachments.js'
import { growth } from './growth.js'
import { visibleBand } from './cameraMath.js'
import {
  distance2,
  growthTargets,
  seats,
  nearbySeats,
  inside,
  coverage,
  clearance,
  minGap,
  neighbourhood,
} from './perches.js'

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
function hookGrid(options, gap2, neighbourhood2) {
  const cells = new Array(16 * 20)
  const active = []
  const neighbours = new Uint8Array(options.length)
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
  const radius = Math.ceil(Math.sqrt(neighbourhood2) * 20)
  function remove(point, paired) {
    const x = Math.floor(point.x * 16)
    const y = Math.floor(point.y * 20)
    for (let row = Math.max(0, y - radius); row <= Math.min(19, y + radius); row++) {
      for (let col = Math.max(0, x - radius); col <= Math.min(15, x + radius); col++) {
        const cell = cells[row * 16 + col]
        if (!cell) continue
        const ids = cell.indices
        for (let i = ids.length - 1; i >= 0; i--) {
          const d = distance2(options[ids[i]], point)
          if (d >= neighbourhood2) continue
          if (paired || d < gap2 || neighbours[ids[i]]) {
            ids[i] = ids[ids.length - 1]
            ids.pop()
          } else neighbours[ids[i]] = 1
        }
      }
    }
  }
  function find(point) {
    let best = -1,
      score = Infinity
    function search(cell) {
      if (!cell?.indices.length) return
      // Slightly expand the bounds for floating-point rounding at edges.
      const dx = Math.max(0, Math.abs(point.x - cell.x) * 0.8 - 0.025000000001)
      const dy = Math.max(0, Math.abs(point.y - cell.y) - 0.025000000001)
      if (dx * dx + dy * dy > score) return
      for (const i of cell.indices) {
        const d = distance2(options[i], point)
        if (d < score || (d === score && i < best)) {
          best = i
          score = d
        }
      }
    }
    // Outside the surrounding nine cells every hook is at least five
    // world units away. Keep the full search for ties and crowded edges.
    const x = Math.floor(point.x * 16)
    const y = Math.floor(point.y * 20)
    for (let row = Math.max(0, y - 1); row <= Math.min(19, y + 1); row++) {
      for (let col = Math.max(0, x - 1); col <= Math.min(15, x + 1); col++) search(cells[row * 16 + col])
    }
    if (score >= 0.05 ** 2 - 1e-12) {
      for (const cell of active) search(cell)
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

function availableHooks(options, diameter, view) {
  const gap2 = minGap(diameter) ** 2
  const neighbourhood2 = neighbourhood(diameter) ** 2
  const occupied = []
  const paired = new Set()
  let grid = options && hookGrid(options, gap2, neighbourhood2)
  const clear = clearance(occupied, gap2, neighbourhood2, paired)
  function take(point, check = false) {
    // A hook with no neighbour is necessarily clear. Don't walk the
    // occupied list twice for every free spot on a mature tree.
    let other
    for (const p of occupied) {
      if (distance2(p, point) >= neighbourhood2) continue
      other = p
      break
    }
    if (other) {
      if (check && !clear(point)) return false
      paired.add(other)
      paired.add(point)
      grid?.remove(other, true)
    }
    occupied.push(point)
    grid?.remove(point, !!other)
    return true
  }
  if (!view) return { ...grid, clear, take }

  // Watching a mature tree usually needs at most a couple of repairs.
  // Search locally for a small repair set until a move crosses the window.
  function find(target, repairs) {
    if (!grid) {
      // A mutation can displace an entire crown. If the grid will be
      // needed anyway, skip the three speculative local samples.
      if (repairs <= 3) {
        const radius = 0.05
        const local = closest(nearbySeats(view, diameter, target, radius), target, clear)
        if (local && distance2(local, target) <= radius ** 2) return local
      }
      // A paired point removes its entire neighbourhood, so replay its
      // final footprint once, in the same order as the initial reservations.
      grid = hookGrid(seats(view, diameter), gap2, neighbourhood2)
      for (const point of occupied) grid.remove(point, paired.has(point))
    }
    return grid.find(target)
  }
  return { find, clear, take }
}

// Reuse the same free list throughout a drag. A move releases its old
// footprint only after the other decorations have found their places.
function pack(hanging, targets, selected, options, diameter, legacy, view) {
  let grid = availableHooks(options, diameter, view)
  // An exact saved spot wins over automatic repairs to old or stacked
  // placements, including when a new item precedes them in inventory.
  const positions = hanging.map((item) => ({ item }))
  const repairs = []
  const priority = targets.map((_, i) => i)
  const error = (i) => distance2(targets[i], hanging[i])
  if (!legacy) priority.sort((a, b) => error(a) - error(b))
  let displaced = positions.length
  for (const i of priority) {
    const point = targets[i]
    if ((legacy || (point.branchIndex != null && inside(point))) && grid.take(point, true)) {
      positions[i].point = point
      displaced--
    }
  }
  for (let i = 0; i < positions.length; i++) {
    if (positions[i].point) continue
    const point = grid.find(targets[i], displaced)
    if (!point) return
    grid.take(point)
    positions[i].point = point
    if (selected && selected.id !== hanging[i].id) repairs.push(positions[i])
  }

  if (view) return { diameter, positions }

  // A full camera page is not a full tree. Show the closest available
  // branch on the other page rather than moving an existing ornament.
  let start
  if (selected) {
    const index = positions.findIndex(({ item }) => item.id === selected.id)
    if (index >= 0) {
      start = positions[index].point
      positions.splice(index, 1)
      grid = availableHooks(options, diameter)
      for (const { point } of positions) grid.take(point)
    }
  }
  const free = grid.remaining()
  if (start) free.push(start)
  // An idle tree needs no spare hook. In particular, storing the last
  // preview cannot force a smaller diameter just to reserve another spot.
  if (selected && !free.length) return
  const nearest = preview(free, legacy && grid.clear)
  const clear = grid.clear
  // Give the glowing ring breathing room, even if a tight manual placement
  // would fit. Once the tree is crowded, any legal branch is a useful hint.
  function alternative(point, allowed) {
    const margin2 = (diameter * 0.008 * 1.65) ** 2
    const roomy = (p) =>
      (!allowed || allowed(p)) && positions.every(({ point }) => distance2(p, point) >= margin2)
    return closest(free, point, roomy) ?? nearest(point, allowed)
  }
  // The same branch query serves the browser and the server. An empty
  // space between shoots can snap, but an occupied shoot needs consent.
  function blocked(point) {
    if (!clear(point)) return true
    const hook = nearest(point)
    if (!hook) return true
    if (distance2(hook, point) < 1e-14) return false
    const intended = closest(options, point)
    return !clear(intended) && distance2(intended, hook) > (diameter * 0.003) ** 2
  }
  function suggest(allowed) {
    if (!positions.length) return nearest({ x: 0.5, y: 0.55 }, allowed)
    let best,
      score = -1
    for (const p of free) {
      if (allowed && !allowed(p)) continue
      let space = Infinity
      for (const { point } of positions) {
        space = Math.min(space, distance2(p, point))
        if (space <= score) break
      }
      if (space > score) {
        best = p
        score = space
      }
    }
    return best ?? (allowed ? suggest() : undefined)
  }
  return { diameter, positions, nearest, start, blocked, suggest, alternative, repairs }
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
  return layout(items, height, selected, model)
}

// Spectators need identical hanging positions, without the spare hooks
// and placement queries kept alive for a drag.
export function arrangeView(items, model) {
  return layout(items, model.height, null, model, true)
}

function layout(items, height, selected, model, viewOnly = false) {
  const hanging = items.filter((item) => item.x != null)
  const count = hanging.length + (selected && !hanging.some((item) => item.id === selected.id) ? 1 : 0)
  if (model && !count) {
    const empty = { diameter: 10, positions: [] }
    return viewOnly ? empty : { ...empty, nearest: (p) => p }
  }
  const tree = model ?? growth({ height })
  // Estimate the area from the projected canopy, so the narrowest
  // saplings need not squeeze as many ornaments into the same row.
  if (!areas.has(tree)) areas.set(tree, coverage(tree))
  // Keep the first few ornaments large. As more tiers fill, reserve enough
  // slack that a move won't cause a sudden change in everyone else's size.
  const fill = Math.max(0, Math.min(1, (count - 30) / 50))
  const size = Math.min(44, Math.sqrt(areas.get(tree)) * (0.68 - 0.09 * fill))
  let diameter = Math.min(10.2 - Math.min(20, count) * 0.04, size / Math.sqrt(Math.max(1, count)))
  for (let attempt = 0; attempt < 16; attempt++) {
    // At 0.25 a neighbourhood spans < 0.008 in each direction including
    // the depth offset. It can cover at most four sampled cells. Even the
    // narrowest saplings have more than 4 × 150 cells. This last pass also
    // protects migrated saves, whose old bag could hold 500 decorations.
    if (attempt === 15) diameter = Math.min(diameter, 0.25)
    const targets = model
      ? growthTargets(hanging, model, diameter)
      : hanging.map((item) => anchor(item, height))
    const options = viewOnly ? null : seats(tree, diameter)
    const result = pack(
      hanging,
      targets,
      selected,
      model ? options : options.map(({ x, y }) => ({ x, y })),
      diameter,
      !model,
      viewOnly ? tree : null,
    )
    if (result) return result
    diameter *= 0.88
  }
  throw new RangeError('Invalid canopy or inventory outside the supported tree sizes')
}

export function visiblePosition(pos, size, page, detail) {
  const [top, bottom] = visibleBand(size, page, detail)
  const y = Math.min(0.87, bottom, Math.max(0.17, top, pos.y))
  return { x: Math.min(0.5 + reach(y), Math.max(0.5 - reach(y), pos.x)), y }
}
