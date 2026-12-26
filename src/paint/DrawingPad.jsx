import { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from 'react'
import { PAINT_SIZE } from '../../shared/paint.mjs'
import { inkSurface } from './ink.js'

const DrawingPad = forwardRef(function DrawingPad(props, ref) {
  const canvas = useRef(null)
  const settings = useRef(props)
  const pad = useRef(null)
  useLayoutEffect(() => {
    settings.current = props
    if (props.disabled) pad.current?.finish()
  })
  useLayoutEffect(() => {
    const surface = inkSurface(canvas.current, props.owner, () => settings.current)
    pad.current = surface
    return () => {
      pad.current = null
      surface.dispose()
    }
  }, [props.owner])
  useImperativeHandle(ref, () => {
    // An acknowledgement may arrive after this dialog has closed, or
    // after another player has opened it. Bind discard to this draft.
    const { undo, redo, clear, discard } = pad.current
    return { undo, redo, clear, discard }
  }, [props.owner])
  return (
    <canvas
      ref={canvas}
      data-paint-canvas=""
      width={PAINT_SIZE}
      height={PAINT_SIZE}
      aria-label={props.label}
      aria-disabled={props.disabled || undefined}
      style={{ touchAction: 'none', userSelect: 'none', WebkitTouchCallout: 'none' }}
      onContextMenu={(e) => e.preventDefault()}
    />
  )
})

export default DrawingPad
