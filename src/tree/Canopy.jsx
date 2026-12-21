import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { art, hud } from '../session'
import { attach, depthAt, leader } from './support'
import './canopy.css'

export function useCanopy(model, positions, diameter) {
  const [sample, capture] = useState(null)
  // During growth the established leader remains attached until a newer
  // measurement is available. Never reuse another tree's map.
  const surface =
    sample?.model?.seed === model.seed && sample?.model?.species === model.species ? sample : null
  const mounted = useMemo(() => {
    if (!surface) return positions
    const occupied = positions.map((row) => row.point)
    return positions.map(({ item, point }, i) => {
      occupied[i] = attach(surface, point, diameter, occupied)
      return { item, point: occupied[i] }
    })
  }, [surface, positions, diameter])
  const locate = useCallback(
    (point) =>
      attach(
        surface,
        point,
        diameter,
        mounted.map((p) => p.point),
      ),
    [surface, mounted, diameter],
  )
  return { surface, capture, mounted, locate }
}

// Exact crops of the actual rendered tree. RGB stays untouched. The depth
// comparison restores foreground needles where they pass in front of a
// hook. The body hangs forward of the canopy and remains fully accessible.
export const Overhang = React.memo(function Overhang({ surface, point, diameter, socket = false }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    if (!surface) return
    const canvas = ref.current
    const { width, pixels, height } = surface
    const size = (width * diameter * (point.scale ?? 1)) / 100
    const mid = Math.floor(point.x * width)
    const hook = Math.floor(point.y * height - (socket ? 0 : size / 2))
    const span = Math.ceil(size * (socket ? 0.15 : 0.365))
    const rows = Math.ceil(size * (socket ? 0.13 : 0.285))
    const start = socket ? hook - rows : hook
    const depth = depthAt(surface, mid, hook)
    canvas.width = span * 2
    canvas.height = rows
    const context = canvas.getContext('2d')
    const crop = context.createImageData(canvas.width, rows)
    for (let row = 0; row < rows; row++) {
      const y = start + row
      if (y < 0 || y >= height) continue
      const offset = 4 * row * canvas.width
      const src = 4 * (y * width + mid - span)
      crop.data.set(pixels.subarray(src, src + canvas.width * 4), offset)
      // Occlusion increases with insertion depth on the socket. For a wire,
      // only a closer needle can hide the portion beneath its attachment.
      const distance = socket ? rows - row : row
      const front = depth + (distance - size * 0.048) * 2.9
      for (let col = 0; col < canvas.width; col++) {
        const a = offset + col * 4 + 3
        const z = crop.data[a]
        crop.data[a] = z ? Math.min(1, Math.max(0, (z - front + 1) / 4)) * 255 : 0
      }
    }
    context.putImageData(crop, 0, 0)
    canvas.style.width = (canvas.width / size) * 100 + '%'
    canvas.style.height = (rows / size) * 100 + '%'
  }, [surface, point, diameter, socket])
  return surface ? <canvas ref={ref} className="needles-over" aria-hidden="true" /> : null
})

export function Topper({ surface, value, shared, anchor, toggle, reveal, t, expanded }) {
  const base = useMemo(() => leader(surface), [surface])
  const name = shared ? 'community' : value
  const height = Math.min(base.y - 0.002, shared ? 0.146 : 0.132)
  const size = height * 125
  const Root = toggle ? 'button' : 'span'
  const label = shared
    ? t('Звезда WELOVEGAMES', 'WELOVEGAMES star')
    : t('Сменить верхушку', 'Change topper')
  const interactive = toggle
    ? {
        ref: anchor,
        type: 'button',
        'aria-haspopup': 'dialog',
        'aria-expanded': expanded,
        'aria-controls': expanded ? 'topper-picker' : undefined,
        'aria-label': label,
        title: label,
        onFocus: (e) => {
          if (e.currentTarget.matches(':focus-visible')) reveal()
        },
        onClick: toggle,
      }
    : {}
  return (
    <Root
      {...interactive}
      className={'winter-star' + (toggle ? ' replace-star' : '')}
      data-top={name}
      style={{
        top: (base.y - height) * 100 + '%',
        left: base.x * 100 + '%',
        width: size + '%',
        height: height * 100 + '%',
      }}
    >
      <img
        className="topper-art"
        alt={shared ? label : ''}
        key={name}
        draggable={false}
        src={name === 'gold' ? hud('top-gold') : art('top-' + name)}
      />
      <Overhang surface={surface} point={base} diameter={size} socket />
    </Root>
  )
}
