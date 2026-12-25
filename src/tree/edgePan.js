import { limit } from './cameraMath.js'

function smooth(value) {
  const t = limit(value, 0, 1)
  return t * t * (3 - 2 * t)
}

// Give short screens more room to steer without consuming the central branches.
function pressure(at, length) {
  const band = limit(length * 0.1 + 20, length * 0.12, length * 0.16)
  return smooth(1 - (length - at) / band) - smooth(1 - at / band)
}

export function edgePan(camera, box, point, seconds, heldSeconds) {
  const { width, height } = box
  if (!camera.detail || !(seconds > 0 && width > 0 && height > 0)) return null
  const x = point.clientX - box.left
  const y = point.clientY - box.top
  const slack = limit(Math.min(width, height) * 0.04, 12, 24)
  if (!(x >= -slack && x <= width + slack && y >= -slack && y <= height + slack)) return null

  const { travel, span, size, side, page } = camera
  let dx = pressure(x, width)
  let dy = -pressure(y, height)
  // Reaching one edge must not slow the remaining axis at a corner.
  if (dx < 0 ? side <= -travel : side >= travel) dx = 0
  if (!span || (dy < 0 ? page <= 0 : page >= 1)) dy = 0
  if (!dx && !dy) return null

  // Speed is measured in view heights per second. Sample the ramp at the
  // middle of the step, including the first frame with zero elapsed hold.
  const dt = Math.min(seconds, 0.05)
  const speed = 0.8 * smooth((heldSeconds + dt / 2) / 0.22)
  const distance = (speed * dt) / Math.max(1, Math.hypot(dx, dy))
  const nextSide = limit(side + (dx * distance) / (size * 0.8), -travel, travel)
  const nextPage = dy ? limit(page + (dy * distance) / span, 0, 1) : page
  if (nextSide === side && nextPage === page) return null
  return { ...camera, side: nextSide, page: nextPage, top: camera.top + (nextPage - page) * span }
}
