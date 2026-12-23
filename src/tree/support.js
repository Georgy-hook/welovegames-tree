import { clearance, neighbourhood } from './perches.js'

// In the 80 × 100 camera frame the sleeve settles just below the snowy
// ring of shoots. Picking, the visible ferrule and its hit target agree.
export const seatY = 82.9

// The depth map is an exact camera projection of the current fir. It includes
// the bends, scale-to-fit transform, alpha cutouts and the terminal bud.
export function depthAt(map, x, y) {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return 0
  return map.pixels[4 * (y * map.width + x) + 3]
}

// Ignore a lone needle above the crown. Centre the foot on the first
// sturdy cluster around the leader, including the part inside the socket.
export function leader(map) {
  if (!map) return { x: 0.5, y: 0.127 }
  if (map.leader) return map.leader
  const mid = map.width / 2
  for (let y = 24; y < 83; y++) {
    let count = 0,
      total = 0
    for (let row = y; row < y + 4; row++) {
      for (let x = mid - 6; x <= mid + 6; x++) {
        if (depthAt(map, x, row)) {
          total += x + 0.5
          count++
        }
      }
    }
    if (count >= 15) {
      // Seat the ferrule below the tip where several needles meet rather
      // than balancing it on a single projecting strand.
      const centre = Math.floor(total / count)
      for (let row = y + 23; row > y; row--) {
        for (const offset of [0, -1, 1, -2, 2, -3, 3]) {
          if (support(map, centre + offset, row))
            return { x: (centre + offset + 0.5) / map.width, y: row / map.height }
        }
      }
      return { x: total / count / map.width, y: (y + 3) / map.height }
    }
  }
  return { x: 0.5, y: 0.127 }
}

function support(map, x, y) {
  const centre = depthAt(map, x, y)
  if (!centre) return false
  let neighbours = 0
  if (depthAt(map, x - 1, y)) neighbours++
  if (depthAt(map, x + 1, y)) neighbours++
  if (depthAt(map, x, y - 1)) neighbours++
  if (depthAt(map, x, y + 1)) neighbours++
  return neighbours >= 2
}

// Use the very same rounding for the search and the final eyelet. Converting
// to world Y and back can round a pixel on a needle down into empty space.
export function hookPixel(map, point, diameter) {
  const side = diameter * 0.01 * map.width * (point.scale ?? 1)
  return { side, x: Math.floor(point.x * map.width), y: Math.floor(point.y * map.height - side / 2) }
}

// 0, -1, 1, -2, 2, ...
const offset = (i) => (i % 2 ? -(i + 1) / 2 : i / 2)

// Resolve the hooks in the same order on both render paths. Later toys
// see the corrected positions of earlier ones, just as on the server.
export function seatOnNeedles(surface, positions, diameter) {
  if (!surface) return positions
  const occupied = positions.map((row) => row.point)
  return positions.map(({ item, point }, i) => {
    occupied[i] = attach(surface, point, diameter, occupied)
    return { item, point: occupied[i] }
  })
}

// Keep saved branches and multiplayer coordinates stable. Only bridge gaps
// between theoretical perches and real needles, and never move onto a neighbour.
export function attach(map, point, diameter, occupied) {
  if (!map) return point
  const { side, x, y } = hookPixel(map, point, diameter)
  // The sleeve hides the very top of the leader from the player but not
  // from the depth pass. Keep the loop on the first exposed spray below it.
  const belowLip = Math.ceil(map.height * (1 - seatY / 100) + side * 0.18)
  const shoulder = map.width * 0.022 + side * 0.13
  const clearOfSleeve = (u, v) => v >= belowLip || Math.abs(u - map.width / 2) > shoulder
  if (clearOfSleeve(x, y) && support(map, x, y)) return point
  let best = Infinity,
    match
  const reach = Math.ceil(Math.max(8, side * 0.95))
  // A move onto a real needle must respect the same neighbour rules as
  // the projected branches, including the other half of a close pair.
  const clear = clearance(
    occupied.filter((q) => q !== point),
    (diameter * 0.0084) ** 2,
    neighbourhood(diameter) ** 2,
  )
  // Visit rows from the hook outwards. A nearer support cuts off both
  // tails of the disc. Ties still go to the topmost, then leftmost pixel.
  let bestRow = Infinity
  for (let i = 0; i <= 2 * reach; i++) {
    const dy = offset(i)
    if (dy * dy > best) break
    for (let j = 0; j <= 2 * reach; j++) {
      const dx = offset(j)
      const d = dx * dx + dy * dy
      if (d > best || d > reach * reach || (d === best && dy >= bestRow)) break
      if (!clearOfSleeve(x + dx, y + dy) || !support(map, x + dx, y + dy)) continue
      const u = (x + dx + 0.5) / map.width,
        v = (y + dy + 0.5 + side / 2) / map.height
      if (v < 0.162 || v > 0.89) continue
      if (!clear({ x: u, y: v })) continue
      best = d
      bestRow = dy
      match = { ...point, x: u, y: v }
    }
  }
  return match ?? point
}
