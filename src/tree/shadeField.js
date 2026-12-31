import { fieldLight } from '../fieldLight.js'
import { snowLine } from './presentLayout.js'

// Coordinates on the tilted snow, expressed in the same 80 x 100 units
// as the fir. Leave room beyond the camera for the long shadow of the tip.
export const footprint = { left: -92, top: -13, span: 136, depth: 40, width: 480, height: 144 }

export function shadowSeat({ treeLeft, treeTop, treeWidth }) {
  const unit = treeWidth / 80
  return {
    x: treeLeft + unit * (40 + footprint.left),
    y: treeTop + unit * (100 - snowLine + footprint.top),
    width: footprint.span * unit,
    height: footprint.depth * unit,
  }
}

// Sample the retained intensity only. Walking past the crown does not
// require a synchronous canvas/GPU read, even with three visitors.
export function shadeAt(mask, seat, x, y) {
  const u = ((x - seat.x) / seat.width) * footprint.width - 0.5
  const v = ((y - seat.y) / seat.height) * footprint.height - 0.5
  if (!(u >= 0 && v >= 0 && u < footprint.width - 1 && v < footprint.height - 1)) return 0
  const col = Math.floor(u)
  const row = Math.floor(v)
  const i = 4 * (col + row * footprint.width) + 3
  const j = i + 4 * footprint.width
  const a = mask[i] + (mask[i + 4] - mask[i]) * (u - col)
  const b = mask[j] + (mask[j + 4] - mask[j]) * (u - col)
  return (a + (b - a) * (v - row)) / 255
}

export function publishShade(canvas, data) {
  canvas.dispatchEvent(new CustomEvent('fir-shadow', { detail: data, bubbles: true }))
}

// The receiving surface lives in the village, outside the cropped tree
// viewport. It follows the village transform without any per-frame DOM reads.
export function bindShade(canvas) {
  const game = canvas.closest('.game')
  const context = canvas.getContext('2d')
  if (!context) return
  let seat, pixels, source, owner
  function reset() {
    owner = source = pixels = null
    delete canvas.dataset.owner
    game.removeAttribute('data-fir-shadow')
    delete canvas.dataset.light
  }
  function project() {
    const camera = game.fieldCamera
    if (!camera) return
    if (owner && (!source.isConnected || source.closest('.view')?.dataset.view !== owner)) reset()
    const next = shadowSeat(camera)
    if (seat && next.x === seat.x && next.y === seat.y && next.width === seat.width) return
    seat = next
    Object.assign(canvas.style, {
      left: seat.x + 'px',
      top: seat.y + 'px',
      width: seat.width + 'px',
      height: seat.height + 'px',
    })
  }
  function receive({ target, detail }) {
    if (!detail) {
      if (target === source) reset()
      return
    }
    if (
      target.closest('.view')?.dataset.view !== detail.owner ||
      target.hidden ||
      game.classList.contains('day') !== detail.day
    )
      return
    source = target
    owner = detail.owner
    pixels = new Uint8ClampedArray(detail.pixels.buffer)
    context.putImageData(new ImageData(pixels, footprint.width, footprint.height), 0, 0)
    canvas.dataset.owner = owner
    game.toggleAttribute('data-fir-shadow', true)
    canvas.dataset.light = detail.day ? 'day' : 'night'
    canvas.style.opacity = fieldLight(detail.day).opacity * 1.36
    project()
  }
  const sample = (x, y) => {
    if (!seat || !pixels) return 0
    // Both layers scale around the same 96% root. Undo that transient
    // scale for moving visitors without reading a DOM rectangle.
    const growth = canvas.growth
    if (growth?.motion) {
      const progress = growth.motion.effect?.getComputedTiming().progress ?? 1
      const scale = 1 + (growth.from - 1) * (1 - progress)
      const rootX = seat.x - (seat.width * footprint.left) / footprint.span
      const rootY = seat.y + (seat.height * (snowLine - 4 - footprint.top)) / footprint.depth
      x = rootX + (x - rootX) / scale
      y = rootY + (y - rootY) / scale
    }
    return shadeAt(pixels, seat, x, y)
  }
  game.firShade = sample
  game.addEventListener('fir-shadow', receive)
  game.addEventListener('field-camera', project)
  project()
  return () => {
    game.removeEventListener('fir-shadow', receive)
    game.removeEventListener('field-camera', project)
    if (game.firShade === sample) {
      reset()
      delete game.firShade
    }
  }
}
