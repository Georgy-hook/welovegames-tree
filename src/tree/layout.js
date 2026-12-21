import { anchor, reach } from './attachments.js'

// Positions remain in tree space, independent of screen, camera and zoom. Store
// coordinates are never altered when resolving overlaps in existing collections.
const distance2 = (a, b) => ((a.x - b.x) * 0.8) ** 2 + (a.y - b.y) ** 2
const inside = ({ x, y }) => y >= 0.17 && y <= 0.87 && Math.abs(x - 0.5) <= reach(y)
export function arrange(items, height, selected) {
  const hanging = items.filter((item) => item.x != null)
  const count = hanging.length + (selected && !hanging.some((item) => item.id === selected.id) ? 1 : 0)
  const diameter = Math.min(11, 54 / Math.sqrt(Math.max(1, count)))
  const gap = diameter * 0.008
  const gap2 = gap * gap
  const occupied = []
  let spaces
  function newSpaces() {
    // Stagger the rows to use the whole triangular crown on a crowded tree.
    const options = []
    for (let row = 0; row * gap * 0.87 <= 0.7; row++) {
      const y = 0.87 - row * gap * 0.87
      const step = gap / 0.8
      const offset = row % 2 ? 0.5 : 0
      const n = Math.floor(reach(y) / step + offset)
      for (let j = -n; j <= n; j++) {
        const point = { x: 0.5 + (j + offset) * step, y }
        if (inside(point) && !occupied.some((b) => distance2(point, b) < gap2 * 0.999))
          options.push(point)
      }
    }
    return options
  }
  function nearest(point, allowed) {
    if (!occupied.some((b) => distance2(point, b) < gap2 * 0.999)) return point
    spaces ??= newSpaces()
    let best = point,
      score = Infinity
    for (const option of spaces) {
      if (allowed && !allowed(option)) continue
      const d = distance2(option, point)
      if (d < score) {
        best = option
        score = d
      }
    }
    return best
  }
  const positions = hanging.map((item) => {
    const point = nearest(anchor(item, height))
    occupied.push(point)
    if (spaces) spaces = spaces.filter((candidate) => distance2(point, candidate) >= gap2 * 0.999)
    return { item, point }
  })
  let start
  if (selected) {
    const index = positions.findIndex(({ item }) => item.id === selected.id)
    if (index >= 0) {
      start = positions[index].point
      positions.splice(index, 1)
      occupied.splice(index, 1)
      spaces = undefined
    }
  }
  return { diameter, positions, nearest, start }
}

export function visiblePosition(pos, size, page, detail) {
  const edge = detail ? 0.965 / size - 0.06 : 1
  const y = Math.min(0.87, page ? edge : 1, Math.max(0.17, page ? 0 : 1 - edge, pos.y))
  return { x: Math.min(0.5 + reach(y), Math.max(0.5 - reach(y), pos.x)), y }
}
