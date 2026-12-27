import { useLayoutEffect, useRef } from 'react'
import { createFigureTurn } from './figureTurn.js'

// Local inspection only. The cabinet never writes a pose back to the tree.
export function useCabinetTurn(canvas, ready, angle, draw) {
  const keyboard = useRef(null)
  useLayoutEffect(() => {
    if (!ready) return
    const stage = canvas.current.parentElement
    // The accessible slider follows the hand. Three's camera orbits the
    // sculpture in the opposite direction. Keep the readout out of the art.
    function announce(degrees) {
      stage.setAttribute('aria-valuenow', String(Math.round(360 - degrees) % 360))
    }
    announce(angle.current)
    const turn = createFigureTurn({ draw, finish: announce })
    const events = new AbortController()
    const listen = { signal: events.signal }
    let down, dragging

    function stop() {
      turn.cancel()
      announce(angle.current)
      const id = down?.pointerId
      down = null
      delete stage.dataset.turning
      if (id !== undefined && stage.hasPointerCapture(id)) stage.releasePointerCapture(id)
    }

    function start(event) {
      // A second finger can land outside the preview. Stop the first gesture
      // without claiming the second, keeping native scrolling and pinch zoom.
      stop()
      if (!stage.contains(event.target) || !event.isPrimary || event.button !== 0) return
      try {
        stage.setPointerCapture(event.pointerId)
      } catch {
        return
      }
      down = event
      dragging = false
      // Leave both edges reachable: one deliberate swipe can make a full
      // revolution even with inertia disabled on a small touch screen.
      turn.start(angle.current, event, Math.max(180, stage.clientWidth * 0.82))
    }

    function change(event) {
      if (down?.pointerId !== event.pointerId) return
      const up = event.type === 'pointerup'
      if (!dragging) {
        const x = Math.abs(event.clientX - down.clientX)
        const y = Math.abs(event.clientY - down.clientY)
        if (event.pointerType === 'touch' && y > x && y >= 5) return stop()
        if (x < (event.pointerType === 'touch' ? 5 : 2)) {
          if (up) stop()
          return
        }
        dragging = true
        stage.dataset.turning = ''
        if (event.pointerType === 'mouse') stage.focus({ preventScroll: true })
      }
      if (up) {
        // The implicit lostpointercapture after a normal release must leave
        // the throw running. An unexpected loss mid-drag cancels it instead.
        down = null
        delete stage.dataset.turning
        turn.end(event)
      } else turn.move(event)
    }

    function cancel(event) {
      if (down?.pointerId === event.pointerId) stop()
    }

    keyboard.current = (event) => {
      const step = event.shiftKey ? 1 : 15
      let next
      if (event.key === 'ArrowRight') next = angle.current - step
      else if (event.key === 'ArrowLeft') next = angle.current + step
      else if (event.target === stage && event.key === 'ArrowUp') next = angle.current - step
      else if (event.target === stage && event.key === 'ArrowDown') next = angle.current + step
      else if (event.target === stage && event.key === 'Home') next = 0
      else if (event.target === stage && event.key === 'End') next = 1
      else return false
      stop()
      draw((next + 360) % 360)
      announce(angle.current)
      return true
    }
    window.addEventListener('pointerdown', start, { ...listen, capture: true })
    stage.addEventListener('pointermove', change, listen)
    stage.addEventListener('pointerup', change, listen)
    stage.addEventListener('pointercancel', cancel, listen)
    stage.addEventListener('lostpointercapture', cancel, listen)
    window.addEventListener('blur', stop, listen)
    document.addEventListener('visibilitychange', stop, listen)
    return () => {
      events.abort()
      keyboard.current = null
      stop()
      stage.removeAttribute('aria-valuenow')
    }
  }, [canvas, ready, angle, draw])
  return keyboard
}
