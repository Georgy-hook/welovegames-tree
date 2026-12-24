import { visiblePosition } from './layout.js'

// Keep the normal button click until the press becomes a lift. Capture on the
// stable plant, not on the temporary ornament button replaced by the preview.
const holding = new WeakMap()

export function holdDrag(event, { onPick, onMove, onRelease, onCancel }) {
  const root = event.currentTarget
  const down = event.nativeEvent || event
  if (!down.isPrimary || down.button !== 0 || holding.has(root)) return null
  const id = down.pointerId
  const slop = down.pointerType === 'mouse' ? 5 : 9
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
    latest = e
    if (!lifted) {
      if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < slop) return
      lift()
    } else if (frame == null) frame = requestAnimationFrame(draw)
  }
  function end(e) {
    if (e.pointerId !== id) return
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
  function finish(e) {
    if (events.signal.aborted) return
    events.abort()
    clearTimeout(timer)
    if (frame != null) cancelAnimationFrame(frame)
    holding.delete(root)
    delete root.dataset.holding
    if (root.hasPointerCapture?.(id)) root.releasePointerCapture(id)
    if (lifted || !e) swallowClick(id, !e)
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
  window.addEventListener('pointerdown', cancel, listen)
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

// Aim relative to the original centre. A finger catching the rim (or a small
// near miss) must not yank the ornament sideways on pickup. Never let the
// camera's clamp turn an off-tree release into a placement on the last bough.
export function dragTarget({ placement, origin, down, size, page, detail }, point, box) {
  const { start, nearest, diameter } = placement
  const dx = point.clientX - down.clientX
  const dy = point.clientY - down.clientY
  if (!box.width || !box.height || Math.hypot(dx, dy) < 4) return { hook: start, valid: false }
  const x = origin.x + dx / box.width
  const y = origin.y + dy / box.height
  const requested = visiblePosition({ x, y }, size, page, detail)
  const edge = 0.965 / size - 0.06
  const inView = (p) => !detail || (page ? p.y <= edge : p.y >= 1 - edge)
  const hook = nearest(requested, inView)
  const within = Math.min(box.height * 0.13, Math.max(19, diameter * box.width * 0.009))
  const valid =
    !!hook &&
    hook !== start &&
    inView(hook) &&
    Math.hypot((hook.x - x) * box.width, (hook.y - y) * box.height) <= within &&
    Math.hypot((hook.x - start.x) * box.width, (hook.y - start.y) * box.height) >= 3
  return { hook: valid ? hook : start, valid, outside: !valid && Math.hypot(dx, dy) > within }
}
