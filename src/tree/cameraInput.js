import { flushSync } from 'react-dom'
import { edgePan } from './edgePan.js'
import { motionAllowed } from '../motion.js'
import { projection, reframe, wheelScale } from './cameraMath.js'

const centre = { x: 0.5, y: 0.5 }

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

export function cameraInput(view, selected, read, commit) {
  const events = new AbortController()
  const listen = { capture: true, signal: events.signal }
  const fingers = new Map()
  const plant = view.querySelector('.plant')
  const horn = view.parentElement?.querySelector('.gramophone')
  const lanterns = view.parentElement?.querySelector('.clearing-open')
  let pan, pair, consumed, frame, idle, goal, focus
  const blocked = () => view.closest('[inert],[data-modal]') || document.hidden

  function stop() {
    cancelAnimationFrame(frame)
    goal = null
  }
  function draw(next) {
    // CSS transitions would keep the hit targets chasing the gesture.
    if (!('camera' in view.dataset)) view.dataset.camera = ''
    clearTimeout(idle)
    idle = setTimeout(() => delete view.dataset.camera, 160)
    commit(next)
  }
  function zoom(scale, anchor) {
    const current = read()
    const size = reframe(current, (goal ?? current.size) * scale, anchor).size
    focus = anchor
    if (goal != null) {
      goal = size
      return
    }
    if (size === current.size) return
    if (!motionAllowed()) return draw(reframe(current, size, anchor))
    goal = size
    let previous = performance.now()
    function step(time) {
      if (blocked()) return stop()
      const camera = read()
      goal = Math.max(goal, camera.fit)
      const progress = 1 - Math.exp(-Math.max(1, time - previous) / 48)
      previous = time
      const next = camera.size + (goal - camera.size) * progress
      const done = Math.abs(next - goal) < 0.001
      draw(reframe(camera, done ? goal : next, focus))
      if (done) goal = null
      else frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
  }
  function wheel(e) {
    const scale = wheelScale(e)
    if (scale === 1 || e.defaultPrevented || fingers.size || blocked()) return
    const box = view.getBoundingClientRect()
    if (!box.width || !box.height) return
    e.preventDefault()
    zoom(scale, point(e, box))
  }

  function overview() {
    stop()
    const camera = read()
    draw(projection(camera.ratio, camera.height, null, camera.editing))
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
        ? point(
            { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 },
            view.getBoundingClientRect(),
          )
        : centre
      zoom(e.key === '-' ? 1 / 1.35 : 1.35, anchor)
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
      pan = !selected && read().detail && !horn?.contains(e.target) ? { start: e, camera: read() } : null
    } else if (!fingers.size || e.pointerType !== 'touch') return
    fingers.set(e.pointerId, e)
    if (fingers.size < 2) return
    pan = null
    consumed = true
    if (plant) plant.dataset.panning = ''
    if (fingers.size === 2) pair = pinch(fingers.values(), view.getBoundingClientRect())
    e.preventDefault()
    e.stopPropagation()
  }
  function move(e) {
    if (!fingers.has(e.pointerId)) return
    if (blocked() || (e.pointerType === 'mouse' && !(e.buttons & 1))) return clear()
    fingers.set(e.pointerId, e)
    if (!pair && !pan && !consumed) return
    const box = view.getBoundingClientRect()
    if (!box.width || !box.height) return clear()
    if (pair) {
      if (fingers.size === 2) {
        const next = pinch(fingers.values(), box)
        const camera = read()
        draw(reframe(camera, (camera.size * next.distance) / pair.distance, pair, next))
        pair = next
      }
    } else if (pan) {
      const { start, camera } = pan
      if (!consumed) {
        if (Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) < 8) return
        consumed = true
        if (plant) plant.dataset.panning = ''
        try {
          view.setPointerCapture(e.pointerId)
        } catch {
          // A queued move may arrive after the browser dropped capture.
          return clear()
        }
      }
      draw(reframe(camera, camera.size, point(start, box), point(e, box)))
    }
    if (consumed) {
      e.preventDefault()
      e.stopPropagation()
    }
  }
  function up(e) {
    if (!fingers.delete(e.pointerId)) return
    if (consumed) e.preventDefault()
    if (!fingers.size && plant) delete plant.dataset.panning
    pan = null
    pair = null
  }
  function clear() {
    stop()
    fingers.clear()
    if (plant) delete plant.dataset.panning
    pan = pair = null
  }
  // A pinch can start over a lamp and end over a branch. Use the same
  // gesture and suppress the compatibility click on either surface.
  for (const surface of [view, horn, lanterns].filter(Boolean)) {
    surface.addEventListener('wheel', wheel, { ...listen, passive: false })
    surface.addEventListener('pointerdown', down, listen)
    surface.addEventListener('click', suppress, listen)
  }
  window.addEventListener('pointermove', move, listen)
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
      if (!read().detail || pair || consumed || !fingers.has(event.pointerId) || blocked()) return null
      const frame = view.getBoundingClientRect()
      const under = document.elementFromPoint(event.clientX, event.clientY)
      if (!under || (!view.contains(under) && under !== view.parentElement)) return null
      // An empty strip between the last visible branch and the edge of
      // the screen can be wide on phones. Buttons still stop the camera.
      const pointer =
        under === view.parentElement
          ? {
              clientX: Math.max(frame.left, Math.min(frame.right, event.clientX)),
              clientY: Math.max(frame.top, Math.min(frame.bottom, event.clientY)),
            }
          : event
      const next = edgePan(read(), frame, pointer, dt, elapsed)
      if (!next) return null
      // The drop test below reads the plant's new rectangle in this same
      // frame, including a final pointerup with no intervening move.
      flushSync(() => draw(next))
      return next
    },
    claim(e) {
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
