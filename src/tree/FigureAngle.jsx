import React, { useLayoutEffect, useRef } from 'react'
import { requestFigure } from './figureSnapshots.js'
import { fieldLight } from '../fieldLight.js'
import { reflectPose } from './figureLustre.js'
import { coverPose } from './figureCover.js'
import './figure-angle.css'

// Use the very same pose for the visible ceramic and its shadow. The copy
// keeps only the source alpha. No readback or second WebGL pass is needed.
function cast(image, model, day, frost) {
  if (!image?.isConnected) return
  const source = model?.hasAttribute('data-figure-angle') ? model : image
  const width = source.naturalWidth ?? source.width
  const height = source.naturalHeight ?? source.height
  const ready = !!(width && height)
  const button = image.parentElement
  if (button.hasAttribute('data-figure-ready') !== ready)
    button.toggleAttribute('data-figure-ready', ready)
  if (!ready) return
  const mask = image.parentElement.previousElementSibling.firstElementChild
  const ctx = mask.getContext('2d')
  if (!ctx) return
  if (mask.height !== 126) mask.height = 126
  const columns = Math.round((width * 126) / height)
  if (mask.width !== columns) mask.width = columns
  ctx.globalCompositeOperation = 'copy'
  ctx.drawImage(source, 0, 0, mask.width, mask.height)
  ctx.globalCompositeOperation = 'source-in'
  ctx.fillStyle = fieldLight(day).shade
  ctx.fillRect(0, 0, mask.width, mask.height)
  reflectPose(mask, image.parentElement.nextElementSibling)
  coverPose(mask, frost)
}

export default function FigureAngle({ id, angle, color, day, image, turning = false }) {
  const print = useRef(null)
  const canvas = useRef(null)
  const frost = useRef(null)
  // Zero is a real frame during a turn. In a static pose the WebP already
  // has that angle, so a plain drag does not need to load the collection.
  const manual = turning || (Number.isFinite(angle) && angle > 0 && angle < 360)
  const refresh = () => cast(print.current, canvas.current, day, frost.current)
  useLayoutEffect(() => {
    // The 2D layers can be discarded by the browser while this tab is
    // backgrounded. Restore even a stationary piece from its current pose.
    const button = print.current.parentElement
    const shadow = button.previousElementSibling.firstElementChild
    const lustre = button.nextElementSibling
    const cover = frost.current
    cover.addEventListener('contextrestored', refresh)
    shadow.addEventListener('contextrestored', refresh)
    lustre.addEventListener('contextrestored', refresh)
    return () => {
      cover.removeEventListener('contextrestored', refresh)
      shadow.removeEventListener('contextrestored', refresh)
      lustre.removeEventListener('contextrestored', refresh)
    }
  }, [day])
  useLayoutEffect(() => {
    if (manual) return requestFigure(canvas.current, id, angle ?? 0, color, turning, { day, refresh })
    refresh()
  }, [manual, id, angle, color, day, turning])
  return (
    <>
      <img alt="" draggable={false} src={image} ref={print} onLoad={refresh} onError={refresh} />
      {manual && (
        <canvas
          key={color ?? id}
          ref={canvas}
          className="figure-angle"
          data-gnome-color={color}
          aria-hidden="true"
        />
      )}
      <canvas ref={frost} className="figure-snow" width="0" height="0" aria-hidden="true" />
    </>
  )
}
