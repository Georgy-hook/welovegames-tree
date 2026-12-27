import { motionAllowed } from '../motion.js'

export const wrapAngle = (angle) => ((angle % 360) + 360) % 360

// The camera orbits the object. A negative yaw therefore brings its front
// to the right as the pointer moves right. Keep the grab origin for the
// entire gesture, even when crossing zero or changing direction.
export function createFigureTurn({ draw, finish, allowMotion = motionAllowed, immediate = false }) {
  let origin, startX, sensitivity, lastX, lastTime, lastMove, velocity, frame
  let angle = 0
  let dragging = false

  function cancel() {
    if (frame != null) cancelAnimationFrame(frame)
    frame = null
    dragging = false
  }
  function show(next) {
    const wrapped = wrapAngle(next)
    if (wrapped === angle) return
    angle = wrapped
    draw(angle)
  }
  function sample(event) {
    const dt = event.timeStamp - lastTime
    if (dt < 0) return
    const dx = event.clientX - lastX
    if (dx) {
      // Stopping before release means "leave it here". Discard old speed
      // on reversal, and bound very short, batched pointer samples.
      const speed = (-dx * sensitivity) / Math.max(4, dt)
      const mix = speed * velocity <= 0 || dt > 75 ? 1 : 1 - Math.exp(-dt / 24)
      velocity += mix * (speed - velocity)
      lastMove = event.timeStamp
    } else if (event.timeStamp - lastMove > 75) velocity = 0
    lastTime = event.timeStamp
    lastX = event.clientX
  }
  function read(event) {
    for (const point of event.getCoalescedEvents?.() ?? []) sample(point)
    sample(event)
  }
  function paint() {
    frame = null
    show(origin - (lastX - startX) * sensitivity)
  }

  return {
    get angle() {
      return angle
    },
    get running() {
      return dragging || frame != null
    },
    start(initial, event, pixelsPerTurn) {
      cancel()
      angle = origin = wrapAngle(initial)
      lastTime = lastMove = event.timeStamp
      lastX = startX = event.clientX
      sensitivity = 360 / Math.max(1, pixelsPerTurn)
      velocity = 0
      dragging = true
    },
    move(event) {
      if (!dragging) return
      read(event)
      // The field renderer already batches its own uploads within a frame.
      if (immediate) paint()
      else if (frame == null) frame = requestAnimationFrame(paint)
    },
    end(event) {
      if (!dragging) return
      read(event)
      cancel()
      paint()
      const pause = lastTime - lastMove
      const speed = Math.min(1, Math.max(-1, velocity)) * Math.max(0, 1 - pause / 75)
      if (Math.abs(speed) < 0.14 || !allowMotion()) return finish(angle)
      const from = angle
      const start = performance.now()
      const duration = 140 + 160 * Math.abs(speed)
      const distance = (speed * duration) / 3
      function coast(now) {
        const t = Math.min(1, Math.max(0, (now - start) / duration))
        frame = null
        if (!allowMotion()) return finish(angle)
        show(from + distance * (1 - (1 - t) ** 3))
        if (t < 1) frame = requestAnimationFrame(coast)
        else finish(angle)
      }
      frame = requestAnimationFrame(coast)
    },
    cancel,
  }
}
