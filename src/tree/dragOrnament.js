// Keep the normal button click until the press becomes a lift. Capture on the
// stable plant, not on the temporary ornament button replaced by the preview.
const holding = new WeakMap()
const dragSlop = (event) => (event.pointerType === 'mouse' ? 5 : 9)

export function holdDrag(event, { onPick, onMove, onRelease, onCancel }) {
  const root = event.currentTarget
  const down = event.nativeEvent || event
  if (!down.isPrimary || down.button !== 0 || holding.has(root)) return null
  const id = down.pointerId
  const slop = dragSlop(down)
  const events = new AbortController()
  const listen = { capture: true, signal: events.signal }
  let lifted = false
  let frame
  let latest = down
  const timer = setTimeout(lift, 310)
  holding.set(root, cancel)

  function lift() {
    if (lifted || events.signal.aborted) return
    clearTimeout(timer)
    if (!root.isConnected || root.closest('[inert],[data-modal]')) return cancel()
    lifted = true
    try {
      root.setPointerCapture(id)
      if (root.hasPointerCapture && !root.hasPointerCapture(id)) return cancel()
    } catch {
      return cancel()
    }
    root.dataset.holding = ''
    if (onPick(down) === false) return cancel()
    draw()
  }
  function draw() {
    frame = undefined
    if (!events.signal.aborted) onMove(latest)
  }
  function move(e) {
    if (e.pointerId !== id) return
    // A mouse can return from outside the window after an unobserved up.
    if (down.pointerType === 'mouse' && e.buttons != null && !(e.buttons & 1)) return cancel()
    latest = e
    if (!lifted) {
      if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < slop) return
      lift()
    } else if (frame == null) frame = requestAnimationFrame(draw)
  }
  function end(e) {
    if (e.pointerId !== id) return
    if (!root.isConnected || root.closest('[inert],[data-modal]')) return cancel()
    // Fast flicks may have no intermediate move event.
    if (!lifted && Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) >= slop) {
      // The pointer is already up, so requesting capture would throw.
      lifted = true
      if (onPick(down) === false) return cancel()
    }
    finish(e)
  }
  function cancel() {
    finish(null)
  }
  function finish(e, replaced = false) {
    if (events.signal.aborted) return
    events.abort()
    clearTimeout(timer)
    if (frame != null) cancelAnimationFrame(frame)
    holding.delete(root)
    delete root.dataset.holding
    if (root.hasPointerCapture?.(id)) root.releasePointerCapture(id)
    if (!replaced && (lifted || !e)) swallowClick(id, !e)
    if (!e) onCancel()
    else if (lifted) onRelease(e)
  }
  window.addEventListener('pointermove', move, listen)
  window.addEventListener('pointerup', end, listen)
  window.addEventListener(
    'pointercancel',
    (e) => {
      if (e.pointerId === id) cancel()
    },
    listen,
  )
  // Reusing a mouse id means the previous press is over. Don't install a
  // click guard in the middle of the fresh press that would consume its tap.
  window.addEventListener('pointerdown', (e) => finish(null, e.pointerId === id), listen)
  // Transferring implicit touch capture from the original button is normal.
  root.addEventListener(
    'lostpointercapture',
    (e) => {
      if (e.target === root && e.pointerId === id) cancel()
    },
    listen,
  )
  root.addEventListener('contextmenu', (e) => e.preventDefault(), listen)
  root.addEventListener('dragstart', (e) => e.preventDefault(), listen)
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        cancel()
      } else if (e.key === 'Tab') cancel()
    },
    listen,
  )
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) cancel()
    },
    listen,
  )
  window.addEventListener('pagehide', cancel, listen)
  window.addEventListener(
    'blur',
    (e) => {
      if (e.target === window) cancel()
    },
    listen,
  )
  return cancel
}

// Native clicks can arrive after React has remounted the original ornament.
// Never consume the next deliberate pointer press or a keyboard activation.
function swallowClick(id, canceled) {
  const cleanup = new AbortController()
  const opts = { capture: true, signal: cleanup.signal }
  const timer = setTimeout(clear, canceled ? 5000 : 600)
  function clear() {
    clearTimeout(timer)
    cleanup.abort()
  }
  window.addEventListener(
    'pointerdown',
    (event) => {
      if (event.isPrimary) clear()
    },
    opts,
  )
  window.addEventListener(
    'click',
    (event) => {
      if (!event.detail || (event.pointerId > 0 && event.pointerId !== id)) return
      event.preventDefault()
      event.stopPropagation()
      clear()
    },
    opts,
  )
}

// The rendered centre can be in flight between two mounts. Keep the contact
// in screen pixels so a camera transition cannot pull the rim out of the hand.
export function gripOffset(event, rect) {
  return {
    x: event.clientX - rect.left - rect.width / 2,
    y: event.clientY - rect.top - rect.height / 2,
  }
}

function contains(rect, x, y, inset = 0) {
  return (
    x >= rect.left + inset &&
    x <= rect.right - inset &&
    y >= rect.top + inset &&
    y <= rect.bottom - inset
  )
}

// The loose glass follows the pointer even between boughs. Only a separate
// legal hook can make it into a place command, never this transient point.
export function dragTarget(
  { placement, neighbours, origin, grip, down, size, page, detail },
  event,
  box,
  view,
) {
  const { start, nearest, diameter } = placement
  if (!box.width || !box.height) return { hook: start, valid: false, outside: true }
  const { clientX, clientY } = event
  const dx = clientX - down.clientX
  const dy = clientY - down.clientY
  const x = grip ? (clientX - grip.x - box.left) / box.width : origin.x + dx / box.width
  const y = grip ? (clientY - grip.y - box.top) / box.height : origin.y + dy / box.height
  const point = { ...start, x, y }
  const invalid = { point, hook: start, valid: false }
  if (Math.hypot(dx, dy) < dragSlop(down)) return invalid
  if (
    view &&
    (!contains(view, clientX, clientY) ||
      !contains(box, clientX, clientY) ||
      !contains(view, box.left + x * box.width, box.top + y * box.height))
  )
    return { ...invalid, outside: true }
  // A release over another glass shouldn't bounce to a neighbouring branch.
  // Its radius is smaller than the minimum spacing of legal hook centres.
  if (
    (neighbours ?? placement.positions).some(
      ({ point: p }) =>
        Math.hypot((p.x - x) * box.width, (p.y - y) * box.height) <=
        diameter * box.width * (p.scale ?? 1) * 0.005,
    )
  )
    return { ...invalid, outside: true }
  const edge = 0.965 / size - 0.06
  const inView = (p) =>
    (!detail || (page ? p.y <= edge : p.y >= 1 - edge)) &&
    (!view ||
      contains(
        view,
        box.left + p.x * box.width,
        box.top + p.y * box.height,
        box.width * diameter * (p.scale ?? 1) * 0.005,
      ))
  const hook = nearest(point, inView)
  const within = Math.min(box.height * 0.13, Math.max(19, diameter * box.width * 0.009))
  const valid =
    !!hook &&
    hook !== start &&
    inView(hook) &&
    Math.hypot((hook.x - x) * box.width, (hook.y - y) * box.height) <= within &&
    Math.hypot((hook.x - start.x) * box.width, (hook.y - start.y) * box.height) >= 3
  return valid ? { point, hook, valid } : { ...invalid, outside: Math.hypot(dx, dy) > within }
}
