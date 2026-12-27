import React, { useLayoutEffect, useRef } from 'react'
import { requestFigure } from './figureSnapshots.js'
import './figure-angle.css'

export default function FigureAngle({ id, angle, color, turning = false }) {
  const canvas = useRef(null)
  // Zero is a real frame during a turn. In a static pose the WebP already
  // has that angle, so a plain drag does not need to load the collection.
  const manual = turning || (Number.isFinite(angle) && angle > 0 && angle < 360)
  useLayoutEffect(() => {
    if (manual) return requestFigure(canvas.current, id, angle ?? 0, color, turning)
  }, [manual, id, angle, color, turning])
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
