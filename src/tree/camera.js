import { useLayoutEffect, useRef, useState } from 'react'

export const limit = (v, min, max) => Math.max(min, Math.min(max, v))

// Match the orthographic view of EZ Tree (80 x 100) in portrait and landscape.
// Use the actual play area. A pinned chat or keyboard can change it without a resize.
export function useCamera(view, height, key, screening) {
  const [ratio, update] = useState(1)
  // A requested winter scene needs the full tree on its very first frame.
  // Scope zoom to that view so the director never sees a stale detail flag.
  const [zoomView, zoom] = useState(null)
  const zoomed = zoomView?.key === key && zoomView?.screening === screening
  const [page, move] = useState(0)
  const [shift, pan] = useState(0)
  useLayoutEffect(() => {
    const el = view.current
    const sync = () => {
      if (el.clientHeight && el.clientWidth) update(el.clientWidth / el.clientHeight)
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    zoom(null)
    move(0)
    pan(0)
  }, [key, screening])
  const natural = 0.855 + 0.115 * Math.log2(Math.max(110, height) / 110)
  const fit = Math.min(0.965, natural, (ratio * 0.99) / 0.8)
  const size = zoomed ? Math.min(1.68, Math.max(1.18, fit * 1.68)) : fit
  const travel = Math.max(0, 0.5 - ratio / (1.6 * size))
  const offset = limit(shift, -travel, travel)
  const side = zoomed ? offset : 0
  const edge = 0.965 / size - 0.06
  const panTo = (x) => pan(limit(x - 0.5, -travel, travel))
  function reveal(y, x = 0.5) {
    if (!zoomed) return
    if (y < 1 - edge) move(1)
    else if (y > edge) move(0)
    if (Math.abs(x - 0.5 - side) > 0.43 - travel) panTo(x)
  }
  function toggle(spot) {
    move(zoomed ? 0 : Number(!!spot && spot.y < 0.5))
    pan(zoomed || !spot ? 0 : spot.x - 0.5)
    zoom(zoomed ? null : { key, screening })
  }
  const style = {
    '--size': size,
    '--page': zoomed ? page : 0,
    '--pan': -side * 100 + '%',
    '--raised': zoomed ? '1.7%' : Math.max(1.7, (1 - size) * 29) + '%',
  }
  return { page, move, detail: zoomed, size, reveal, edge, side, travel, toggle, panTo, style }
}

// Keep native taps on the ornament until a finger moves beyond tap slop.
// Capturing earlier would turn a tap on a button into a click on the plant.
export function usePanGesture(enabled, side, travel, panTo, move) {
  const grip = useRef(null)
  const blockTap = useRef(false)
  function release(e) {
    if (grip.current?.id !== e.pointerId) return
    grip.current = null
    delete e.currentTarget.dataset.panning
  }
  return {
    onPointerDown(e) {
      if (!e.isPrimary || e.button !== 0) return
      blockTap.current = false
      if (!enabled || e.pointerType === 'mouse') return
      grip.current = {
        x: e.clientX,
        y: e.clientY,
        id: e.pointerId,
        width: e.currentTarget.getBoundingClientRect().width,
        side,
      }
    },
    onPointerMove(e) {
      const start = grip.current
      if (!enabled || start?.id !== e.pointerId) return
      const x = e.clientX - start.x,
        y = e.clientY - start.y
      if (!start.axis) {
        if (Math.hypot(x, y) < 8) return
        start.axis = Math.abs(x) > Math.abs(y) ? 'x' : 'y'
        blockTap.current = true
        e.currentTarget.setPointerCapture(e.pointerId)
        e.currentTarget.dataset.panning = ''
      }
      if (travel && start.axis === 'x') panTo(0.5 + start.side - x / start.width)
    },
    onPointerUp(e) {
      const start = grip.current
      if (enabled && start?.id === e.pointerId && start.axis === 'y') {
        const dy = e.clientY - start.y
        if (Math.abs(dy) > 40) move(dy > 0 ? 1 : 0)
      }
      release(e)
    },
    onPointerCancel: release,
    onLostPointerCapture(e) {
      if (e.currentTarget === e.target) release(e)
    },
    onClickCapture(e) {
      if (!blockTap.current || !e.detail) return
      blockTap.current = false
      e.preventDefault()
      e.stopPropagation()
    },
  }
}
