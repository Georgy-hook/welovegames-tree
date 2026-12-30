import { useLayoutEffect, useRef, useState } from 'react'
import { createFigureTurn, wrapAngle } from './figureTurn.js'
import { turnFigure, endFigureTurn } from './figureSnapshots.js'
import { resolveDrag } from './figureSeats.js'

const hold = 330
const swipe = 7
const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
const unit = (value) => Math.min(1, Math.max(0, value))

// Keep the grab offset in saved map units even if the lens changes in flight.
export function figurePoint(event, area, { x = 0, y = 0, scale = 1 } = {}) {
  return {
    x: (event.clientX - area.left - x) / (area.width * scale),
    y: (event.clientY - area.top - y) / (area.height * scale),
  }
}

// resolveDrag can snap to a free patch on the far side of the tree or a
// neighbour. Only leave a groove if the base could actually slide there.
export function figureSlide(from, to, obstacles) {
  const dx = to.x - from.x
  const dy = to.y - from.y
  if (!dx && !dy) return false
  return !obstacles.some((other) => {
    if (other.id === to.id) return false
    const half = other.width / 2
    const x = other.x - from.x
    const y = other.y - from.y
    if ((!dx && Math.abs(x) >= half) || (!dy && (y < 0 || y > other.height))) return false
    // Intersect the interval inside the obstacle on each moving axis.
    const a = dx ? (x - half) / dx : 0
    const b = dx ? (x + half) / dx : 1
    const c = dy ? (y - other.height) / dy : 0
    const d = dy ? y / dy : 1
    return Math.max(0, Math.min(a, b), Math.min(c, d)) < Math.min(1, Math.max(a, b), Math.max(c, d))
  })
}

// Touch browsers can deliver detail=1 on both taps, or a compatibility
// click after a drag. Admit one click per short, completed pointer sequence.
export function figureTaps() {
  let released, previous
  function clear() {
    released = previous = null
  }
  return {
    clear,
    release(id, down, up) {
      if (
        up.timeStamp - down.timeStamp >= hold ||
        Math.hypot(up.clientX - down.clientX, up.clientY - down.clientY) >= swipe
      )
        return clear()
      released = { id, type: down.pointerType, time: up.timeStamp }
    },
    click(id, detail) {
      if (!detail) {
        clear()
        return 'inspect'
      }
      if (released?.id !== id) return
      const current = released
      released = null
      if (previous?.id === id && previous.type === current.type && current.time - previous.time <= 400) {
        clear()
        return 'inspect'
      }
      previous = current
      return 'knock'
    },
  }
}

// Lock the intent on the first deliberate move. Holding still must never
// turn a horizontal spin into a relocation halfway across the snow.
export function figureIntent(down, event, editable) {
  function intent(point) {
    const x = Math.abs(point.clientX - down.clientX)
    const y = Math.abs(point.clientY - down.clientY)
    if (Math.hypot(x, y) < swipe) return
    if (x >= y) return 'turn'
    return editable && point.timeStamp - down.timeStamp >= hold ? 'move' : 'pan'
  }
  for (const point of event.getCoalescedEvents?.() ?? []) {
    const first = intent(point)
    if (first) return first
  }
  return intent(event)
}

export function useFigureInput(host, tools, frame, props) {
  const latest = useRef(props)
  const controls = useRef(null)
  const [editor, render] = useState(null)
  const { enabled, visiting, scope, selection } = props
  useLayoutEffect(() => {
    latest.current = props
    controls.current?.sync()
  })
  useLayoutEffect(() => {
    if (!selection) return
    const node = host.current
    const game = node.parentElement
    const taps = figureTaps()
    const events = new AbortController()
    const listen = { capture: true, signal: events.signal }
    let id, pointer, timer, draft, requested, key, spinning, pointerDraft
    let moved = false,
      busy = false
    // Pending turns on my tree, private views everywhere else. A second
    // gesture can start while the first acknowledgement is still in flight.
    let views = {}
    const turn = createFigureTurn({
      draw(angle) {
        turnFigure(spinning, angle)
      },
      finish: finishTurn,
      immediate: true,
    })
    function paint() {
      render(
        id || Object.keys(views).length
          ? {
              id,
              views,
              draft,
              moved,
              busy,
              dragging: !!pointer?.held,
              turning: !!spinning,
              // React may batch the final move with pointerup. Retain its origin
              // on that draft only, never on a key press, reset or rollback.
              dragged: moved && draft === pointerDraft,
            }
          : null,
      )
    }
    function button() {
      return node.querySelector('[data-figure="' + id + '"]')
    }
    function angleOf(next) {
      return views[next]?.angle ?? latest.current.poses?.[next]?.angle
    }
    function sync() {
      if (!visiting) return
      for (const [next, view] of Object.entries(views)) {
        if (view.base !== latest.current.poses?.[next]?.angle) forget(next, view)
      }
    }
    function forget(next, view) {
      if (events.signal.aborted || views[next] !== view) return
      views = { ...views }
      delete views[next]
      paint()
    }
    function resetAngle() {
      if (!spinning) return
      turn.cancel()
      endFigureTurn(spinning)
      const angle = angleOf(id)
      if (angle == null) delete spinning.dataset.angle
      else spinning.dataset.angle = String(angle)
      spinning = null
    }
    function close(focus = false) {
      clearTimeout(timer)
      resetAngle()
      taps.clear()
      if (focus && id) button()?.focus({ preventScroll: true })
      const held = pointer
      pointer = key = id = draft = requested = null
      if (held?.target.hasPointerCapture(held.down.pointerId))
        held.target.releasePointerCapture(held.down.pointerId)
      moved = false
      paint()
    }
    function select(next) {
      if (next !== id) {
        draft = requested = null
        moved = false
        id = next
      }
      paint()
    }
    function current() {
      const area = frame.current?.area
      const seat = node.figureSeats?.find((seat) => seat.id === id)
      if (!area || !seat) return
      return (
        draft || {
          x: seat.x / area.width,
          y: seat.y / area.height,
          angle: angleOf(id) ?? 0,
        }
      )
    }
    function position(x, y) {
      const { viewport, area, rail } = frame.current
      const { ids, scale, poses } = latest.current
      const seat = resolveDrag(
        viewport,
        area,
        rail,
        ids,
        scale,
        poses,
        id,
        { x: unit(x), y: unit(y) },
        { outerGifts: latest.current.outerGifts, seats: frame.current.base },
      )
      if (!seat) return
      moved = true
      draft = { x: unit(seat.x / area.width), y: unit(seat.y / area.height), angle: current().angle }
      if (pointer?.intent === 'move') pointerDraft = draft
      paint()
    }
    function rotate(angle) {
      const pose = current()
      if (!pose || busy) return
      draft = { ...pose, angle: wrapAngle(angle) }
      paint()
    }
    function commitTurn(next, degrees) {
      // Only quantise the settled value. A complete revolution is a no-op.
      const angle = (Math.round(wrapAngle(degrees) * 10) % 3600) / 10
      if (angle === (angleOf(next) ?? 0)) return
      const view = { angle, base: latest.current.poses?.[next]?.angle }
      views = { ...views, [next]: view }
      if (!enabled) return
      latest.current
        .act({ type: 'figurePose', id: next, angle })
        .catch(() => {}) // The session reports failures and restores the server pose.
        .finally(() => forget(next, view))
    }
    function finishTurn(degrees) {
      if (!spinning) return
      commitTurn(id, degrees)
      close()
    }
    async function save(reset = false) {
      requested = key = null
      if (busy || !id || (!reset && !draft)) return
      if (!reset && !moved) {
        commitTurn(id, draft.angle)
        draft = null
        paint()
        return
      }
      busy = true
      paint()
      try {
        await latest.current.act({ type: 'figurePose', id, ...(reset ? { reset: true } : draft) })
      } catch {
        // useSession has already shown the localized failure.
      } finally {
        if (!events.signal.aborted) {
          busy = moved = false
          draft = null
          paint()
        }
      }
    }

    function start(event, next) {
      if (
        !event.isPrimary ||
        event.button !== 0 ||
        busy ||
        pointer ||
        node.closest('[inert],[data-modal]')
      )
        return
      const down = event.nativeEvent
      const target = event.currentTarget
      pointer = { down, target, next }
      // Reserve only this finger. The camera still measures both fingers
      // when a second touch interrupts a turn to start a pinch.
      if (enabled || visiting)
        latest.current.claim(down, (point) => {
          const intent = figureIntent(down, point, enabled)
          return intent && intent === 'pan'
        })
      if (enabled) timer = setTimeout(() => lift(false), hold)
    }
    function grab(released) {
      if (!frame.current || node.closest('[inert],[data-modal]')) return false
      const { target, down, next } = pointer
      if (!released && !target.hasPointerCapture(down.pointerId)) {
        try {
          target.setPointerCapture(down.pointerId)
        } catch {
          return false
        }
      }
      taps.clear()
      select(next)
      // A touch focus can trigger keyboard-only reveal and reset a zoom.
      if (down.pointerType === 'mouse') target.focus({ preventScroll: true })
      return true
    }
    function lift(released) {
      if (!pointer || !grab(released)) return close()
      latest.current.claim(pointer.down)
      const origin = current()
      if (!origin) return close()
      const grabPoint = figurePoint(pointer.down, frame.current.area, game.fieldCamera)
      Object.assign(pointer, {
        offsetX: origin.x - grabPoint.x,
        offsetY: origin.y - grabPoint.y,
        held: true,
      })
      paint()
    }
    function move(event, released = false) {
      if (!pointer || pointer.down.pointerId !== event.pointerId) return
      if (!released && event.pointerType === 'mouse' && !(event.buttons & 1)) return close()
      const { down } = pointer
      if (!pointer.intent) {
        pointer.intent = figureIntent(down, event, enabled)
        if (!pointer.intent) return
        clearTimeout(timer)
        if (pointer.intent === 'pan' || !(enabled || visiting)) return close()
        if (pointer.intent === 'turn') {
          if (!grab(released)) return close()
          spinning = pointer.target
          pointer.held = false
          const width = spinning.getBoundingClientRect().width
          turn.start(angleOf(id) ?? 0, down, Math.min(380, Math.max(212, width * 3)))
          paint()
        } else if (!pointer.held) lift(released)
      }
      if (!pointer || !frame.current) return close()
      if (spinning) {
        if (!released) turn.move(event)
        return
      }
      const point = figurePoint(event, frame.current.area, game.fieldCamera)
      position(point.x + pointer.offsetX, point.y + pointer.offsetY)
    }
    function up(event) {
      if (!pointer || event.pointerId !== pointer.down.pointerId) return
      clearTimeout(timer)
      move(event, true)
      if (!pointer) return
      const ended = pointer
      pointer = null
      if (spinning) return turn.end(event)
      if (!ended.held) {
        taps.release(ended.next, ended.down, event)
        // Chromium can suppress the first compatibility click after a
        // pinch. Consume this tap here; any later click has no release left.
        if (event.pointerType === 'touch') {
          activate({ detail: 1, currentTarget: ended.target, clientX: event.clientX }, ended.next)
        }
        return
      }
      paint()
      save()
    }
    function down(event) {
      if (pointer) return close()
      // Catch a coasting model at the precise angle on screen.
      if (spinning) finishTurn(turn.angle)
      const primary = event.isPrimary && event.button === 0
      if (!node.contains(event.target) || !primary) taps.clear()
      if (tools.current?.contains(event.target)) return
      if (id && !button()?.contains(event.target)) close()
    }
    function onKey(event, next) {
      taps.clear()
      if (
        !(enabled || visiting) ||
        busy ||
        pointer ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      )
        return
      if (spinning) finishTurn(turn.angle)
      if (enabled && event.key === 'Tab' && !event.shiftKey && next === id) {
        event.preventDefault()
        tools.current?.querySelector('button:not(:disabled)')?.focus({ preventScroll: true })
        return
      }
      if (enabled && event.key === 'F2') {
        event.preventDefault()
        select(next)
        return
      }
      const delta = arrows[event.key]
      if (!delta && event.key !== 'Home' && event.key !== 'End') return
      event.preventDefault()
      select(next)
      const pose = current()
      if (!pose) return
      key = event.key
      if (!delta) return rotate(key === 'Home' ? 0 : 359)
      const [x, y] = delta
      if (event.shiftKey || !enabled) rotate(pose.angle - (x + y) * (event.shiftKey ? 10 : 1))
      else {
        const { area } = frame.current
        const step = Math.max(5, Math.round(area.width / 120))
        // Accumulate the requested point, even when the nearest free seat
        // is stationary. Holding an arrow can then cross the gift boxes.
        requested = {
          x: unit((requested ?? pose).x + (x * step) / area.width),
          y: unit((requested ?? pose).y + (y * step) / area.height),
        }
        position(requested.x, requested.y)
      }
    }
    function activate(event, next) {
      if (busy || pointer || node.closest('[inert],[data-modal]')) return
      const action = taps.click(next, event.detail)
      if (!action) return
      if (action === 'knock') {
        if (id) return close()
        return latest.current.knock(next, event.currentTarget, event.clientX)
      }
      close()
      latest.current.inspect(next)
    }
    controls.current = {
      start,
      sync,
      onKey,
      click: activate,
      reset: () => save(true),
      done() {
        if (draft && !pointer) save()
        close(true)
      },
    }
    // Own the touch from the start. Cancelling only touchend lets Chromium
    // treat a fast drag as a fling and swallow the next tap on the HUD.
    // Pointer events still drive taps, spins and a second finger's pinch.
    node.addEventListener(
      'touchstart',
      (event) => {
        if (event.cancelable) event.preventDefault()
      },
      { ...listen, passive: false },
    )
    window.addEventListener('pointerdown', down, listen)
    window.addEventListener('pointermove', (e) => move(e), listen)
    window.addEventListener('pointerup', up, listen)
    for (const type of ['pointercancel', 'lostpointercapture']) {
      window.addEventListener(
        type,
        (e) => {
          if (pointer?.down.pointerId === e.pointerId) close()
        },
        listen,
      )
    }
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape' || event.isComposing || !(id || pointer)) return
        event.preventDefault()
        close(true)
      },
      listen,
    )
    window.addEventListener(
      'keyup',
      (event) => {
        if (key === event.key) {
          save()
          if (!enabled) close()
        }
      },
      listen,
    )
    window.addEventListener('blur', () => close(), { signal: events.signal })
    window.addEventListener('resize', () => close(), listen)
    document.addEventListener('visibilitychange', () => close(), listen)
    return () => {
      events.abort()
      controls.current = null
      views = {}
      close()
    }
  }, [enabled, visiting, scope, selection, frame, host, tools])
  return { editor, controls }
}
