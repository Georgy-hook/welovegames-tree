// Shared by the studio, the bag and guest views. Angles belong to the
// viewer, never the item, so inspecting the back cannot turn a purchase.
export function glassControls(canvas, viewer, brush) {
  const area = brush ? canvas.closest('.paint-stage') : canvas
  let drag,
    frame,
    hover,
    hoverFrame,
    space = false

  function point(e, box) {
    return {
      x: (e.clientX - box.left) / box.width,
      y: (e.clientY - box.top) / box.height,
      pressure: e.pressure,
    }
  }

  // Hover needs only the latest ray per frame. While drawing, reuse the
  // final ray of the stroke instead of querying the mesh a second time.
  function hideCursor() {
    if (hoverFrame) cancelAnimationFrame(hoverFrame)
    hoverFrame = hover = null
    brush?.cursor?.()
  }
  function showHover() {
    hoverFrame = 0
    if (!hover || drag || brush.disabled() || brush.turning() || space) return hideCursor()
    const box = canvas.getBoundingClientRect()
    if (!box.width || !box.height) return hideCursor()
    const p = point(hover, box)
    brush.cursor(p, !!viewer.hit(p.x, p.y), hover)
  }
  function queueHover(e) {
    if (!brush?.cursor || drag) return
    if (e.pointerType === 'touch' || e.buttons || e.target.closest('button')) return hideCursor()
    hover = e
    if (!hoverFrame) hoverFrame = requestAnimationFrame(showHover)
  }

  function key(e) {
    if (e.altKey || e.ctrlKey || e.metaKey || drag || brush?.disabled()) return
    const { yaw, pitch } = viewer.angle
    const step = Math.PI / (e.shiftKey ? 2 : 12)
    switch (e.code) {
      case 'Space':
        holdSpace(e)
        break
      case 'ArrowLeft':
        viewer.turn(yaw - step, pitch)
        break
      case 'ArrowRight':
        viewer.turn(yaw + step, pitch)
        break
      case 'ArrowUp':
        viewer.turn(yaw, pitch - step)
        break
      case 'ArrowDown':
        viewer.turn(yaw, pitch + step)
        break
      case 'Home':
        viewer.turn(0, 0)
        break
      default:
        return
    }
    if (hover) queueHover(hover)
    e.preventDefault()
    e.stopPropagation()
  }
  // Track Space even when a tool still has focus. Only consume keyboard
  // events on the canvas itself, so buttons keep native activation.
  function holdSpace(e) {
    if (e.code !== 'Space' || e.ctrlKey || e.altKey || e.metaKey || drag || brush?.disabled()) return
    space = true
    canvas.dataset.grab = ''
    hideCursor()
  }
  function releaseSpace(e) {
    if (e?.code && e.code !== 'Space') return
    space = false
    delete canvas.dataset.grab
  }

  function center() {
    let x = 0,
      y = 0
    for (const p of drag.points.values()) {
      x += p.x
      y += p.y
    }
    return { x: x / drag.points.size, y: y / drag.points.size }
  }
  function orbit() {
    if (drag.paint && !drag.pending) commit()
    drag.paint = false
    drag.pending = null
    drag.start = center()
    drag.angle = viewer.angle
    canvas.dataset.turning = ''
    hideCursor()
  }
  function start(e) {
    if (e.target.closest('button') || brush?.disabled() || ![0, 2, 5].includes(e.button)) return
    const touch = e.pointerType === 'touch'
    if (!drag && !e.isPrimary) return
    if (drag && (!touch || !drag.touch || drag.points.has(e.pointerId))) return
    const box = canvas.getBoundingClientRect()
    if (!box.width || !box.height) return
    const p = point(e, box)
    if (drag) {
      canvas.setPointerCapture(e.pointerId)
      drag.points.set(e.pointerId, p)
      orbit()
      e.preventDefault()
      return
    }
    const rotate =
      !brush || brush.turning() || (e.button === 2 && e.pointerType === 'mouse') || space || e.altKey
    const hit = !rotate && viewer.hit(p.x, p.y)
    // Keep a resting first finger provisional. A second finger can take
    // over for rotation without an undo entry, even after a long hold.
    const pending = hit && touch ? { hit, event: e } : null
    if (hit && !pending && !brush.start(hit, p, e)) return
    canvas.focus({ preventScroll: true })
    canvas.setPointerCapture(e.pointerId)
    drag = { points: new Map([[e.pointerId, p]]), touch, last: p, paint: !!hit, pending, inside: !!hit }
    if (hit) {
      hideCursor()
      brush.cursor?.(p, true, e, true)
      // A down followed by several moves in the same display frame
      // should only upload the texture once. commit() also flushes taps.
      if (!pending) frame = requestAnimationFrame(flush)
    } else orbit()
    e.preventDefault()
  }

  function sample(p, box, up) {
    // Subdivide long touch jumps against the actual silhouette. A path
    // through empty space (e.g. between star tips) must break there.
    const { last, pending } = drag
    const distance = Math.hypot(p.x - last.x, p.y - last.y)
    if (pending) {
      const tap = distance * box.width < 4
      if (tap && !up) return
      if (!brush.start(pending.hit, last, pending.event)) return
      drag.pending = null
      if (tap) return
    }
    const n = Math.min(96, Math.ceil(distance * 60))
    for (let i = 1; i <= n; i++) {
      const t = i / n
      const hit = viewer.hit(last.x + (p.x - last.x) * t, last.y + (p.y - last.y) * t)
      brush.sample(hit, p.pressure)
      drag.inside = !!hit
    }
    drag.last = p
  }
  function flush(now) {
    frame = 0
    brush.flush(now)
  }
  function commit() {
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    brush.commit()
  }
  function move(e) {
    if (!drag) return queueHover(e)
    if (!drag.points.has(e.pointerId)) return
    const box = canvas.getBoundingClientRect()
    if (!box.width || !box.height) return finish()
    const p = point(e, box)
    drag.points.set(e.pointerId, p)
    if (!drag.paint) {
      const mid = center()
      const rate = Math.PI / 0.8
      viewer.turn(
        drag.angle.yaw + (mid.x - drag.start.x) * rate,
        drag.angle.pitch + (mid.y - drag.start.y) * rate,
      )
      return
    }
    for (const event of e.getCoalescedEvents?.() || []) sample(point(event, box), box)
    sample(p, box, e.type === 'pointerup')
    if (e.type !== 'pointerup') brush.cursor?.(p, drag.inside, e, true)
    if (!drag.pending && e.type !== 'pointerup' && !frame) frame = requestAnimationFrame(flush)
  }
  function release(id) {
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
  }
  function finish(e) {
    if (e?.pointerId == null) hideCursor()
    if (!drag || (e?.pointerId != null && !drag.points.has(e.pointerId))) return
    if (e?.type === 'pointerup') move(e)
    if (!drag) return
    if (e?.pointerId != null && drag.points.size > 1) {
      drag.points.delete(e.pointerId)
      release(e.pointerId)
      // Rebase at the remaining finger. It keeps rotating until lifted.
      orbit()
      return
    }
    const { points, paint, pending } = drag
    drag = null
    for (const id of points.keys()) release(id)
    delete canvas.dataset.turning
    if (paint && !pending) commit()
    if (e?.type === 'pointerup' && e.pointerType !== 'touch') queueHover(e)
    else hideCursor()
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
    pointerup: finish,
    pointercancel: finish,
    lostpointercapture: finish,
    keydown: key,
    blur,
  }
  area.addEventListener('pointerdown', start)
  area.addEventListener('pointermove', move)
  area.addEventListener('pointerleave', hideCursor)
  area.addEventListener('contextmenu', prevent)
  for (const [name, fn] of Object.entries(events)) canvas.addEventListener(name, fn)
  canvas.addEventListener('touchstart', prevent, { passive: false })
  if (brush) window.addEventListener('keydown', holdSpace)
  window.addEventListener('keyup', releaseSpace)
  window.addEventListener('pagehide', blur)
  window.addEventListener('blur', blur)
  document.addEventListener('visibilitychange', hide)
  return {
    finish,
    dispose() {
      blur()
      for (const [name, fn] of Object.entries(events)) canvas.removeEventListener(name, fn)
      area.removeEventListener('pointerdown', start)
      area.removeEventListener('pointermove', move)
      area.removeEventListener('pointerleave', hideCursor)
      area.removeEventListener('contextmenu', prevent)
      canvas.removeEventListener('touchstart', prevent)
      if (brush) window.removeEventListener('keydown', holdSpace)
      window.removeEventListener('keyup', releaseSpace)
      window.removeEventListener('pagehide', blur)
      window.removeEventListener('blur', blur)
      document.removeEventListener('visibilitychange', hide)
    },
  }
}
