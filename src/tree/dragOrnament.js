import { visibleBand } from './cameraMath.js'

// Keep the normal button click until the press becomes a lift. Capture on the
// stable plant, not on the temporary ornament button replaced by the preview.
const holding = new WeakMap()
const dragSlop = (event) => (event.pointerType === 'mouse' ? 5 : 9)

export function holdDrag(event, { onPick, onMove, onRelease, onCancel, autoPan }) {
  const root = event.currentTarget
  const down = event.nativeEvent || event
  if (!down.isPrimary || down.button !== 0 || holding.has(root)) return null
  const id = down.pointerId
  const slop = dragSlop(down)
  const events = new AbortController()
  const listen = { capture: true, signal: events.signal }
  let lifted = false
  let frame, previous
  let elapsed = 0,
    moved = false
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
  // Continue while held against a moving edge even without pointermove.
  // A stationary long press alone must never start scrolling.
  function draw(now = performance.now()) {
    frame = undefined
    if (events.signal.aborted) return
    if (!root.isConnected || root.closest('[inert],[data-modal]')) return cancel()
    const dt = previous == null ? 1 / 60 : Math.max(0.001, Math.min(0.05, (now - previous) / 1000))
    const camera = moved && autoPan?.(latest, dt, elapsed)
    if (events.signal.aborted) return
    if (camera) {
      if (previous == null) root.dataset.steering = ''
      previous = now
      elapsed += dt
      frame = requestAnimationFrame(draw)
    } else {
      if (previous != null) delete root.dataset.steering
      previous = undefined
      elapsed = 0
    }
    onMove(latest, camera)
  }
  function move(e) {
    if (e.pointerId !== id) return
    // A mouse can return from outside the window after an unobserved up.
    if (down.pointerType === 'mouse' && e.buttons != null && !(e.buttons & 1)) return cancel()
    latest = e
    moved ||= Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) >= slop
    if (!lifted) {
      if (!moved) return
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
    delete root.dataset.steering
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
  window.addEventListener('resize', cancel, listen)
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

function contains(rect, x, y, inset = 0, vertical = inset) {
  return (
    x >= rect.left + inset &&
    x <= rect.right - inset &&
    y >= rect.top + vertical &&
    y <= rect.bottom - vertical
  )
}

// Pointer capture keeps event.target on the plant even above a control.
// Check the actual surface under the finger and the centre of the glass.
// A masked edge or a gift touching only the rim needs the upper layer too,
// but does not disqualify an otherwise visible branch.
export function carriedTarget(root, held, event, view) {
  const box = root.getBoundingClientRect()
  const target = dragTarget(held, event, box, view)
  if (!target.point) return target
  const doc = root.ownerDocument
  const screen = doc.defaultView.visualViewport
  const width = screen?.width ?? doc.documentElement.clientWidth
  const height = screen?.height ?? doc.documentElement.clientHeight
  const left = screen?.offsetLeft ?? 0
  const top = screen?.offsetTop ?? 0
  const x = event.clientX - held.grip.x
  const y = event.clientY - held.grip.y
  const size = box.width * held.placement.diameter * (target.point.scale ?? 1) * 0.01
  const radius = Math.max(0, Math.min(size, width - 12, height - 12)) / 2
  const pad = radius + 6
  // Clamp only the artwork. Never turn a release past the edge of the
  // screen into a drop on the last branch by clamping the input itself.
  const frame = {
    left: Math.max(left + pad, Math.min(left + width - pad, x)),
    top: Math.max(top + pad, Math.min(top + height - pad, y)),
    width: radius * 2,
  }
  function onTree(u, v) {
    if (u < left || v < top || u >= left + width || v >= top + height) return false
    const node = doc.elementFromPoint(u, v)
    return node === root || (!!node && root.contains(node) && !!node.closest('button.hanging'))
  }
  const blocked =
    !onTree(event.clientX, event.clientY) ||
    ((held.grip.x || held.grip.y) && !onTree(x, y)) ||
    (target.valid && !onTree(box.left + target.hook.x * box.width, box.top + target.hook.y * box.height))
  const fadeX = held.detail ? Math.min(20, view.width * 0.06) : 0
  const fadeY = held.detail ? view.height * 0.05 : 0
  const floating =
    blocked ||
    frame.left !== x ||
    frame.top !== y ||
    !contains(view, x, y, radius + fadeX, radius + fadeY) ||
    !contains(box, x, y, radius) ||
    !onTree(x - radius, y) ||
    !onTree(x + radius, y) ||
    !onTree(x, y - radius) ||
    !onTree(x, y + radius)
  return blocked
    ? { point: target.point, hook: held.placement.start, valid: false, outside: true, floating, frame }
    : { ...target, floating, frame }
}

// The loose glass follows the pointer even between boughs. Only a separate
// legal hook can make it into a place command, never this transient point.
export function dragTarget(
  { placement, neighbours, origin, grip, down, startBox, size, page, detail },
  event,
  box,
  view,
) {
  const { start, nearest, diameter } = placement
  if (!box.width || !box.height) return { hook: start, valid: false, outside: true }
  const { clientX, clientY } = event
  const dx = clientX - down.clientX + (startBox ? startBox.left - box.left : 0)
  const dy = clientY - down.clientY + (startBox ? startBox.top - box.top : 0)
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
  const [top, bottom] = visibleBand(size, page, detail)
  const inView = (p) =>
    p.y >= top &&
    p.y <= bottom &&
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
