import { randomInt } from 'node:crypto'
import { anchor, reach } from '../src/tree/attachments.js'

// Keep accepting coordinates from older clients, but never start a new
// attachment or a world copy outside the current branch envelope.
export function branchPoint({ x, y }) {
  y = Math.max(0.17, Math.min(0.87, y))
  return { x: Math.max(0.5 - reach(y), Math.min(0.5 + reach(y), x)), y }
}

// Preserve the original placement if there is space. Otherwise choose a
// less crowded branch on the shared tree. The server persists the result.
export function findRoom(item, world, ownerHeight) {
  // The oldest decoration leaves when this one arrives. Its branch is available.
  const occupied = world.items.slice(-149).map((i) => anchor(i, world.height))
  function clearance({ x, y }, threshold) {
    let nearest = 1
    for (const p of occupied) {
      const dx = (p.x - x) * 0.8,
        dy = p.y - y
      const d = dx * dx + dy * dy
      // A closer neighbor can only reduce the score. Skip losing candidates early.
      if (d <= threshold) return d
      if (d < nearest) nearest = d
    }
    return nearest
  }
  if (item.x !== null) {
    // Placement coordinates use the height when the item was hung. Copy its current branch.
    const point = branchPoint(
      ownerHeight && ownerHeight !== item.placedHeight ? anchor(item, ownerHeight) : item,
    )
    if (clearance(point, 0.008) > 0.008) return point
  }
  let best,
    score = -1
  for (let i = 0; i < 32; i++) {
    const y = randomInt(180, 841) / 1000
    const pos = { x: 0.5 + (reach(y) * randomInt(-940, 941)) / 1000, y }
    if (!occupied.length) return pos
    const space = clearance(pos, score)
    if (space > score) {
      best = pos
      score = space
    }
  }
  return best
}
