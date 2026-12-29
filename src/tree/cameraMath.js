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
export function projection(
  ratio,
  height,
  position,
  editing = position?.editing ?? false,
  landscape = position?.landscape ?? false,
) {
  const growth = growthScale(height)
  const scale = landscape ? 0.4 + 0.6 * growth : growth
  const fit = editing ? Math.min(fitHeight, ratio * 1.23) : fullFit(ratio) * scale
  // A phone rotation changes the fitted height. Preserve magnification,
  // not the old number of viewport heights, until the close-up limit.
  if (
    position?.fit &&
    position.editing === editing &&
    (position.ratio !== ratio || position.landscape !== landscape)
  )
    position = { ...position, size: position.detail ? fit * (position.size / position.fit) : fit }
  return { ratio, height, editing, landscape, scale, ...frameAtFit(ratio, fit, position, editing) }
}

// In a close-up the player controls the lens. A feed may change which
// branches and gifts are visible, but must not zoom or drag the village.
// Resetting the view discards the old pose and fits the live tree again.
export function viewingFrame(ratio, height, active, editing, landscape) {
  const reference = !editing && active?.detail ? (active.height ?? height) : height
  return projection(ratio, reference, active, editing, landscape)
}

// The root stays at 96% of the layout box. A small tree in the
// strand editor is centred instead, leaving room for the handles.
export function baseTop(size, editing) {
  if (editing && size <= fitHeight) return (1 - size) / 2
  return 1 - 0.017 - Math.max(0, fitHeight - size) * 0.04 - size
}

function frameAtFit(ratio, fit, position, editing = false) {
  // A reciprocal zoom can leave a rounding error just above the overview.
  const detail = position?.size > fit * (1 + 1e-8)
  const size = detail ? Math.min(position.size, maxSize) : fit
  // Even when the whole canopy fits, zooming crops the banks. Let the
  // player pan to them. Keep the trunk in frame and the map edges outside.
  const half = ratio / (1.6 * size)
  const travel = Math.max(0.5 - half, Math.min(0.8, size / fit - 1) * half)
  const side = limit(position?.side ?? 0, -travel, travel)
  const span = Math.max(0, size - fitHeight)
  const page = span ? limit(position?.page ?? 0, 0, 1) : 0
  const top = baseTop(size, editing) + span * page
  return { fit, size, detail, half, travel, side, span, page, top }
}

// Keep the branch under "from" at "to" until an edge of the frame is reached.
// Both coordinates are fractions of the view, measured from its top left.
export function reframe(camera, size, from, to = from) {
  const { ratio, height } = camera
  const next = projection(ratio, height, { size }, camera.editing, camera.landscape)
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
