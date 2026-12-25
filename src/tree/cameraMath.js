import { growthScale } from './stages.js'

export const limit = (v, min, max) => Math.max(min, Math.min(max, v))
const fitHeight = 0.965
// Keep enough overlap for Page Up/Down to cover every possible ornament.
export const maxSize = 1.68

// Fractions of the plant, with clearance for the outer half of the glass.
export function visibleBand(size, page, detail) {
  if (!detail || size <= fitHeight) return [0, 1]
  const clipped = 1 - fitHeight / size
  return [clipped * (1 - page) + 0.06, 1 - clipped * page - 0.06]
}

export function fullFit(ratio) {
  return Math.min(fitHeight, (ratio * 0.99) / 0.8)
}

// The camera frame uses view heights, the orthographic tree is 80 by 100.
// page=0 shows the base and page=1 the tip. Intermediate values pan freely.
export function projection(ratio, height, position, editing = position?.editing ?? false) {
  const fit = editing ? Math.min(fitHeight, ratio * 1.23) : fullFit(ratio) * growthScale(height)
  return { ratio, height, editing, ...frameAtFit(ratio, fit, position, editing) }
}

// In a close-up the player controls the lens. A feed may change which
// branches and gifts are visible, but must not zoom or drag the village.
// Resetting the view discards the old pose and fits the live tree again.
export function viewingFrame(ratio, height, active, editing) {
  const reference = !editing && active?.detail ? (active.height ?? height) : height
  return projection(ratio, reference, active, editing)
}

// Reuse the measured fit when planning a route in the village.
export function frameAtFit(ratio, fit, position, editing = false) {
  const size = limit(position?.size ?? fit, fit, maxSize)
  const detail = size > fit
  const travel = Math.max(0, 0.5 - ratio / (1.6 * size))
  const side = limit(position?.side ?? 0, -travel, travel)
  const span = Math.max(0, size - fitHeight)
  const page = span ? limit(position?.page ?? 0, 0, 1) : 0
  const raised =
    editing && size <= fitHeight ? (1 - size) / 2 : 0.017 + Math.max(0, fitHeight - size) * 0.04
  const top = 1 - raised - size + span * page
  return { fit, size, detail, travel, side, span, page, raised, top }
}

// Keep the branch under "from" at "to" until an edge of the frame is reached.
// Both coordinates are fractions of the view, measured from its top left.
export function reframe(camera, size, from, to = from) {
  const { ratio, height } = camera
  const next = projection(ratio, height, { size }, camera.editing)
  const x = camera.side + ((from.x - 0.5) * ratio) / (camera.size * 0.8)
  const y = (from.y - camera.top) / camera.size
  next.side = limit(x - ((to.x - 0.5) * ratio) / (next.size * 0.8), -next.travel, next.travel)
  if (next.span) next.page = limit((to.y - y * next.size - next.top) / next.span, 0, 1)
  next.top += next.span * next.page
  return next
}

export function wheelScale(event) {
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || !event.deltaY) return 1
  const unit = event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? 240 : 1
  return Math.exp(-limit(event.deltaY * unit, -240, 240) * 0.0025)
}
