import { packages } from '../tree/presentLayout.js'
import { frameAtFit, maxSize } from '../tree/cameraMath.js'
import { fieldProjection } from '../tree/fieldCamera.js'
import { hornClearance } from './visitorStop.js'

// Objects on the fir move faster than the village. Reserve the sweep of each
// bow in snow coordinates once, so panning never pulls a planted foot along.
// Page zero brings the lids highest. Side travel at each zoom is monotone.
export function parcelBand(row, field, view, map, rail) {
  if (!row?.length || !field || !view.height || !rail) return
  const fit = field.treeWidth / (view.height * 0.8)
  const ratio = view.width / view.height
  const projected = row.map(({ shape, width, x, yaw, top }) => {
    // Include rotated corners and a little room for the rocking bow.
    const half =
      shape === 'Round' ? 0.5 : 0.5 * (Math.cos(yaw) + packages[shape].depth * Math.abs(Math.sin(yaw)))
    const reach = width * (half + 0.07)
    return {
      start: x - reach,
      end: x + reach,
      height: top + 0.06 * width,
      left: Infinity,
      right: -Infinity,
      ceiling: Infinity,
    }
  })
  // The pivot eases towards the gramophone. In a wide panorama an
  // outside corner can be furthest right halfway through a wheel zoom.
  // Include the changeover where horizontal panning first becomes possible.
  const panStart = ratio / 0.8
  const zooms = [fit, maxSize]
  if (panStart > fit && panStart < maxSize) zooms.push(panStart)
  for (let i = 1; i < 6; i++) zooms.push(fit + ((maxSize - fit) * i) / 6)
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
  return projected
}

// In a narrow pass scale the guest for the entire act, including props.
// The path rounds the outside box first, then the higher, inner bows.
export function passParcels(layout, id, side, band) {
  if (!band?.length || !layout.size) return
  const { floor, slope, gramophone: horn, top } = layout
  const height = hornClearance(id, side)
  const foot = id === 'cat-chase' ? 0.7 : id.startsWith('keeper-') ? 0.46 : 0.51
  const gap = 2
  function trail(x, size) {
    let y = Infinity
    for (const box of band) {
      const d = Math.max(0, box.left - x - size * foot, x - box.right - size * foot)
      y = Math.min(y, box.ceiling - gap + (0.95 * d * d) / (d + size * 0.34))
    }
    return y
  }
  if (horn && height) {
    // Reserve room for the tip of a hat in the running pose, even
    // when the performer is already climbing the arc past the bows.
    const brim = horn.right - (horn.right - horn.left) * 0.08
    const base = horn.bottom - top - (horn.bottom - horn.top) * 0.04
    const shoulder = id === 'elf-juggle' && side === 'right' ? 0.51 : 0.39
    const room = (size) => {
      const walking = trail(brim + size * shoulder, size) - base - size * height - gap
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
    if (room(layout.size) < 0) {
      let lo = Math.min(10, layout.size * 0.42),
        hi = layout.size
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) * 0.5
        if (room(mid) < 0) hi = mid
        else lo = mid
      }
      layout.size = lo
    }
  }
  const level = Math.min(floor, ...band.map((box) => box.ceiling - gap))
  const width = layout.size
  layout.floor = level
  layout.slope = (x) => Math.min(floor + slope(x), trail(x, width)) - level
}
