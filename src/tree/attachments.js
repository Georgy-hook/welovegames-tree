import { tiers } from './growth.js'
export const reach = (y) => 0.055 + 0.405 * y
export function anchor(item, height) {
  // The tier number and horizontal fraction along a bough survive growth.
  const y = 0.87 - ((0.87 - item.y) * (tiers(item.placedHeight || height) - 1)) / (tiers(height) - 1)
  return { x: 0.5 + ((item.x - 0.5) * reach(y)) / reach(item.y), y }
}
