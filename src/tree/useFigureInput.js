import { useLayoutEffect, useRef, useState } from 'react'
import { resolveDrag } from './figureSeats.js'
import { exposedFigure } from './figureHit.js'

const hold = 330
const swipe = 7
const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
const unit = (value) => Math.min(1, Math.max(0, value))
const wrap = (angle) => ((angle % 360) + 360) % 360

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

// Only previews are local. Acknowledgements follow the session snapshot, so
// dropping the draft restores the authoritative pose on success or failure.
export function useFigureInput(host, tools, frame, props) {
  const latest = useRef(props)
  const controls = useRef(null)
  const [editor, render] = useState(null)
  const { enabled, selection } = props
  useLayoutEffect(() => {
    latest.current = props
  })
  useLayoutEffect(() => {
    if (!selection) return
    const node = host.current
    const view = node.parentElement.querySelector(':scope > .view')
    let indirect
    const taps = figureTaps()
    const events = new AbortController()
    const listen = { capture: true, signal: events.signal }
    let id,
      pointer,
      timer,
      wheelTimer,
      draft,
      requested,
      moved = false,
      busy = false,
      key
    function paint() {
      render(id ? { id, draft, moved, busy, dragging: !!pointer?.held } : null)
    }
    function button() {
      return node.querySelector('[data-figure="' + id + '"]')
    }
    function close(focus = false) {
      clearTimeout(timer)
      clearTimeout(wheelTimer)
      wheelTimer = null
      taps.clear()
      indirect = undefined
      if (focus && id) button()?.focus({ preventScroll: true })
      pointer = key = id = draft = requested = null
      moved = false
      paint()
    }
    function select(next) {
      if (next !== id) {
        draft = requested = null
        moved = false
        id = next
        paint()
      }
    }
    function current() {
      const area = frame.current?.area
      const seat = node.figureSeats?.find((seat) => seat.id === id)
      if (!area || !seat) return
      return (
        draft || {
          x: seat.x / area.width,
          y: seat.y / area.height,
          angle: latest.current.poses?.[id]?.angle ?? 0,
        }
      )
    }
    function position(x, y) {
      const { viewport, area, rail, field } = frame.current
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
        { ...field, reserve: latest.current.reserve, seats: frame.current.projected },
      )
      if (!seat) return
      moved = true
      draft = { x: unit(seat.x / area.width), y: unit(seat.y / area.height), angle: current().angle }
      paint()
    }
    function rotate(angle) {
      const pose = current()
      if (!pose || busy) return
      draft = { ...pose, angle: wrap(Math.round(angle)) }
      paint()
    }
    async function save(reset = false) {
      clearTimeout(wheelTimer)
      wheelTimer = null
      requested = key = null
      if (busy || !id || (!reset && !draft)) return
      busy = true
      paint()
      try {
        // A narrower screen may temporarily clamp a saved position. A turn
        // alone must preserve its original coordinates on other devices.
        const saved = latest.current.poses?.[id]
        const base = frame.current?.base?.find((seat) => seat.id === id)
        const origin =
          saved ??
          (base && { x: base.x / frame.current.area.width, y: base.y / frame.current.area.height })
        const pose = !moved && origin ? { ...origin, angle: draft?.angle } : draft
        await latest.current.act({ type: 'figurePose', id, ...(reset ? { reset: true } : pose) })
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
      if (!event.isPrimary || event.button !== 0 || busy || pointer) return
      const down = event.nativeEvent
      const target = event.currentTarget
      pointer = { down, target, next }
      if (enabled) timer = setTimeout(() => lift(false), hold)
    }
    function lift(released) {
      if (!pointer || !frame.current || node.closest('[inert],[data-modal]')) return close()
      const { target, down, next } = pointer
      if (!released) {
        try {
          target.setPointerCapture(down.pointerId)
        } catch {
          return close()
        }
      }
      latest.current.claim(down)
      taps.clear()
      select(next)
      const origin = current()
      if (!origin) return close()
      target.focus({ preventScroll: true })
      Object.assign(pointer, { origin, held: true })
      paint()
    }
    function move(event, released = false) {
      if (!pointer || pointer.down.pointerId !== event.pointerId || pointer.range) return
      if (!released && event.pointerType === 'mouse' && !(event.buttons & 1)) return close()
      const { down } = pointer
      const dx = event.clientX - down.clientX
      const dy = event.clientY - down.clientY
      const distance = Math.hypot(dx, dy)
      // Let the camera own a swipe even on a slow frame with just a final up.
      if (!pointer.held && distance >= swipe) {
        if (!enabled || event.timeStamp - down.timeStamp < hold) return close()
        clearTimeout(timer)
        lift(released)
      }
      if (!pointer?.held || (!draft && distance < 3)) return
      if (!frame.current) return close()
      const { area, field } = frame.current
      const zoom = field?.scale ?? 1
      position(pointer.origin.x + dx / (area.width * zoom), pointer.origin.y + dy / (area.height * zoom))
    }
    function up(event) {
      if (!pointer || event.pointerId !== pointer.down.pointerId) return
      clearTimeout(timer)
      move(event, true)
      if (!pointer) return
      const commit = pointer.held || pointer.range
      if (!commit) {
        taps.release(pointer.next, pointer.down, event)
        if (pointer.through) indirect = pointer.target
      }
      pointer = null
      if (commit) {
        paint()
        save()
      }
    }
    function down(event) {
      if (pointer) return close()
      indirect = undefined
      const primary = event.isPrimary && event.button === 0
      if (!enabled && primary && !node.closest('[data-modal],[inert]')) {
        const target = exposedFigure(view, event)
        if (target) {
          pointer = { down: event, target, next: target.dataset.figure, through: true }
          return
        }
      }
      if (!node.contains(event.target) || !primary) taps.clear()
      if (wheelTimer && draft) save()
      if (tools.current?.contains(event.target)) {
        if (!busy && event.target.matches('input[type=range]')) {
          pointer = { range: true, down: event }
        }
        return
      }
      if (id && !button()?.contains(event.target)) close()
    }
    function onKey(event, next) {
      taps.clear()
      if (!enabled) return
      if (busy || pointer || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
      if (event.key === 'Tab' && !event.shiftKey && next && next === id) {
        event.preventDefault()
        tools.current?.querySelector('input')?.focus({ preventScroll: true })
        return
      }
      if (next && event.key === 'F2') {
        event.preventDefault()
        select(next)
        return
      }
      const delta = arrows[event.key]
      if (!delta) {
        if (!next && ['Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) {
          event.preventDefault()
          key = event.key
          const turns = {
            Home: 0,
            End: 359,
            PageUp: current().angle + 15,
            PageDown: current().angle - 15,
          }
          rotate(turns[key])
        }
        return
      }
      event.preventDefault()
      if (next) select(next)
      const pose = current()
      if (!pose) return
      key = event.key
      const [x, y] = delta
      if (!next || event.shiftKey) rotate(pose.angle + (x - y) * (event.shiftKey ? 10 : 1))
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
    function wheel(event) {
      if (event.ctrlKey || !event.deltaY || !id || pointer) return
      if (
        !tools.current?.contains(event.target) &&
        !(button() === document.activeElement && button()?.contains(event.target))
      )
        return
      event.preventDefault()
      event.stopPropagation()
      if (busy || !current()) return
      rotate(current().angle - Math.sign(event.deltaY) * (event.shiftKey ? 1 : 5))
      clearTimeout(wheelTimer)
      wheelTimer = setTimeout(() => save(), 180)
    }
    function activate(event, next, target = event.currentTarget) {
      if (busy || pointer || node.closest('[inert],[data-modal]')) return
      const action = taps.click(next, event.detail)
      if (!action) return
      if (action === 'knock') {
        if (id) return close()
        return latest.current.knock(next, target, event.clientX)
      }
      close()
      latest.current.inspect(next)
    }
    function throughCamera(event) {
      if (!indirect || !event.detail || event.defaultPrevented) return
      const target = indirect
      indirect = undefined
      if (target !== exposedFigure(view, event)) return taps.clear()
      event.preventDefault()
      event.stopPropagation()
      activate(event, target.dataset.figure, target)
    }
    controls.current = {
      start,
      onKey,
      click: activate,
      reset: () => save(true),
      done() {
        if (draft && !pointer) save()
        close(true)
      },
      range(value) {
        if (busy) return
        rotate(value)
        if (!pointer && !key) save()
      },
    }
    if (!enabled) view.addEventListener('click', throughCamera, listen)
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
        if (key === event.key) save()
      },
      listen,
    )
    window.addEventListener('blur', () => close(), { signal: events.signal })
    window.addEventListener('resize', () => close(), listen)
    document.addEventListener('visibilitychange', () => close(), listen)
    if (enabled) node.parentElement.addEventListener('wheel', wheel, { ...listen, passive: false })
    return () => {
      events.abort()
      controls.current = null
      close()
    }
  }, [enabled, selection, frame, host, tools])
  return { editor, controls }
}
