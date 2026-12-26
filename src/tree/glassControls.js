// Shared by the studio, the bag and guest views. Angles belong to the
// viewer, never the item, so inspecting the back cannot turn a purchase.
export function glassControls(canvas, viewer, brush) {
  let drag,
    frame,
    space = false
  const turn = (yaw, pitch) => viewer.turn(yaw, pitch)
  function key(e) {
    if (e.altKey || e.ctrlKey || e.metaKey || drag || brush?.disabled()) return
    const { yaw, pitch } = viewer.angle
    const step = Math.PI / (e.shiftKey ? 2 : 12)
    switch (e.code) {
      case 'Space':
        space = true
        canvas.dataset.grab = ''
        break
      case 'ArrowLeft':
        turn(yaw - step, pitch)
        break
      case 'ArrowRight':
        turn(yaw + step, pitch)
        break
      case 'ArrowUp':
        turn(yaw, pitch - step)
        break
      case 'ArrowDown':
        turn(yaw, pitch + step)
        break
      case 'Home':
        turn(0, 0)
        break
      default:
        return
    }
    e.preventDefault()
    e.stopPropagation()
  }
  function releaseSpace(e) {
    if (e?.code && e.code !== 'Space') return
    space = false
    delete canvas.dataset.grab
  }
  function point(e, box) {
    return {
      x: (e.clientX - box.left) / box.width,
      y: (e.clientY - box.top) / box.height,
      pressure: e.pressure,
    }
  }
  const area = brush ? canvas.closest('.paint-stage') : canvas
  function start(e) {
    if (e.target.closest('button')) return
    if (drag || !e.isPrimary || ![0, 2, 5].includes(e.button) || brush?.disabled()) return
    const box = canvas.getBoundingClientRect()
    if (!box.width || !box.height) return
    const p = point(e, box)
    const rotate =
      !brush || brush.turning() || (e.button === 2 && e.pointerType === 'mouse') || space || e.altKey
    const hit = !rotate && viewer.hit(p.x, p.y)
    const paint = !!hit
    if (paint && !brush.start(hit, p, e)) return
    canvas.focus({ preventScroll: true })
    canvas.setPointerCapture(e.pointerId)
    drag = { id: e.pointerId, start: p, last: p, angle: viewer.angle, paint }
    if (!paint) canvas.dataset.turning = ''
    e.preventDefault()
  }
  function sample(p) {
    if (!drag.paint) {
      const rate = Math.PI / 0.8
      turn(drag.angle.yaw + (p.x - drag.start.x) * rate, drag.angle.pitch + (p.y - drag.start.y) * rate)
      return
    }
    // Subdivide long touch jumps against the actual silhouette. A path
    // through empty space (e.g. between star tips) must break there.
    const { last } = drag
    const n = Math.min(96, Math.ceil(Math.hypot(p.x - last.x, p.y - last.y) * 60))
    for (let i = 1; i <= n; i++) {
      const t = i / n
      brush.sample(viewer.hit(last.x + (p.x - last.x) * t, last.y + (p.y - last.y) * t), p.pressure)
    }
    drag.last = p
  }
  function flush(now) {
    frame = 0
    brush?.flush(now)
  }
  function move(e) {
    if (!drag || e.pointerId !== drag.id) return
    const box = canvas.getBoundingClientRect()
    if (!box.width || !box.height) return finish()
    if (drag.paint) for (const event of e.getCoalescedEvents?.() || []) sample(point(event, box))
    sample(point(e, box))
    if (drag?.paint && !frame) frame = requestAnimationFrame(flush)
  }
  function finish(e) {
    if (!drag || (e?.pointerId != null && drag.id !== e.pointerId)) return
    const { id, paint } = drag
    if (e?.type === 'pointerup') {
      const box = canvas.getBoundingClientRect()
      if (box.width && box.height) sample(point(e, box))
    }
    drag = null
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
    delete canvas.dataset.turning
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    if (paint) brush.commit()
  }
  function blur() {
    releaseSpace()
    finish()
  }
  function hide() {
    if (document.hidden) blur()
  }
  const prevent = (e) => {
    if (e.cancelable) e.preventDefault()
  }
  const events = {
    pointermove: move,
    pointerup: finish,
    pointercancel: finish,
    lostpointercapture: finish,
    keydown: key,
    keyup: releaseSpace,
    blur,
  }
  area.addEventListener('pointerdown', start)
  area.addEventListener('contextmenu', prevent)
  for (const [name, fn] of Object.entries(events)) canvas.addEventListener(name, fn)
  canvas.addEventListener('touchstart', prevent, { passive: false })
  window.addEventListener('pagehide', blur)
  window.addEventListener('blur', blur)
  document.addEventListener('visibilitychange', hide)
  return {
    finish,
    dispose() {
      blur()
      for (const [name, fn] of Object.entries(events)) canvas.removeEventListener(name, fn)
      area.removeEventListener('pointerdown', start)
      area.removeEventListener('contextmenu', prevent)
      canvas.removeEventListener('touchstart', prevent)
      window.removeEventListener('pagehide', blur)
      window.removeEventListener('blur', blur)
      document.removeEventListener('visibilitychange', hide)
    },
  }
}
