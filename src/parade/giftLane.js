import { WORLD_TREE } from '../../shared/ornaments.mjs'
import { maxPresents, minSpread, packages, presentLayout } from '../tree/presentLayout.js'
import { maxRoll } from '../tree/presentMotion.js'
import { frameAtFit, maxSize, projection } from '../tree/cameraMath.js'
import { fieldProjection } from '../tree/fieldCamera.js'
import { hornClearance, visitorStop } from './visitorStop.js'
import { fitCorridors } from './pairing.js'
import { landing } from './sky.js'

function bounds({ shape, width, x, yaw, top }, rock, rise) {
  const half =
    shape === 'Round' ? 0.5 : 0.5 * (Math.cos(yaw) + packages[shape].depth * Math.abs(Math.sin(yaw)))
  const reach = width * (half + rock)
  return {
    start: x - reach,
    end: x + reach,
    height: top + rise * width,
    left: Infinity,
    right: -Infinity,
    ceiling: Infinity,
  }
}

// Objects on the fir move faster than the village. Reserve the sweep of each
// bow in snow coordinates once, so panning never pulls a planted foot along.
// Page zero brings the lids highest. Side travel at each zoom is monotone.
function sweep(projected, fit, view, map, rail, zoom) {
  const ratio = view.width / view.height
  // The pivot eases towards the gramophone. In a wide panorama an
  // outside corner can be furthest right halfway through a wheel zoom.
  // Include the changeover where horizontal panning first becomes possible.
  const panStart = ratio / 0.8
  const zooms = [fit]
  if (zoom) {
    zooms.push(maxSize)
    if (panStart > fit && panStart < maxSize) zooms.push(panStart)
    for (let i = 1; i < 6; i++) zooms.push(fit + ((maxSize - fit) * i) / 6)
  }
  for (const size of zooms) {
    const camera = frameAtFit(ratio, fit, { size, side: 1 })
    const left = fieldProjection(camera, view, map, rail)
    const right = camera.side
      ? fieldProjection({ ...camera, side: -camera.side }, view, map, rail)
      : left
    const unit = left.plant.height / (100 * left.scale)
    const base = (left.plant.top + left.plant.height - left.y) / left.scale - (view.top - map.top)
    const start = (left.plant.left + left.plant.width * 0.5 - left.x) / left.scale
    const end = (right.plant.left + right.plant.width * 0.5 - right.x) / right.scale
    for (const box of projected) {
      box.left = Math.min(box.left, start + box.start * unit)
      box.right = Math.max(box.right, end + box.end * unit)
      box.ceiling = Math.min(box.ceiling, base - box.height * unit)
    }
  }
}

// A feed can unlock all five presents while the camera is still on the
// sapling. The seed fixes their seats and wrapping. The outer two move
// and scale linearly with spread, so only its endpoints are needed.
export function growthBand(view, map, rail, seed = WORLD_TREE.seed, zoom = true) {
  if (!view?.height || !view.width || !map || !rail) return
  const narrow = presentLayout(seed, maxPresents, minSpread)
  const boxes = presentLayout(seed, maxPresents).map((gift, i) => {
    // At full roll the lid tips further than the bow's centre.
    const rock = packages[gift.shape].lid * maxRoll
    const box = bounds(gift, rock, 0.12)
    if (i >= 3) {
      const inner = bounds(narrow[i], rock, 0.12)
      box.start = Math.min(box.start, inner.start)
      box.end = Math.max(box.end, inner.end)
    }
    return box
  })
  const ratio = view.width / view.height
  // The deepest parallax is possible at the first fit. The largest fit
  // keeps a fully zoomed bow highest. Include intermediate wheel travel
  // for both and allow a small horizontal margin between samples.
  for (const height of [110, Infinity])
    sweep(boxes, projection(ratio, height).fit, view, map, rail, zoom)
  const margin = 0.0025 * view.height
  for (const box of boxes) {
    box.left -= margin
    box.right += margin
  }
  return boxes
}

// The figures share the village transform with the guests. Unlike the
// boxes they have no parallax to sweep. Only the vertical origin differs.
export function snowBand(view, map, rail, seats, seed, zoom) {
  const band = growthBand(view, map, rail, seed, zoom) ?? []
  for (const { x, y, width, height } of seats) {
    band.push({
      left: x - width / 2,
      right: x + width / 2,
      ceiling: y - height - (view.top - map.top),
    })
  }
  return band
}

// Keep one scale for the whole act, including the entrance. A crossing
// between the brass horn and a foreground statuette can be only a few
// pixels wide. Use the far side of the cabinet if the near path would
// miniaturise the visitor. The second route must still clear every parcel.
export function snowRoute(layout, id, side, obstacles, band, pair) {
  const { gramophone: horn } = obstacles
  const route = { ...layout, ...visitorStop(id, side, layout, obstacles), behind: false }
  passParcels(route, id, side, band)
  if (pair) fitCorridors(route, { id }, pair)
  // Compare occupied silhouettes against the nearby porcelain; the
  // keeper fills a taller (1.65x) frame than the little woodland guests.
  const porcelain = Math.min(104, layout.mapHeight * 0.098, layout.h * 0.158)
  const minimum = id.startsWith('keeper-')
    ? Math.min(layout.size * 0.86, porcelain * 1.55)
    : Math.min(layout.size * 0.78, porcelain * (id.startsWith('elf-') ? 1.4 : 1.1))
  if (!horn || route.size >= minimum || !hornClearance(id, side, layout.figures)) return route

  const far = {
    ...layout,
    ...visitorStop(id, side, layout, { ...obstacles, gramophone: null }),
    behind: true,
    gramophone: null,
    backHorn: horn,
  }
  // The actual feet are above the transparent rim of the gramophone.
  // Keep the entire footprint on the more distant snow, not just its
  // centre. Leads, paws, skis and ground shadows share this same bend.
  const cabinet = {
    left: horn.left,
    right: horn.right,
    ceiling: horn.bottom - layout.top - (horn.bottom - horn.top) * 0.13,
  }
  passParcels(far, id, side, [...band, cabinet])
  if (pair) {
    // Window holds its mark through both sleigh flights. Coming from
    // the right, the only higher stretch is on the *departure*, once
    // the sleigh is gone. Keep the two paths separated until then.
    const crossing =
      id === 'keeper-window' && side === 'right' && layout.w - far.stop - horn.right > 2 * far.size
    const shared = crossing
      ? {
          ...far,
          floor: Math.min(
            layout.floor,
            ...band.map((box) => box.ceiling - Math.max(2, far.size * 0.05)),
          ),
        }
      : far
    fitCorridors(shared, { id }, pair)
    far.size = shared.size
  }
  return far.size > route.size * 1.15 ? far : route
}

// Keep a long gesture in view. The runner in the two penguin races
// makes the big jump on the bank opposite the entrance. The paw scene
// has already picked its reachable bauble and must keep that approach.
export function snowEntrance(layout, id, side) {
  const horn = layout.backHorn
  if (
    side === 'left' &&
    !layout.rail &&
    id.startsWith('keeper-') &&
    layout.size < layout.pathSize * 0.85
  )
    return 'right'
  if (!layout.behind || id === 'cat-paw') return side
  const opposite = id === 'penguin-race' || id === 'penguin-avalanche'
  if (opposite !== (side === 'right')) return side
  const pad = layout.size * (id === 'keeper-window' ? 0.8 : id.startsWith('keeper-') ? 0.34 : 0.62)
  // The standing silhouette fills at least 85% of the keeper canvas.
  // Try the open bank for a 150px greeting, within the natural phone fit.
  if (id.startsWith('keeper-') && layout.size * 1.65 * 0.85 < Math.min(layout.pathSize * 1.26, 150))
    return 'right'
  if (layout.stop - pad > horn.right || layout.stop + pad < horn.left) return side
  return opposite ? 'left' : 'right'
}

// In a narrow pass scale the guest for the entire act, including props.
// The path rounds the outside box first, then the higher, inner bows.
export function passParcels(layout, id, side, band) {
  if (!band?.length || !layout.size) return
  const { floor, slope, gramophone: horn, top } = layout
  const height = hornClearance(id, side, layout.figures)
  // The elf and his stack of gifts share a mark at the bottom parcel.
  const foot =
    id === 'elf-gifts'
      ? 1
      : id === 'cat-chase' || id === 'cat-paw'
        ? 0.7
        : id.startsWith('keeper-')
          ? 0.46
          : 0.51
  // The keeper transfers weight between boots and the rolling glass
  // leans on its loop. Leave room below the centre of either footprint.
  const extra = id.startsWith('keeper-') ? 0.05 : id.startsWith('cat-') ? 0.035 : 0
  const gap = layout.figures ? Math.max(2, layout.size * extra) : 2
  const figures = band.slice(maxPresents)
  let obstacles = band
  function trail(x, size, left = x) {
    let y = Infinity
    for (const box of obstacles) {
      const d = Math.max(0, box.left - x - size * foot, left - box.right - size * foot)
      y = Math.min(y, box.ceiling - gap + (0.95 * d * d) / (d + size * 0.34))
    }
    return y
  }
  if (id === 'santa-gift' || id === 'airmail-letter') {
    // The sleigh and plane stay in the sky. Fit only the parcel's
    // landing and skid, leaving distant bows out of its flight.
    const { stop } = landing({ ...layout, side }, id === 'airmail-letter')
    const x = side === 'right' ? layout.w - stop : stop
    layout.floor = Math.min(floor, trail(x, layout.size * 1.3))
    return
  }
  if (horn && height) {
    // Reserve room for the tip of a hat in the running pose, even
    // when the performer is already climbing the arc past the bows.
    const brim = horn.right - (horn.right - horn.left) * 0.08
    // The hiding fox dips down to the cabinet's full lower edge.
    const inset = layout.figures && id === 'fox-hide' ? 0 : 0.04
    const base = horn.bottom - top - (horn.bottom - horn.top) * inset
    const shoulder = id.startsWith('keeper-')
      ? 0.49
      : id === 'elf-juggle' && side === 'right'
        ? 0.51
        : 0.39
    const room = (size) => {
      // An outer figure can lie directly under the left side of the
      // cabinet. Reserve the entire crossing, including the entrance.
      const path = trail(brim + size * shoulder, size, horn.left - size * shoulder)
      // On very low displays the growth badge can limit the path
      // under the cabinet before the extra bend even starts.
      const bank = id === 'rabbit-leaf' ? Math.min(path, floor + slope(brim)) : path
      const walking = bank - base - size * height - gap
      // Behind the fox, the tilted snowman stays at the mark and wears
      // a tall hat. Check both the original snow and the bend by the bow.
      if (id !== 'fox-hide') return walking
      const x = layout.stop
      const ground = Math.min(
        floor + slope(x),
        trail(x + size * 0.065, size),
        trail(x - size * 0.065, size),
      )
      const outside = Math.max(x - horn.right, horn.left - x) - size * 0.61
      const below = ground - (horn.bottom - top) - size * 1.24
      return Math.min(walking, Math.max(outside, below) - gap)
    }
    function fit(limit) {
      if (room(limit) >= 0) return limit
      let lo = Math.min(10, layout.size * 0.42),
        hi = limit
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) * 0.5
        if (room(mid) < 0) hi = mid
        else lo = mid
      }
      return lo
    }
    // On a short landscape screen the cabinet and an outer figure
    // can touch. Keep gifts clear, then allow just that foreground
    // figure to conceal the boots instead of shrinking the whole act.
    const minimum = Math.min(layout.size, 18)
    if (figures.length && room(minimum) < 0) {
      obstacles = band.slice(0, maxPresents)
      const readable = fit(minimum)
      for (const figure of figures) {
        obstacles.push(figure)
        if (figure.left < horn.right + 3 * minimum && room(readable) < 0) obstacles.pop()
      }
    }
    layout.size = fit(layout.size)
  }
  const width = layout.size
  // The greeting and the tea break turn back at the tree. A parcel
  // or a statuette on the opposite bank cannot raise their whole path.
  const turn = id === 'keeper-hello' || id === 'keeper-tea'
  const edge = layout.stop + 0.62 * width
  const level = turn
    ? Math.min(floor, side === 'right' ? trail(layout.w, width, layout.w - edge) : trail(edge, width, 0))
    : Math.min(floor, ...obstacles.map((box) => box.ceiling - gap))
  if (id === 'fox-hide' && figures.length) layout.dipLimit = (x) => trail(x, width) - (floor + slope(x))
  if (id === 'cat-paw') {
    // At full stretch the nose is behind the glass. Fit the stance
    // against the figures on this bank before committing to a jump.
    layout.pawFloor = (tip) => {
      const x = side === 'right' ? layout.w - tip : tip
      const back = side === 'right' ? x + 1.24 * width : x - 1.24 * width
      let limit = Infinity
      for (const box of figures) {
        if (box.left <= Math.max(x, back) && box.right >= Math.min(x, back))
          limit = Math.min(limit, box.ceiling - gap)
      }
      return limit
    }
  }
  layout.floor = level
  layout.slope = (x) => Math.min(floor + slope(x), trail(x, width)) - level
}
