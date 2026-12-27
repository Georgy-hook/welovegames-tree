import React, { useLayoutEffect, useRef } from 'react'
import { requestFigure } from './figureSnapshots.js'
import './figure-angle.css'

export default function FigureAngle({ id, angle, color }) {
  const canvas = useRef(null)
  // At zero the baked image already shows the intended angle. Simply
  // dragging a figurine shouldn't fetch the whole collection.
  const manual = Number.isFinite(angle) && angle > 0 && angle < 360
  useLayoutEffect(() => {
    if (!manual) return
    const node = canvas.current
    const fallback = () => delete node.dataset.figureAngle
    node.addEventListener('contextlost', fallback)
    return () => node.removeEventListener('contextlost', fallback)
  }, [manual, id, color])
  useLayoutEffect(() => {
    if (manual) return requestFigure(canvas.current, id, angle, color)
  }, [manual, id, angle, color])
  return manual ? (
    <canvas
      key={color ?? id}
      ref={canvas}
      className="figure-angle"
      data-gnome-color={color}
      aria-hidden="true"
    />
  ) : null
}
