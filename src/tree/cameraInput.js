import { flushSync } from 'react-dom'
import { edgePan } from './edgePan.js'
import { motionAllowed } from '../motion.js'
import { maxSize, projection, reframe, wheelScale } from './cameraMath.js'

const centre = { x: 0.5, y: 0.5 }
const swiped = (start, e) => Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) >= 8
const resized = (a, b) => a.width !== b.width || a.height !== b.height

function point(e, box) {
  return { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height }
}

function pinch([a, b], box) {
  return {
    x: ((a.clientX + b.clientX) / 2 - box.left) / box.width,
    y: ((a.clientY + b.clientY) / 2 - box.top) / box.height,
    distance: Math.max(12, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
  }
}

export function cameraInput(view, selected, read, commit, readViewport, finish) {
  const events = new AbortController()
  const listen = { capture: true, signal: events.signal }
  const fingers = new Map()
  const plant = view.querySelector('.plant')
  const game = view.parentElement
  const snow = game.querySelector('.village')
  // The frame stays still while the plant moves. Read the latest measurement
  // on each sample, including after a resize during a two-finger gesture.
  const viewport = () => readViewport?.() ?? view.getBoundingClientRect()
  let pan, pair, consumed, frame, idle, goal, focus, press, captured
  const blocked = () => view.closest('[inert],[data-modal]') || document.hidden

  function stop() {
    cancelAnimationFrame(frame)
    goal = null
  }
  function draw(next) {
    // CSS transitions would keep the hit targets chasing the gesture.
    if (!('camera' in view.dataset)) view.dataset.camera = ''
    clearTimeout(idle)
    idle = setTimeout(() => {
      finish?.()
      delete view.dataset.camera
    }, 160)
    // Keep consuming a drag at a limit, but don't render the same close-up
    // repeatedly. Overview still has to clear the saved zoom of the editor.
    const current = read()
    if (
      current.detail &&
      current.ratio === next.ratio &&
      current.height === next.height &&
      current.size === next.size &&
      current.side === next.side &&
      current.page === next.page
    )
      return
    commit(next)
  }
  function zoom(scale, anchor) {
    const current = read()
    const size = reframe(
      current,
      (goal == null ? current.size : goal * current.fit) * scale,
      anchor,
    ).size
    focus = anchor
    if (goal != null) {
      goal = size / current.fit
      return
    }
    if (size === current.size) return
    if (!motionAllowed()) return draw(reframe(current, size, anchor))
    goal = size / current.fit
    let previous = performance.now()
    function step(time) {
      if (blocked()) return stop()
      const camera = read()
      const target = Math.min(maxSize, goal * camera.fit)
      const progress = 1 - Math.exp(-Math.max(1, time - previous) / 48)
      previous = time
      const next = camera.size + (target - camera.size) * progress
      const done = Math.abs(next - target) < 0.001
      draw(reframe(camera, done ? target : next, focus))
      if (done) goal = null
      else frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
  }
  function wheel(e) {
    const scale = wheelScale(e)
    if (scale === 1 || e.defaultPrevented || fingers.size || blocked()) return
    const box = viewport()
    if (!box.width || !box.height) return
    e.preventDefault()
    zoom(scale, point(e, box))
  }

  function overview() {
    stop()
    const camera = read()
    draw(projection(camera.ratio, camera.height, null, camera.editing, camera.landscape))
  }
  function keys(e) {
    if (
      e.defaultPrevented ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.isComposing ||
      blocked() ||
      fingers.size
    )
      return
    const camera = read()
    if (e.key === '+' || e.key === '=' || e.key === '-') {
      const target = e.target.closest('.hanging,.winter-star') || view.querySelector('.preview')
      const box = target?.getBoundingClientRect()
      const anchor = box
        ? point({ clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 }, viewport())
        : centre
      const step = 1.18
      zoom(e.key === '-' ? 1 / step : step, anchor)
    } else if (e.key === '0') {
      overview()
    } else if (camera.detail && !selected) {
      const moves = {
        PageUp: { page: 1, side: 0 },
        PageDown: { page: 0, side: 0 },
        ArrowUp: { page: camera.page + 0.2 },
        ArrowDown: { page: camera.page - 0.2 },
        ArrowLeft: { side: camera.side - 0.1 },
        ArrowRight: { side: camera.side + 0.1 },
      }
      if (!moves[e.key] || (e.target !== view && e.key.startsWith('Arrow'))) return
      stop()
      draw(projection(camera.ratio, camera.height, { ...camera, ...moves[e.key] }))
    } else return
    e.preventDefault()
  }

  // Record before React's ornament handlers. Claiming a drag removes the
  // one-finger pan only. A second touch cancels holdDrag in window capture
  // and can still use the first finger to start a pinch.
  function down(e) {
    if (e.button !== 0 || blocked()) return
    if (e.isPrimary) {
      clear()
      consumed = false
      // The placement surface owns single-finger aiming. Other surfaces
      // can receive a compatibility click even after an out-and-back swipe.
      if (!selected || e.currentTarget !== view) press = { start: e, moved: false }
      if (!selected && read().detail) {
        const box = viewport()
        if (box.width && box.height) pan = { start: e, ...anchor(e, box) }
      }
    } else if (!fingers.size || e.pointerType !== 'touch') return
    fingers.set(e.pointerId, e)
    if (fingers.size < 2) return
    pan = null
    consumed = true
    if (fingers.size === 2 && !startPair()) return
    if (plant) plant.dataset.panning = ''
    e.preventDefault()
    e.stopPropagation()
  }
  // The viewport can be measured before React commits its new aspect.
  function lensAt(box) {
    const camera = read()
    const ratio = box.width / box.height
    return camera.ratio === ratio ? camera : projection(ratio, camera.height, camera)
  }
  function anchor(event, box) {
    return { camera: lensAt(box), width: box.width, height: box.height, from: point(event, box) }
  }
  function panTo(previous, event, box) {
    if (resized(pan, box)) Object.assign(pan, anchor(previous, box))
    draw(reframe(pan.camera, pan.camera.size, pan.from, point(event, box)))
  }
  function startPair(box = viewport()) {
    if (!box.width || !box.height) return clear()
    pair = { ...pinch(fingers.values(), box), camera: lensAt(box), width: box.width, height: box.height }
    return true
  }
  // A small target may reserve horizontal drags and still let the
  // player pan vertically. Decide once, even on a lone pointerup.
  function resolvePan(e) {
    if (!pan?.allowPan || e.pointerId !== pan.start.pointerId) return
    const allow = pan.allowPan(e)
    if (allow === false) pan = press = null
    else if (allow) pan.allowPan = null
  }
  function move(e) {
    if (!fingers.has(e.pointerId)) return
    if (blocked() || (e.pointerType === 'mouse' && !(e.buttons & 1))) return clear()
    const previous = fingers.get(e.pointerId)
    if (previous.type === 'pointerrawupdate' && previous.timeStamp >= e.timeStamp) {
      if (consumed && e.cancelable) e.preventDefault()
      if (consumed) e.stopPropagation()
      return
    }
    resolvePan(e)
    if (press?.start.pointerId === e.pointerId) press.moved ||= swiped(press.start, e)
    if (!pair && !pan && !consumed) {
      fingers.set(e.pointerId, e)
      return
    }
    const box = viewport()
    if (!box.width || !box.height) return clear()
    // Rebase the previous contact(s), not the start of the entire gesture.
    // A resize by itself must not move the lens a second time.
    if (pair && fingers.size === 2 && resized(pair, box)) startPair(box)
    fingers.set(e.pointerId, e)
    if (pair) {
      if (fingers.size === 2) {
        const next = pinch(fingers.values(), box)
        // While React commits another player's feed, read() may still
        // point at an earlier paint. Integrate both fingers against the
        // last input lens, never multiply a stale size by the next delta.
        const lens = pair.camera
        const fresh = reframe(lens, (lens.size * next.distance) / pair.distance, pair, next)
        draw(fresh)
        Object.assign(pair, next, { camera: fresh })
      }
    } else if (pan) {
      if (!consumed) {
        if (!swiped(pan.start, e)) return
        consumed = true
        if (plant) plant.dataset.panning = ''
        try {
          view.setPointerCapture(e.pointerId)
          captured = e.pointerId
        } catch {
          // A queued move may arrive after the browser dropped capture.
          return clear()
        }
      }
      panTo(previous, e, box)
    }
    if (consumed) {
      if (e.cancelable) e.preventDefault()
      e.stopPropagation()
    }
  }
  function up(e) {
    const previous = fingers.get(e.pointerId)
    if (!fingers.delete(e.pointerId)) return
    resolvePan(e)
    if (press?.start.pointerId === e.pointerId) {
      if (e.type === 'pointerup' && !consumed && (press.moved || swiped(press.start, e))) {
        consumed = true
        // A fast swipe can arrive as a single up, too late to capture.
        if (pan && !blocked()) {
          const box = viewport()
          if (box.width && box.height) panTo(previous, e, box)
        }
      }
      press = null
    }
    if (captured === e.pointerId) releaseCapture()
    if (consumed) e.preventDefault()
    if (!fingers.size && plant) delete plant.dataset.panning
    pan = null
    // A third finger may have replaced either member of the pinch.
    if (fingers.size === 2) startPair()
    else pair = null
  }
  function releaseCapture() {
    const id = captured
    captured = null
    if (id == null || !view.hasPointerCapture?.(id)) return
    try {
      view.releasePointerCapture(id)
    } catch {
      // The pointer may already have been dropped on blur or cancellation.
    }
  }
  function clear() {
    stop()
    releaseCapture()
    fingers.clear()
    if (plant) delete plant.dataset.panning
    pan = pair = press = null
  }
  // A pinch can start over a lamp and end over a branch. Use the same
  // gesture and suppress the compatibility click on either surface.
  for (const surface of [
    view,
    snow,
    game.querySelector('.gramophone'),
    game.querySelector('.clearing-open'),
    game.querySelector('.figure-field'),
  ].filter(Boolean)) {
    surface.addEventListener('wheel', wheel, { ...listen, passive: false })
    surface.addEventListener('pointerdown', down, listen)
    surface.addEventListener('click', suppress, listen)
  }
  window.addEventListener('pointermove', move, listen)
  // The compositor may delay aligned pointermove until after a long layout.
  // Read contact coordinates early. Projection is still once per frame.
  if (!selected && view.dataset.view === 'world' && 'onpointerrawupdate' in window) {
    window.addEventListener(
      'pointerrawupdate',
      (e) => {
        // A pending axis choice must use the same coalesced samples
        // as the target's pointermove handler.
        if (e.pointerType === 'touch' && ((pan && !pan.allowPan) || pair)) move(e)
      },
      { ...listen, passive: true },
    )
  }
  window.addEventListener('pointerup', up, listen)
  window.addEventListener('pointercancel', up, listen)
  window.addEventListener('blur', clear, { signal: events.signal })
  document.addEventListener('visibilitychange', clear, listen)
  function suppress(e) {
    if (!consumed || !e.detail) return
    e.preventDefault()
    e.stopPropagation()
  }
  return {
    keys,
    overview,
    autoPan(event, dt, elapsed) {
      const camera = read()
      if (!camera.detail || pair || consumed || !fingers.has(event.pointerId) || blocked()) return null
      const frame = viewport()
      const { clientX, clientY } = event
      // Test pressure before asking the browser for a hit target. A drag
      // inside the frame with no possible motion needs no layout read.
      let next = edgePan(camera, frame, event, dt, elapsed)
      if (
        !next &&
        clientX >= frame.left &&
        clientX <= frame.right &&
        clientY >= frame.top &&
        clientY <= frame.bottom
      )
        return null
      const under = document.elementFromPoint(clientX, clientY)
      if (!under) return null
      // An empty strip between the last visible branch and the edge of
      // the screen can be wide on phones. Buttons still stop the camera.
      if (under === snow || under === game) {
        const pointer = {
          clientX: Math.max(frame.left, Math.min(frame.right, clientX)),
          clientY: Math.max(frame.top, Math.min(frame.bottom, clientY)),
        }
        next = edgePan(camera, frame, pointer, dt, elapsed)
      } else if (!view.contains(under)) return null
      if (!next) return null
      // The drop test below reads the plant's new rectangle in this same
      // frame, including a final pointerup with no intervening move.
      flushSync(() => draw(next))
      return next
    },
    claim(e, allowPan) {
      if (allowPan && pan?.start.pointerId === e.pointerId) {
        pan.allowPan = allowPan
        return
      }
      if (press?.start.pointerId === e.pointerId) press = null
      if (pan?.start.pointerId === e.pointerId) pan = null
    },
    dispose() {
      events.abort()
      clear()
      clearTimeout(idle)
      delete view.dataset.camera
    },
  }
}
