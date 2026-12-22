import { ease } from './math.js'

// Left and right reach from the mark (including the keeper's keyed walk
// during the gesture and the fox peeking either side), then standing height.
// Values are in scene sizes, not the transparent square of the asset.
const reach = {
  'keeper-hello': [0.64, 0.56, 1.45],
  'keeper-tea': [0.69, 0.61, 1.45],
  'keeper-window': [0.84, 0.65, 1.45],
  'fox-hide': [0.77, 0.77, 1.18],
  'fox-star': [0.68, 0.51, 1.19],
}

export function visitorStop(id, side, layout, { rail, treeWidth, gramophone, dock }) {
  const { w, h, top, floor, stop, size, slope: path } = layout
  const original = { stop, size, floor }
  if (id === 'fox-lantern' && size && gramophone?.right > gramophone?.left) {
    // The lantern crosses both banks in either direction. A local bend
    // passes the horn, returning to the painted path before the far bank.
    const bottom = gramophone.bottom - top
    const room = h - bottom - 10
    if (bottom + size > floor && room > 0) {
      const width = Math.max(size * 0.8, Math.min(size, room))
      const rise = Math.min(width * 0.45, bottom + width - floor)
      const bush = rail ? w * 0.098 : 0
      return {
        ...original,
        size: width,
        slope(x) {
          const slope = path(x)
          const into = ease((x - bush) / Math.max(width, gramophone.left - bush))
          const out = ease((gramophone.right + 1.7 * width - x) / (1.45 * width))
          return slope + into * out * Math.max(0, Math.min(rise, h - 6 - floor - slope))
        },
      }
    }
  }
  if (!Object.hasOwn(reach, id) || !size) return original
  const [outside, inside, tall] = reach[id]
  const gap = Math.min(7, size * 0.08)
  // The camera is mirrored on a right-hand entrance. Only that bank can
  // be shortened by chat. In portrait the path crosses higher on the fir.
  const edge = Math.max(rail, side === 'right' && dock != null ? w - dock : 0) + gap
  const spread = rail ? 0.36 + 0.08 * ease((w / h - 1) / 0.8) : 0.35 + 0.035 * ease((w / h - 0.9) / 0.25)
  const tree = w / 2 - treeWidth * spread - gap

  function fit(start, end, limit = size) {
    const scale = Math.min(limit, (end - start) / (outside + inside))
    if (scale <= 0) return null
    const mark = Math.max(start + outside * scale, Math.min(end - inside * scale, stop))
    return { stop: mark, size: scale, floor }
  }

  const open = fit(edge, tree)
  if (!open) return original
  if (side !== 'left' || !gramophone || gramophone.right <= gramophone.left) return open
  const left = gramophone.left - gap
  const right = gramophone.right + gap
  const bottom = gramophone.bottom - top + gap
  if (
    open.stop + open.size * inside <= left ||
    open.stop - open.size * outside >= right ||
    floor - open.size * tall >= bottom
  )
    return open

  // Keep the walk on the same bank. If the horn fills the opening, come
  // forward on the snow instead, leaving room below the soles for shadows.
  const before = fit(edge, Math.min(tree, left))
  const after = fit(Math.max(edge, right), tree)
  const front = fit(edge, tree, Math.min(size, (h - 2 * gap - bottom) / tall))
  if (front) front.floor = Math.max(floor, bottom + front.size * tall)
  const options = [before, after, front].filter(Boolean)
  const score = (spot) => spot.size - 0.2 * Math.abs(spot.stop - stop)
  const best = options.sort((a, b) => score(b) - score(a))[0] ?? open
  // At the outer edge rejoin the original path before entering the bushes.
  if (rail && best.floor > floor) {
    const bush = w * 0.098
    const distance = Math.max(best.size * 0.7, gramophone.left - bush)
    const drop = best.floor - floor
    best.slope = (x) => path(x) - drop * (1 - ease((Math.min(x, w - x) - bush) / distance))
  }
  return best
}
