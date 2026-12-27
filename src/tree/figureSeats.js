import { figureIds, gnomeIds, figureType, isGnome } from '../../shared/figurines.mjs'
import { frameAtFit, fullFit, limit, maxSize, projection } from './cameraMath.js'
import { fieldProjection } from './fieldCamera.js'
import { packages, minSpread, presentCount, presentLayout } from './presentLayout.js'
import { growthScale } from './stages.js'

const names = ['Juice', 'Tabula', 'WELOVEGAMES', 'BIGRUSSIANMUM', 'DMITRY_BALE', 'Барашек', 'Лягушка']
export const figures = figureIds.map((id, i) => ({
  id,
  name: names[i] ?? 'Гномик ' + (gnomeIds.indexOf(id) + 1),
}))
export const cabinetFigures = figures.filter(({ id }) => figureType(id) === id)
export const communityFigures = figureIds.slice(0, 5)
export function figureName({ id, name }, t) {
  if (id === 'lamb') return t('Барашек', 'Little lamb')
  if (id === 'frog') return t('Лягушка', 'Frog')
  const index = gnomeIds.indexOf(id)
  return index < 0 ? name : t('Гномик ', 'Gnome ') + (index + 1)
}

// A sapling only needs room for the first three parcels. Ease the banks
// apart before the outer pair can appear, including a feed in close-up.
// Without a live roster (e.g. route planning) protect the full gift row.
function bankInset(scale, reserve) {
  if (reserve === undefined || reserve?.length >= 4) return 0.222
  const start = growthScale(350)
  const spread = limit((scale - start) / (growthScale(530) - start), 0, 1)
  return 0.165 + 0.057 * spread
}

function giftStrip(view, map, scale, reserve) {
  const fir = fullFit(view.width / view.height) * view.height
  return {
    x: view.left - map.left + view.width / 2,
    y: view.top - map.top + view.height,
    width: 2 * fir * bankInset(scale, reserve) * scale,
    height: view.height,
  }
}

function figureSize(view, map, room = Infinity) {
  const size = Math.min(104, view.height * 0.158, map.height * 0.098, room / 2.35)
  // Keep the old minimum on narrow phones and short landscape windows.
  return Math.min(size, Math.max(34, size * 0.81))
}

// Measured on the snow, before camera projection. Close empty slots
// towards the trunk and leave room for all gifts at the current fit.
function rowSeats(view, map, rail, ids, scale, reserve) {
  if (!view?.width || !view.height || !map?.height || !map.width || !rail) return []
  const { x: centre, y: bottom, width } = giftStrip(view, map, scale, reserve)
  const fir = fullFit(view.width / view.height) * view.height
  const gap = limit(view.width * 0.004, 2, 4)
  const half = Math.min(centre, map.width - centre)
  const inner = width / 2 + gap
  const size = figureSize(view, map, half - fir * 0.227 - gap - 4)
  if (size <= 0) return []
  const step = size * 0.765
  const arc = [0.095, 0.185, 0.34]
  const places = [
    ['tabula', -1, 0.99],
    ['welovegames', 1, 1],
    ['juice', -1, 0.94],
    ['bigrussianmum', 1, 0.97],
    ['lamb', -1, 0.91],
    ['dmitry_bale', 1, 0.93],
  ]
  const seats = []
  let left = 0,
    right = 0
  for (const [id, side, factor] of places) {
    if (!ids.includes(id)) continue
    const row = side < 0 ? left++ : right++
    seats.push({
      id,
      x: centre + side * (inner + step * (row + 0.5)),
      y: bottom - size * arc[row],
      width: size * 0.73,
      height: size * factor,
    })
  }
  // Fill the low arc first. The smaller pieces can stand in a second
  // arc behind it without covering the shoulders of the first row.
  // Lay out all the small slots together before filtering the roster.
  // Replacing a missing gnome or adding the frog must not move its siblings.
  const gnomes = ids.some(isGnome)
  const frog = ids.includes('frog') || gnomes
  if (frog) {
    const back = right === 3
    seats.push({
      id: 'frog',
      x: centre + inner + (back ? 0.38 : (right + 0.5) * 0.765) * size,
      y: bottom - size * (back ? 1.16 : arc[right]),
      width: size * 0.68,
      height: size * 0.8,
    })
  }
  if (!gnomes) return seats
  for (const [i, id] of gnomeIds.entries()) {
    const side = i % 2 ? 1 : -1
    const large = side < 0 ? left : right + 1
    const rank = Math.floor(i / 2)
    const front = Math.max(0, Math.floor((2.35 - large * 0.765) / 0.46))
    const back = rank >= front
    const offset = back ? (large > 3 ? 0.76 : 0) : large * 0.765
    const pitch = back && large > 3 ? 0.39 : 0.46
    const across = offset + (rank - (back ? front : 0) + 0.5) * pitch
    seats.push({
      id,
      x: centre + side * (inner + across * size),
      y: bottom - size * ((back ? 1.14 : 0.065) + 0.14 * across),
      width: size * 0.31,
      height: size * 0.75,
    })
  }
  return seats
}

// Coordinates here and in the saved pose are relative to the whole map,
// never to a panned tree. The same 1672×941 crop is used in clearing.js.
function snow(view, map, rail, scale, reserve) {
  const { width, height } = map
  const portrait = width * 3 <= height * 2
  const zoom = Math.max(width / (portrait ? 628 : 1672), height / 941)
  const bush = portrait ? 0 : width / 2 - (836 - 354) * zoom
  const toolbar = rail.width > width * 0.45 ? 0 : rail.right - map.left
  const bottom = view.top - map.top + view.height
  const centre = view.left - map.left + view.width / 2
  const camera = projection(view.width / view.height, Infinity)
  const { horn } = fieldProjection(camera, view, map, rail)
  const strip = giftStrip(view, map, scale, reserve)
  // Keep the passage under the horn open wherever all three automatic
  // seats still fit between the cabinet and the presents.
  const size = figureSize(view, map)
  const passage = limit(centre - strip.width / 2 - horn.x - horn.size / 2 - 2.35 * size - 7, 0, 54)
  const blocked = [
    {
      x: horn.x,
      y: horn.y + horn.size / 2 + passage,
      width: horn.size + 2 * passage,
      height: horn.size + passage,
    },
  ]
  if (toolbar) {
    // The three centred buttons occupy only the middle of the rail.
    // The snow beneath them stays available on tall tablet displays.
    const buttons = Math.min(bottom, bottom - view.height / 2 + 190)
    blocked.push({ x: toolbar / 2, y: buttons, width: toolbar, height: buttons })
  }
  return {
    horn: { x: horn.x, y: horn.y + horn.size / 2, width: horn.size, height: horn.size },
    gifts: [strip],
    left: Math.max(4, bush),
    right: width - Math.max(4, bush),
    top: Math.max(
      bottom - view.height * 0.25,
      Math.min(bottom - view.height * 0.12, height / 2 + zoom * 112),
    ),
    bottom,
    blocked,
  }
}

function valid(pose) {
  return Number.isFinite(pose?.x) && Number.isFinite(pose.y)
}

function overlaps(a, b) {
  return Math.abs(a.x - b.x) < (a.width + b.width) / 2 && a.y > b.y - b.height && b.y > a.y - a.height
}

// Hold the projection still through a feed (+10 cm) in close-up. The
// width of the outer pair also depends on the genotype. The swept area
// between both extremes covers any intermediate mutation of the crown.
export function giftClearance(seed, frameHeight, liveHeight) {
  const count = presentCount(Math.max(liveHeight, frameHeight + 10))
  const row = presentLayout(seed, count)
  if (count < 4) return row
  const narrow = presentLayout(seed, count, minSpread)
  for (let i = 3; i < count; i++) {
    const sign = Math.sign(row[i].x)
    const inset = Math.abs(row[i].x - narrow[i].x)
    row[i].x -= (sign * inset) / 2
    row[i].width += inset
  }
  return row
}

// The tree is closer to the lens than the village. Clip the visible
// parcels to the tree viewport first, then undo the village transform.
// In particular, looking at the star must leave every snow seat alone.
function visibleGifts(view, map, field) {
  if (!field?.detail || !field.plant || !field.presents?.length) return []
  const { plant, scale, x, y } = field
  const origin = view.left - map.left
  const top = view.top - map.top
  const unit = plant.height / 100
  const base = plant.top + plant.height
  const obstacles = []
  for (const gift of field.presents) {
    const { shape, width, yaw } = gift
    const centre = plant.left + plant.width / 2 + gift.x * unit
    const span = shape === 'Round' ? 1 : Math.cos(yaw) + packages[shape].depth * Math.abs(Math.sin(yaw))
    const half = (width * unit * Math.max(1, span)) / 2
    const left = Math.max(origin, centre - half)
    const right = Math.min(origin + view.width, centre + half)
    const high = Math.max(top, base - gift.top * unit)
    const low = Math.min(top + view.height, base - (gift.bottom - width * 0.09) * unit)
    if (right <= left || low <= high) continue
    obstacles.push({
      x: ((left + right) / 2 - x) / scale,
      y: (low - y) / scale,
      width: (right - left) / scale,
      height: (low - high) / scale,
    })
  }
  return obstacles
}

// Use the same limits for the field's touch padding and animation envelope.
export function figureGiftBounds(view, map, scale, reserve, field) {
  return field?.detail ? visibleGifts(view, map, field) : [giftStrip(view, map, scale, reserve)]
}

// Expand forbidden rectangles by the complete silhouette, including the
// pedestal. An angle change cannot push a neighbour away. The nearest free
// point must project onto a boundary or the intersection of two boundaries.
function nearest(area, map, seat, pose, neighbours) {
  const { width, height } = seat
  // Dividing by the map dimensions and restoring a saved pose may
  // put it a fraction of a float inside a shared boundary.
  const epsilon = 1e-6
  const left = area.left + width / 2
  const right = area.right - width / 2
  const x = valid(pose) ? pose.x * map.width : seat.x
  const y = valid(pose) ? pose.y * map.height : seat.y
  const xs = [limit(x, left, right)]
  const ys = [limit(y, area.top, area.bottom)]
  const blocks = [...area.gifts, ...area.blocked, ...neighbours].map((other) => {
    const gap = Math.min(3, Math.max(width, other.id ? other.width : 0) * 0.04)
    const span = (width + other.width) / 2 + gap
    const block = {
      left: other.x - span,
      right: other.x + span,
      top: other.y - other.height - gap,
      bottom: other.y + height + gap,
    }
    xs.push(block.left, block.right)
    ys.push(block.top, block.bottom)
    return block
  })
  let best,
    distance = Infinity
  for (const u of xs) {
    if (u < left || u > right || (u - x) ** 2 >= distance) continue
    for (const v of ys) {
      if (v < area.top || v > area.bottom) continue
      const d = (u - x) ** 2 + (v - y) ** 2
      if (
        d >= distance ||
        blocks.some(
          (b) =>
            u > b.left + epsilon &&
            u < b.right - epsilon &&
            v > b.top + epsilon &&
            v < b.bottom - epsilon,
        )
      )
        continue
      distance = d
      best = { ...seat, x: u, y: v }
      if (u === xs[0] && v === ys[0]) return best
    }
  }
  return best
}

function arrange(seats, area, map, poses, dragId) {
  const priority = ({ id }) => (id === dragId ? 2 : valid(poses?.[id]) ? 0 : 1)
  const order = [...seats].sort((a, b) => priority(a) - priority(b))
  const { horn } = area
  // Keep the taller second row out of the running lane under the
  // gramophone. In the shortest landscape windows there is no such
  // lane: the parade can pass behind the nearest foreground pieces.
  const clearance = limit(map.height * 0.07, 40, 52)
  const lane = {
    ...horn,
    width: horn.width + 168,
    y: horn.y + clearance,
    height: horn.height + clearance,
  }
  const corridor =
    map.height <= 360 && map.width < 540 ? null : { ...area, blocked: [...area.blocked, lane] }
  // Resolve a rare packing failure on a rotated, crowded screen locally.
  // Leave the stored positions untouched for the return to the original view.
  for (let k = 1; k > 0.25; k *= 0.9) {
    const placed = []
    for (const item of order) {
      const seat = { ...item, width: item.width * k, height: item.height * k }
      // The defaults already tried the corridor. A mere turn must not
      // move a neighbour into a temporarily vacant patch beside the tree.
      const auto = corridor && isGnome(item.id) && !poses
      const next =
        (auto && nearest(corridor, map, seat, null, placed)) ||
        nearest(area, map, seat, poses?.[item.id], placed)
      if (!next) break
      placed.push(next)
    }
    if (placed.length === seats.length) return seats.map(({ id }) => placed.find((s) => s.id === id))
  }
  return seats
}

// The fir and its presents move faster than the village. Reserve the sweep
// of a centred zoom once for automatic seats, including the first present
// before it appears. Keep deliberate placements free to use the whole bank.
function automaticArea(view, map, rail, scale, area, presents) {
  if (!presents?.length) return area
  const ratio = view.width / view.height
  const camera = frameAtFit(ratio, fullFit(ratio) * scale, { size: maxSize })
  const field = fieldProjection(camera, view, map, rail)
  const strip = area.gifts[0]
  let left = strip.x - strip.width / 2
  let right = strip.x + strip.width / 2
  for (const gift of visibleGifts(view, map, { ...field, presents })) {
    left = Math.min(left, gift.x - gift.width / 2)
    right = Math.max(right, gift.x + gift.width / 2)
  }
  return {
    ...area,
    gifts: [{ ...strip, x: (left + right) / 2, width: right - left }],
  }
}

export function figureSeats(view, map, rail, ids = figureIds, scale = 1, poses = {}, dragId, field) {
  const rows = rowSeats(view, map, rail, ids, scale, field?.reserve)
  if (!rows.length) return rows
  const area = snow(view, map, rail, scale, field?.reserve)
  // Resolve the automatic layout before applying user marks. When a
  // neighbour is lifted, keep its old slot empty instead of pulling an
  // unedited piece there on narrow screens.
  const auto = automaticArea(view, map, rail, scale, area, field?.reserve)
  if (auto !== area) {
    // Shift each arc as a group first. Otherwise its outermost pieces win
    // the race for the same patch of snow and pile up above one another.
    const strip = auto.gifts[0]
    const centre = area.gifts[0].x
    for (const seat of rows) {
      const side = Math.sign(seat.x - centre)
      seat.x += strip.x - centre + (side * (strip.width - area.gifts[0].width)) / 2
    }
  }
  const crowded = auto !== area || rows.some((seat) => overlaps(seat, area.horn) || seat.id === 'frog')
  const defaults = crowded ? arrange(rows, auto, map).filter((seat) => ids.includes(seat.id)) : rows
  const custom = defaults.some((seat) => valid(poses?.[seat.id]))
  const seats = custom ? arrange(defaults, area, map, poses, dragId) : defaults
  return projectFigures(view, map, rail, seats, scale, field)
}

// During a camera move reuse the original seats. Resolve only real contact,
// e.g. after a sideways pan or a custom placement beside the tree.
export function projectFigures(view, map, rail, seats, scale, field) {
  const gifts = visibleGifts(view, map, field)
  if (!gifts.length) return seats
  const fixed = seats.filter((seat) => !gifts.some((gift) => overlaps(seat, gift)))
  if (fixed.length === seats.length) return seats
  // During a temporary correction use the actual boxes instead of the
  // original centre strip. A sideways pan may have freed that very spot.
  const area = snow(view, map, rail, scale)
  area.gifts = gifts
  // The correction is temporary. Do not feed a camera offset back
  // into the user's saved mark, or move an unrelated neighbour.
  const result = []
  for (const seat of seats) {
    if (fixed.includes(seat)) result.push(seat)
    else {
      const next = nearest(area, map, seat, null, fixed)
      if (!next) return arrange(seats, area, map)
      fixed.push(next)
      result.push(next)
    }
  }
  return result
}

export function resolveDrag(view, map, rail, ids, scale = 1, poses, id, requested, field) {
  const seats = field?.seats ?? figureSeats(view, map, rail, ids, scale, poses, undefined, field)
  const current = seats.find((s) => s.id === id)
  if (!current || !valid(requested)) return current
  const rest = seats.filter((s) => s !== current)
  const area = snow(view, map, rail, scale, field?.reserve)
  area.gifts.push(...visibleGifts(view, map, field))
  return nearest(area, map, current, requested, rest) ?? current
}

// A guest can change the personal collection mid-act. Protect the entire
// range from a single piece at sapling height to the full row.
export function reserveFigures(view, map, rail, world, displayed) {
  // Only the original six have fixed single-row positions. Use the
  // actual second row below so a lone guest never reserves fifteen seats.
  const ids = world ? communityFigures : figureIds.slice(0, 6)
  const seats = figureSeats(view, map, rail, ids)
  const close = figureSeats(view, map, rail, ids, growthScale(110), {}, undefined, { reserve: null })
  for (const [i, seat] of seats.entries()) {
    seat.width += Math.abs(seat.x - close[i].x)
    seat.x = (seat.x + close[i].x) / 2
  }
  // Use one immutable snapshot for this act. A dragged piece can now be
  // on either bank, well outside the automatic rows near the presents.
  if (!world && displayed) {
    for (const item of displayed) {
      const covered = seats.some(
        (seat) =>
          Math.abs(seat.x - item.x) + item.width / 2 <= seat.width / 2 &&
          seat.y - seat.height <= item.y - item.height,
      )
      if (!covered) seats.push({ ...item })
    }
  }
  return seats
}
