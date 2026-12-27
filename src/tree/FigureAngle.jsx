import React, { useLayoutEffect, useRef } from 'react'
import { requestFigure } from './figureSnapshots.js'
import './figure-angle.css'

export default function FigureAngle({ id, angle }) {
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
  }, [manual, id])
  useLayoutEffect(() => {
    if (manual) return requestFigure(canvas.current, id, angle)
  }, [manual, id, angle])
  return manual ? <canvas key={id} ref={canvas} className="figure-angle" aria-hidden="true" /> : null
}
