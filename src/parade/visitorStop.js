import { ease } from './math.js'
import { onPath } from './clearing.js'
import { fieldProjection } from '../tree/fieldCamera.js'
import { maxSize } from '../tree/cameraMath.js'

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

// The nearer boughs move faster than the village. Choose a mark once,
// before the entrance, leaving room for a centred zoom as well as the
// current framing. Never chase the camera with a planted foot.
export function standingSpace(id, side, layout, field, view, map, rail, dock) {
  if (!Object.hasOwn(reach, id) || !field || !view.height || !rail) return
  const { w, h, size } = layout
  const [outside, inside] = reach[id]
  const right = side === 'right'
  // The right shortcut is above the walk. On a near-square screen
  // a keeper passing under the horn is also below the bottom rail button.
  const keeper = id.startsWith('keeper-')
  const below =
    keeper &&
    layout.rail &&
    (right || (layout.gramophone?.bottom + 0.07 * h >= layout.buttonsBottom && w < 1.4 * h))
  const margin = Math.max(below ? 0 : layout.rail, right && dock != null ? w - dock : 0)
  // Keep the standing feet beyond the tips of the two painted banks.
  const bush =
    map.width * 3 <= map.height * 2
      ? 0
      : w / 2 - (836 - (right ? 340 : 354)) * Math.max(map.width / 1672, map.height / 941)
  const fit = field.treeWidth / (h * 0.8)
  const gap = Math.min(7, size * 0.08)
  // Keep the gesture large at the normal fit. If a tight zoom fills a
  // bank, the near boughs can obscure a mitten without shrinking the walk.
  const fraction = below && layout.buttonClearance ? 0.64 : keeper ? (!layout.rail ? 1 : 0.9) : 0.84
  const room = size * (outside + inside) * fraction + 2 * gap
  function interval(camera) {
    const local = (x) => onPath({ x, y: 0 }, camera, w, 0, side).x
    const { left, width } = camera.plant
    const crown = local(left + width * (right ? 0.92 : 0.08))
    const edge = Math.max(margin, local(right ? w - margin : margin), bush)
    return { edge, crown }
  }
  // With the view filled edge to edge, reserve the widest usable snow
  // lane. Occlusion during a deliberate pan is preferable to shrinking
  // the guest to a few pixels or pulling the feet along behind a branch.
  const centred = (size) =>
    interval(
      fieldProjection(
        { size, fit, side: 0, page: 0, span: 0, top: 0, detail: size > fit },
        view,
        map,
        rail,
      ),
    )
  const current = interval(field)
  let best = centred(fit)
  let lo = fit,
    hi = maxSize
  for (let i = 0; i < 7; i++) {
    const zoom = i ? (lo + hi) / 2 : hi
    const next = centred(zoom)
    if (next.crown - next.edge < room) hi = zoom
    else {
      best = next
      lo = zoom
      if (zoom === maxSize) break
    }
  }
  if (!field.detail || current.crown - current.edge < room * 0.7) return best
  const edge = Math.max(current.edge, best.edge)
  const crown = Math.min(current.crown, best.crown)
  return crown - edge >= room * 0.7 ? { edge, crown } : current
}

// Height above the path in sprite widths. For a chase the large jump
// happens on one bank only, so the low pass can stay close to the houses.
const crossings = {
  'keeper-hello': [1.45, 0],
  'keeper-tea': [1.45, 0],
  'keeper-window': [1.45, 1.45],
  'fox-hide': [0.74, 0],
  'fox-star': [0.97, 0],
  'fox-lantern': [0.98, 0.98],
  'cat-paw': [0.96, 0.4],
  'cat-ambush': [1.58, 0.45],
  'cat-chase': [0.97, 0.97],
  'rabbit-hurdles': [1.54, 1.75],
  'rabbit-leaf': [1.65, 1.13],
  'penguin-bells': [1.22, 1.22],
  'penguin-race': [1.19, 2.08],
  'penguin-avalanche': [0.97, 2.01],
  'elf-juggle': [2.03, 0.98],
  'elf-mail': [1.68, 0.98],
  'elf-gifts': [1.45, 0.98],
}

export function hornClearance(id, side, figures) {
  // The leaf chase has a high returning bound. If a figure lifts the
  // path under the cabinet, include the crest as well as the stride.
  if (figures && id === 'rabbit-leaf' && side === 'right') return 1.32
  return crossings[id]?.[side === 'left' ? 0 : 1] ?? 0
}

function snowLane(id, side, layout, gramophone) {
  const { h, top, size, floor, slope, stop, rail } = layout
  if (!crossings[id] || !gramophone?.right || !size) return
  const bottom = gramophone.bottom - top + (layout.buttonClearance ?? 0)
  // In landscape the main action often clears the horn horizontally.
  // Don't change the scale to make room for a leap on the other side.
  const clearance = hornClearance(id, side, layout.figures)
  const outside = stop - size * 0.84 > gramophone.right
  // When the whole stack is before the horn only the running elf has to
  // pass underneath. Bringing the tower forward too hides his boots.
  const before = stop + size * 0.56 < gramophone.left
  let tall = clearance
  if (!id.startsWith('keeper-')) {
    if (outside) tall = Math.min(clearance, 1.29)
    else if (before) tall = Math.min(clearance, id === 'elf-gifts' ? 1.08 : 1.58)
  }
  if (!tall || floor >= bottom + size * tall + 4) return
  // The central play area stops above the action buttons. There's still a
  // strip of unobstructed snow beside them, also in low desktop windows.
  const apron = rail && layout.mapHeight ? Math.max(0, layout.mapHeight - top - h - 16) : 0
  const limit = Math.min(h - Math.max(6, size * 0.075) + apron, layout.bankLimit ?? Infinity)
  const narrow = layout.growth?.left < gramophone.right + size * 0.48
  const gap = narrow ? (layout.growth.top - gramophone.bottom - 4) / tall : size
  // Fit the whole trip once. A keeper canvas is 1.65 times the base size.
  // Leave the tower full enough for the parcels to meet the elf's hands.
  let minimum = rail ? 0.69 : 0.78
  if (rail && narrow && id !== 'elf-gifts') minimum = id.startsWith('keeper-') ? 0.4 : 0.5
  const width = Math.max(size * minimum, Math.min(gap, size, (limit - bottom - 4) / tall))
  // The left bough only hides a full boot between rows 754 and 820.
  // A higher cabinet must not bring the entrance above this mask.
  const scale = Math.max((layout.mapWidth ?? layout.w) / 1672, layout.mapHeight / 941)
  const maskX = (layout.mapWidth ?? layout.w) / 2 - 576 * scale
  const shift = Math.min(limit, bottom + width * tall + 4) - floor
  if (shift <= 0) return
  // On a phone the whole path can move forward. The ball, the paw and
  // the landing mark keep the same horizon even through a long leap.
  if (!rail) return { size: width, floor: floor + shift }
  // Start the bend behind the bush when the horn is close to the rail.
  // A steep lip here would lift the hind paws midway through landing.
  const start = Math.max(width * 0.76, gramophone.left - width * 0.25)
  const bush = Math.max(0, Math.min(layout.w * 0.098, start - width * 0.95))
  const end = gramophone.right + width * 0.58
  const rolloff = Math.max(2 * width, Math.min(layout.w * 0.31, 2 * shift))
  return {
    size: width,
    slope(x) {
      const base = slope(x)
      const into = ease((x - bush) / (start - bush))
      const out = 1 - ease((x - end) / rolloff)
      const lane = base + Math.max(0, shift - base) * into * out
      if (!(maskX > rail && Number.isFinite(layout.bankLimit))) return lane
      const mask = ease(1 - Math.abs(x - maskX) / (86 * scale))
      return lane + Math.max(0, layout.bankLimit - 48 * scale - floor - lane) * mask
    },
  }
}

export function visitorStop(id, side, layout, obstacles) {
  const spot = stoppingPoint(id, side, layout, obstacles)
  if (!layout.rail && obstacles.space && id.startsWith('keeper-') && layout.w < layout.h)
    spot.floor = Math.max(spot.floor, layout.h * 0.77)
  // Reset the prop boundary too when the dock is gone after a resize.
  if (id === 'penguin-bells' || id === 'fox-lantern') spot.dock = obstacles.dock ?? layout.w
  const lane = snowLane(id, side, { ...layout, ...spot }, obstacles.gramophone)
  const place = lane ? { ...spot, ...lane } : spot
  const badge = layout.growth
  if (!badge || !crossings[id] || !layout.rail) return place
  // The left bank can continue below the centre controls. Bring the path
  // back up before the first paw reaches the growth badge or playlist.
  const width = place.size
  const path = place.slope ?? layout.slope
  const room = Math.max(0, badge.top - layout.top - place.floor - 3)
  // The unhooked bauble shares the kitten's contact plane until it
  // springs away from the paw. Leave room for it in front of the runner.
  // On low displays spend the extra margin on headroom first.
  const gap = badge.left - (obstacles.gramophone?.right ?? 0)
  const padding =
    id === 'cat-paw'
      ? Math.max(0.18 * width, Math.min(0.65 * width, gap - 0.95 * width))
      : Math.min(0.18 * width, Math.max(0, gap - 0.8 * width))
  let end = badge.left - padding
  // Hold a level stretch until the shoulders pass the cabinet. When the
  // controls cover this strip entirely, let the feet pass behind the HUD
  // instead of climbing back through the cabinet.
  let maxSpan = Infinity
  if (lane && id !== 'cat-paw') {
    const clear = obstacles.gramophone.right + width * 0.25
    const headroom = badge.top - obstacles.gramophone.bottom
    const near = Math.abs(place.stop - obstacles.gramophone.left) < width
    const height = near ? hornClearance(id, side) : id.startsWith('keeper-') ? 1.45 : 0.96
    if (id !== 'elf-gifts' && headroom < width * height) end = Math.max(end, clear + width)
    if (end - clear >= width * 0.8) maxSpan = end - clear
  }
  // Keep the longer, gentler return wherever one runner has to clear
  // another. A solo glide or the approach to a pass needs less runway.
  const solo =
    id.startsWith('elf-') || id === 'rabbit-leaf' || (id.startsWith('penguin-') && side === 'left')
  const roll = solo ? 1.18 : 2
  place.slope = (x) => {
    const height = path(x)
    if (height <= room) return height
    const distance = Math.max(end - x, x - badge.right - padding)
    const span = Math.min(x < end ? maxSpan : Infinity, Math.max(width, roll * (height - room)))
    return room + (height - room) * ease(distance / span)
  }
  return place
}

function stoppingPoint(id, side, layout, { rail, treeWidth, gramophone, dock, space }) {
  const { w, h, top, floor, stop, size, slope: path } = layout
  const original = { stop, size, floor }
  // Two-sided acts cannot switch entrances to escape pinned chat. Fit the
  // two marks together so the runner keeps one stride across the clearing.
  if (dock != null && ['fox-lantern', 'cat-chase', 'rabbit-hurdles', 'penguin-bells'].includes(id)) {
    const edge = w - dock
    const bank = w / 2 - treeWidth * 0.41
    const span = bank - edge
    if (stop < edge + size * 0.8 && span > 0) {
      const width = Math.min(size, Math.max(size * 0.78, span / 1.18))
      // The tap and the lantern sit in front of the runner. Reserve the
      // longer half of the opening for the tail on a right-hand entrance.
      const bias = side === 'right' && (id === 'cat-chase' || id === 'fox-lantern') ? 0.15 : 0
      const mark = Math.min(bank - width * 0.36, edge + width * 0.8, (edge + bank) / 2 + bias * width)
      if (mark > stop) return { stop: mark, size: width, floor }
    }
  }
  // On tablets and very short landscape displays the badge can stand
  // immediately under the horn. Only move outside it if that opening
  // can fit an actor. A narrow gap would trap them against the rail.
  const leap = hornClearance(id, side)
  if (
    rail &&
    leap > 1.4 &&
    layout.growth &&
    gramophone &&
    gramophone.left - rail > size &&
    gramophone.right + size * 0.3 > layout.growth.left
  ) {
    const gap = gramophone.left - rail
    const width = Math.min(size, Math.max(0.7 * size, gap / 1.64))
    const outside = id === 'elf-juggle' ? 0.66 : 0.86
    const mark = Math.max(rail + outside * width, gramophone.left - 0.76 * width)
    if (mark < stop) return { stop: mark, size: width, floor }
  }
  // Give the landing its own level stretch before the bend underneath
  // the gramophone. Keep the centre of the pass outside the low branches.
  if (
    rail &&
    side === 'right' &&
    gramophone?.right &&
    (id === 'penguin-race' || id === 'penguin-avalanche')
  ) {
    const bank = w / 2 - (treeWidth ?? 0) * 0.39 - size * 0.46
    const clear = gramophone.right + size * 1.29
    return { stop: Math.max(stop, Math.min(bank, clear)), size, floor }
  }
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
  const edge = (space?.edge ?? Math.max(rail, side === 'right' && dock != null ? w - dock : 0)) + gap
  const spread = rail ? 0.36 + 0.08 * ease((w / h - 1) / 0.8) : 0.35 + 0.035 * ease((w / h - 0.9) / 0.25)
  // On a phone the keeper stands next to the thin upper boughs.
  // Allow the outer edge of the wide coat to touch their transparent
  // margin, keeping the full shuffle and facing gesture on the screen.
  const mobile = !rail && space && id.startsWith('keeper-')
  const tree =
    Math.min(
      w / 2 - treeWidth * (mobile ? 0.28 : spread),
      (space?.crown ?? Infinity) + (mobile ? size * 0.24 : 0),
    ) - gap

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
    floor - open.size * tall >= bottom ||
    // Under the horn the keeper can use the snow apron beside the
    // controls. Let snowLane fit the whole walk and the greeting there.
    (space && rail && id.startsWith('keeper-') && open.stop + open.size * inside < layout.growth?.left)
  )
    return open

  // Keep the walk on the same bank. If the horn fills the opening, come
  // forward on the snow instead, leaving room below the soles for shadows.
  const before = fit(edge, Math.min(tree, left))
  const after = fit(Math.max(edge, right), tree)
  const front = fit(
    edge,
    tree,
    Math.min(size, (Math.min(h - 2 * gap, layout.bankLimit ?? Infinity) - bottom) / tall),
  )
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
