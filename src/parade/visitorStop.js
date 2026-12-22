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

// Height above the path in sprite widths. For a chase the large jump
// happens on one bank only, so the low pass can stay close to the houses.
const crossings = {
  'fox-star': [0.97, 0],
  'fox-lantern': [0.98, 0.98],
  'cat-paw': [0.96, 0],
  'cat-ambush': [1.58, 0.45],
  'cat-chase': [0.97, 0.97],
  'rabbit-hurdles': [1.54, 1.75],
  'rabbit-leaf': [1.57, 1.13],
  'penguin-bells': [1.22, 1.22],
  'penguin-race': [1.19, 2.08],
  'penguin-avalanche': [0.97, 2.01],
  'elf-juggle': [2.03, 0.98],
  'elf-mail': [1.68, 0.98],
  'elf-gifts': [1.45, 0.98],
}

function snowLane(id, side, layout, gramophone) {
  const { h, top, size, floor, slope, stop, rail } = layout
  const heights = crossings[id]
  if (!heights || !gramophone?.right || !size) return
  const bottom = gramophone.bottom - top
  // In landscape the main action often clears the horn horizontally.
  // Don't change the scale to make room for a leap on the other side.
  const clearance = heights[side === 'left' ? 0 : 1]
  const tall = stop - size * 0.54 > gramophone.right ? Math.min(1.13, clearance) : clearance
  if (!tall || floor >= bottom + size * tall + 4) return
  // In landscape on a phone the central play area stops above the action
  // buttons. There's still a strip of unobstructed snow beside them.
  const apron =
    rail && layout.mapHeight < 500
      ? Math.min(size * 0.66, Math.max(0, layout.mapHeight - top - h - 24))
      : 0
  const limit = h - Math.max(6, size * 0.075) + apron
  const width = Math.max(size * (rail ? 0.69 : 0.78), Math.min(size, (limit - bottom - 4) / tall))
  const shift = Math.min(limit, bottom + width * tall + 4) - floor
  if (shift <= 0) return
  // On a phone the whole path can move forward. The ball, the paw and
  // the landing mark keep the same horizon even through a long leap.
  if (!rail) return { size: width, floor: floor + shift }
  // Start the bend behind the bush when the horn is close to the rail.
  // A steep lip here would lift the hind paws midway through landing.
  const start = Math.max(width, gramophone.left - width * 0.12)
  const bush = Math.max(0, Math.min(layout.w * 0.098, start - width * 1.06))
  const end = gramophone.right + width * 0.58
  return {
    size: width,
    slope(x) {
      const base = slope(x)
      const into = ease((x - bush) / (start - bush))
      const out = 1 - ease((x - end) / (2 * width))
      return base + Math.max(0, shift - base) * into * out
    },
  }
}

export function visitorStop(id, side, layout, obstacles) {
  const spot = stoppingPoint(id, side, layout, obstacles)
  const lane = snowLane(id, side, { ...layout, ...spot }, obstacles.gramophone)
  return lane ? { ...spot, ...lane } : spot
}

function stoppingPoint(id, side, layout, { rail, treeWidth, gramophone, dock }) {
  const { w, h, top, floor, stop, size, slope: path } = layout
  const original = { stop, size, floor }
  // On a phone the lower boughs can cover the landing even when the
  // snowball itself is clear. Fit the whole jump on the narrower bank
  // before reserving headroom under the horn. Keep the faces readable.
  if (!rail && (id === 'rabbit-hurdles' || id === 'penguin-race' || id === 'penguin-avalanche')) {
    const bank = Math.max(1.34 * stop, w / 2 - (treeWidth ?? 0) * 0.41)
    const scale = Math.min(size, Math.max(0.78 * size, bank / 1.74))
    return {
      stop: Math.min(stop, Math.max(bank * 0.52, id === 'rabbit-hurdles' ? 0.75 * scale : 0)),
      size: scale,
      floor,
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
