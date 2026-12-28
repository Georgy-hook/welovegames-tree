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

// Plan a fixed mark in the clearing. Panning may crop a bank but must
// never change a guest's height or pull their feet along the snow.
export function standingSpace(id, side, layout) {
  if (!Object.hasOwn(reach, id)) return
  const { w, h, mapWidth, mapHeight, treeWidth } = layout
  const right = side === 'right'
  // The right shortcut is above the walk. On a near-square screen
  // a keeper passing under the horn is also below the bottom rail button.
  const keeper = id.startsWith('keeper-')
  const below =
    keeper &&
    layout.rail &&
    (right || (layout.gramophone?.bottom + 0.07 * h >= layout.buttonsBottom && w < 1.4 * h))
  const margin = below ? 0 : layout.rail
  // Asymmetric safe areas can offset the fir. The bushes still follow
  // the full panorama, mirrored about the entrance axis on the right.
  const scale = Math.max(mapWidth / 1672, mapHeight / 941)
  const center = right ? w - mapWidth / 2 : mapWidth / 2
  const bush = mapWidth * 3 <= mapHeight * 2 ? 0 : center - (836 - (right ? 340 : 354)) * scale
  return { edge: Math.max(margin, bush), crown: w / 2 - treeWidth * 0.42 }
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

// The hat reaches the cabinet before the leading boot does. Complete the
// bend before that point, even when the horn stands right beside the rail.
function approach(w, width, gramophone) {
  const start = Math.max(1, gramophone.left - width * 0.3)
  const bush = Math.max(0, Math.min(w * 0.098, start - width * 0.94))
  return { bush, start }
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
  const { bush, start } = approach(layout.w, width, gramophone)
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

// In both races the pass takes place across the fir from the entrance.
function rightBank(id, side) {
  const race = id === 'penguin-race' || id === 'penguin-avalanche'
  return race ? side === 'left' : side === 'right'
}

// Feet, shadows and moving props must sample one continuous surface.
// In landscape the lane runs down beside the fixed controls. In portrait
// the whole gesture fits below the lights, above the bottom toolbar.
function pastLamps(id, side, layout, place) {
  const { lamps, w, h, top, rail, mapHeight, growth, bankLimit } = layout
  if (!lamps || !crossings[id] || id === 'cat-paw' || lamps.left >= w) return
  const portrait = !rail && w * 1.5 <= mapHeight
  const main = rightBank(id, side)
  const { size, floor, stop } = place
  const clearance = main ? (reach[id]?.[2] ?? Math.min(1.48, crossings[id][0])) : 1
  const under = lamps.bottom - top + 4 + clearance * size
  const limit = rail
    ? Math.min(mapHeight - 16 - top, bankLimit ?? Infinity)
    : Math.min(h, (growth?.top ?? Infinity) - top) - 7
  const drop = Math.min(limit, under) - floor
  if (!(drop > 0)) return
  const path = place.slope ?? layout.slope
  const end = portrait ? w - Math.max(w - lamps.left, stop) - size * 0.25 : lamps.left + size * 0.38
  const start = portrait ? w / 2 : Math.max(w / 2, end - Math.max(2.2 * size, 1.9 * drop))
  place.slope = (x) => {
    const base = path(x)
    return base + Math.max(0, drop - base) * ease((x - start) / Math.max(1, end - start))
  }
}

export function visitorStop(id, side, layout, obstacles) {
  const spot = stoppingPoint(id, side, layout, obstacles)
  if (!layout.rail && obstacles.space && id.startsWith('keeper-') && layout.w < layout.h) {
    // When the fir fills the phone, keep the greeting above the widest
    // boughs. The two bank paths still make room below the scenery.
    const filled = ease((layout.treeWidth / layout.w - 0.7) / 0.26)
    spot.floor = Math.max(spot.floor, layout.h * (0.77 - 0.12 * filled))
  }
  // The keeper's visible coat spans about half the transparent rig.
  // Leave room for his shoulders and the slight shuffle at the window
  // when the first zoom clips the edges of a tall phone.
  if (!layout.rail && layout.w * 1.5 <= layout.mapHeight && id.startsWith('keeper-')) {
    const outside = id === 'keeper-window' ? 0.54 : 0.42
    spot.size = Math.min(layout.size, Math.max(40, spot.size))
    spot.stop = Math.max(spot.stop, layout.w * 0.078 + spot.size * outside)
  }
  // Reset the prop boundary too when the dock is gone after a resize.
  if (id === 'penguin-bells' || id === 'fox-lantern') spot.dock = obstacles.dock ?? layout.w
  const lane = snowLane(id, side, { ...layout, ...spot }, obstacles.gramophone)
  const place = lane ? { ...spot, ...lane } : spot
  pastLamps(id, side, layout, place)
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
  // The phone's first centred zoom crops about 8% off each bank. Frame
  // the complete pose (tail, snowman or tower), not just its pivot.
  // Reserve this once in world coordinates, never chase the moving lens.
  if (
    !rail &&
    w * 1.5 <= layout.mapHeight &&
    (id === 'elf-gifts' || id === 'fox-star' || id === 'fox-hide')
  ) {
    const tower = id === 'elf-gifts'
    const [outer, inner] = tower ? [0.8, 0.54] : id === 'fox-hide' ? [0.63, 0.77] : reach[id]
    const edge = w * 0.077
    // A broad adult fir can hide the entire stack or the inner peek.
    // Aim outside its lower tiers. On tall screens the action is higher
    // against the crown and can keep a readable minimum size.
    const inset = tower || id === 'fox-hide' ? 0.412 : 0.32
    const bank = Math.max(edge + (outer + inner) * 34, w / 2 - treeWidth * inset)
    // The snowman's hat is taller than the fox. Reserve both the crown
    // and the little mound of snow below it in front of the cabinet.
    const prop = side === 'left' ? gramophone : layout.lamps
    const base = (id === 'fox-hide' || side === 'right') && prop ? prop.bottom - top + 4 : -Infinity
    const span = Math.min(size, (bank - edge) / (outer + inner), (h - base - 8) / 1.24)
    if (span > 0)
      return {
        stop: Math.min(bank - inner * span, Math.max(stop, edge + outer * span)),
        size: span,
        floor: Math.max(floor, base + 1.24 * span),
      }
  }
  // On a short landscape phone there isn't a second row of snow below
  // the lamps. Stage the main gesture in the opening beside the fir.
  // Leave the full stride on approach and keep the bank fixed on zoom.
  if (rail && layout.lamps && size && id !== 'cat-paw' && crossings[id]) {
    const right = rightBank(id, side)
    const prop = right ? layout.lamps : layout.gramophone
    if (prop && top + floor - 1.45 * size < prop.bottom + 3 && top + floor > prop.top) {
      const bound = right ? w - prop.left : prop.right
      const [outer, inner] = reach[id] ?? [0.72, 0.54]
      const bank = w / 2 - treeWidth * 0.39
      const edge = bound + 3
      const width = Math.min(size, (bank - edge) / (outer + inner))
      if (
        width > size * 0.81 &&
        stop - outer * size < edge &&
        stop + inner * size > (right ? w - prop.right : prop.left)
      ) {
        return { stop: edge + outer * width, size: width, floor }
      }
    }
  }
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
    const racing = id !== 'rabbit-hurdles' && w * 1.5 <= layout.mapHeight
    const scale = Math.min(size, racing ? Math.max(28, bank / 2.24) : Math.max(0.78 * size, bank / 1.74))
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

  let edge = (space?.edge ?? rail) + gap
  if (side === 'right' && dock != null) {
    // At entry dockEntrance can choose the opposite bank. A resize
    // mid-act must keep this entrance, even if the dock now covers it.
    // Keep the gesture beside the crown instead of shrinking to a sliver.
    const closest = tree - 0.78 * size * (outside + inside)
    edge = Math.max(edge, Math.min(w - dock + gap, closest))
  }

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
    const { bush, start } = approach(w, best.size, gramophone)
    const distance = start - bush
    const drop = best.floor - floor
    best.slope = (x) => path(x) - drop * (1 - ease((Math.min(x, w - x) - bush) / distance))
  }
  return best
}
