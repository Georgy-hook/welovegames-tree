import React, { useRef } from 'react'

// Chromium sometimes drops the synthetic click immediately after a flick.
// Finish a short touch on pointer-up, and consume only its matching click.
// Keyboard, assistive tech, pen and mouse still use ordinary button activation.
export default function TapButton({ onClick, ...props }) {
  const tap = useRef(null)
  return (
    <button
      type="button"
      {...props}
      onPointerDown={(e) => {
        if (e.isPrimary && e.pointerType === 'touch') e.preventDefault()
        tap.current =
          e.isPrimary && e.pointerType === 'touch'
            ? { id: e.pointerId, x: e.clientX, y: e.clientY }
            : null
      }}
      onPointerCancel={() => {
        tap.current = null
      }}
      onPointerUp={(e) => {
        const start = tap.current
        if (start?.id !== e.pointerId || props.disabled) return
        start.done = true
        const rect = e.currentTarget.getBoundingClientRect()
        if (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        )
          return
        if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 12) onClick()
      }}
      onClick={(e) => {
        if (tap.current?.done && e.detail > 0) {
          tap.current = null
          return
        }
        onClick()
      }}
    />
  )
}
