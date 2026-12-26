import { shapes } from './baubles.mjs'

// A design travels with the ornament. The image stays out of inventory,
// tree and leaderboard packets, including copies on the community tree.
export const PAINT_PRICE = 450
export const PAINT_SIZE = 384
export const PAINT_WIDTH = 2 * PAINT_SIZE
export const PAINT_MAX = 150000
export const paintShapes = Object.freeze(shapes.filter((shape) => shape !== 'classic'))

const uuid = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}'
// The prefix travels in the existing key, including compressed live rows.
// Unprefixed UUIDs keep their original square artwork and resource URLs.
const painted = new RegExp('^paint_s?' + uuid + '$')
const resource = new RegExp('^/api/paint/s?' + uuid + '[.]webp$')
export const isPaintUrl = (src) => typeof src === 'string' && resource.test(src)
export const isPaint = (key) => typeof key === 'string' && painted.test(key)
export const isSurfaceUrl = (src) => isPaintUrl(src) && src.startsWith('/api/paint/s')
export const isSurface = (key) => isPaint(key) && key.startsWith('paint_s')
export const paintUrl = (key) => (isPaint(key) ? '/api/paint/' + key.slice(6) + '.webp' : '')

export function paintEntry(key, t) {
  if (!isPaint(key)) return null
  return {
    key,
    name: t('Авторский шарик', 'Hand-painted ornament'),
    image: paintUrl(key),
    price: PAINT_PRICE,
    rarity: 'legendary',
    painted: true,
    ...(isSurface(key) && { surface: true }),
  }
}
