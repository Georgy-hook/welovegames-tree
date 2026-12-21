import { randomInt } from 'node:crypto'
import { anchor, reach } from '../src/tree/attachments.js'

// Preserve the original placement if there is space. Otherwise choose a
// less crowded branch on the shared tree. The server persists the result.
export function findRoom(item, world) {
  const occupied = world.items.map((i) => anchor(i, world.height))
  const clearance = ({ x, y }) =>
    occupied.reduce((best, p) => Math.min(best, ((p.x - x) * 0.8) ** 2 + (p.y - y) ** 2), 1)
  if (item.x !== null && clearance(item) > 0.008) return { x: item.x, y: item.y }
  let best,
    score = -1
  for (let i = 0; i < 32; i++) {
    const y = randomInt(180, 841) / 1000
    const pos = { x: 0.5 + (reach(y) * randomInt(-940, 941)) / 1000, y }
    const space = clearance(pos)
    if (space > score) {
      best = pos
      score = space
    }
  }
  return best
}
