import { visibleBand } from './cameraMath.js'

// Keep the normal button click until a lift or a turn claims the press.
// The plant survives even when a preview replaces the ornament button.
const holding = new WeakMap()
const dragSlop = (event) => (event.pointerType === 'mouse' ? 5 : 9)
const holdDelay = 310
const stopDelay = 95
const turnInterval = 1000 / 60 - 1

// Measure in CSS px/ms on the pointer's own clock, independent of paint rate.
// Accumulate tiny or closely spaced samples before dividing. A duplicate
// event, a vertical move or finger jitter must not restart the idle clock.
function turnVelocity(down) {
  let x = down.clientX
  let time = down.timeStamp
  let speed = 0
  function sample({ clientX, timeStamp, pointerId }) {
    if (pointerId != null && pointerId !== down.pointerId) return
    if (!Number.isFinite(clientX) || !Number.isFinite(timeStamp) || timeStamp < time) return
    const dt = timeStamp - time
    if (!Number.isFinite(time) || dt >= stopDelay) speed = 0
    else {
      const dx = clientX - x
      if (Math.abs(dx) <= 2) return
      if (dt < 4) {
        if (dx * speed < 0) speed = 0
        return
      }
      const next = dx / dt
      // Forget an old direction immediately. Otherwise use a time-based
      // average so high-rate stylus input and a 60 Hz mouse feel alike.
      speed = speed * next <= 0 ? next : next + (speed - next) * Math.exp(-dt / 16)
    }
    x = clientX
    time = timeStamp
  }
  return (event, released = false) => {
    const batch = event.getCoalescedEvents?.()
    if (batch) {
      for (const point of batch) {
        if (point.timeStamp <= event.timeStamp) sample(point)
      }
    }
    sample(event)
    if (!released) return
    const age = (event.timeStamp - time) / stopDelay
    if (!Number.isFinite(age) || age < 0 || age >= 1) return 0
    // Let go gently after a pause, even if the last moving sample was fast.
    const velocity = speed * (1 - age * age * (3 - 2 * age))
    return Number.isFinite(velocity) && Math.abs(velocity) >= 0.1 ? velocity : 0
  }
}

export function holdDrag(
  event,
  { onPick, onMove, onRelease, onCancel, autoPan, onTurn, onTurnEnd, turnOnly = false },
) {
  const root = event.currentTarget
  const down = event.nativeEvent || event
  if (!down.isPrimary || down.button !== 0 || holding.has(root)) return null
  const id = down.pointerId
  const slop = dragSlop(down)
  const velocity = onTurn && onTurnEnd ? turnVelocity(down) : null
  const events = new AbortController()
  const listen = { capture: true, signal: events.signal }
  let mode = null
  let frame, previous, turnStamp, turnSent
  let elapsed = 0,
    moved = false
  let latest = down
  const timer = onTurn && turnOnly ? undefined : setTimeout(() => begin('drag'), holdDelay)
  holding.set(root, cancel)

  // Only the first movement beyond tap slop picks the axis. Once a drag
  // starts (including after a hold), it can travel in any direction.
  function choose(e, released = false) {
    const dx = e.clientX - down.clientX
    const dy = e.clientY - down.clientY
    if (Math.hypot(dx, dy) < slop) return
    moved = true
    // A busy frame can delay the hold timer past the input event.
    const held = e.timeStamp - down.timeStamp >= holdDelay
    if (onTurn && (turnOnly || !held) && Math.abs(dx) > Math.abs(dy)) return begin('turn', released)
    if (onTurn && turnOnly) return cancel()
    begin('drag', released)
  }
  function begin(action, released = false) {
    if (mode || events.signal.aborted) return
    clearTimeout(timer)
    if (!root.isConnected || root.closest('[inert],[data-modal]')) return cancel()
    mode = action
    // A fast flick may arrive as a single pointerup, too late to capture.
    if (!released) {
      try {
        root.setPointerCapture(id)
        if (root.hasPointerCapture && !root.hasPointerCapture(id)) return cancel()
      } catch {
        return cancel()
      }
    }
    if (mode === 'drag') {
      if (!released) root.dataset.holding = ''
      if (onPick(down) === false) return cancel()
    }
    if (!released) draw()
  }
  // Continue while held against a moving edge even without pointermove.
  // A stationary long press alone must never start scrolling.
  function draw(now = performance.now()) {
    frame = undefined
    if (events.signal.aborted) return
    if (!root.isConnected || root.closest('[inert],[data-modal]')) return cancel()
    if (mode === 'turn') {
      turnStamp = latest.timeStamp
      turnSent = performance.now()
      return onTurn(latest.clientX - down.clientX, down)
    }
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
    // Chromium sends the same physical sample again on the next aligned
    // pointermove. Don't apply that sample twice or rewind a newer turn.
    if (
      latest !== down &&
      e.timeStamp <= latest.timeStamp &&
      (latest.type === 'pointerrawupdate' || e.type === 'pointerrawupdate')
    )
      return
    latest = e
    if (mode !== 'drag') velocity?.(e)
    if (!mode) return choose(e)
    moved ||= Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) >= slop
    // A worker can render while this window is busy. Deliver a fresh
    // sample immediately after a frame interval, but still merge bursts
    // (including old events arriving together after a long task).
    if (
      mode === 'turn' &&
      e.timeStamp - turnStamp >= turnInterval &&
      performance.now() - turnSent >= turnInterval
    ) {
      if (frame != null) cancelAnimationFrame(frame)
      return draw()
    }
    if (frame == null) frame = requestAnimationFrame(draw)
  }
  function end(e) {
    if (e.pointerId !== id) return
    if (!root.isConnected || root.closest('[inert],[data-modal]')) return cancel()
    if (!mode) choose(e, true)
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
    if (root.hasPointerCapture?.(id)) root.releasePointerCapture(id)
    if (!replaced && (mode || !e)) swallowClick(id, !e)
    // Keep the drop surface clear until onRelease has tested the final point.
    try {
      if (!e) onCancel()
      else if (mode === 'turn') {
        const dx = e.clientX - down.clientX
        if (onTurnEnd) onTurnEnd(dx, down, velocity(e, true))
        else onTurn(dx, down)
      } else if (mode === 'drag') onRelease(e)
    } finally {
      delete root.dataset.holding
    }
  }
  window.addEventListener('pointermove', move, listen)
  if (turnOnly && onTurn && down.pointerType === 'touch' && 'onpointerrawupdate' in window) {
    window.addEventListener('pointerrawupdate', move, { ...listen, passive: true })
  }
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
  // A mobile toolbar can resize the viewport during a swipe. The turn
  // uses CSS pixels from the press and does not depend on branch bounds.
  window.addEventListener(
    'resize',
    () => {
      if (mode !== 'turn' && !(onTurn && turnOnly)) cancel()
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
