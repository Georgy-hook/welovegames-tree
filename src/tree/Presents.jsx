import { plantedBounds } from './bounds.js'
import { useLayoutEffect, useMemo, useRef } from 'react'
import { motionAllowed } from '../motion.js'
import { playFx } from '../music/effects.js'
import { revealSnowArt, snowPatch } from '../snowSeat.js'
import {
  fallbackYaw,
  packages,
  pitch,
  presentCount,
  presentLayout,
  presentSpread,
} from './presentLayout.js'
import { createRock } from './presentMotion.js'
import './presents.css'

const left = (x) => 50 + x * 1.25 + '%'

function useParcels(model) {
  const count = presentCount(model.height)
  const spread = useMemo(() => presentSpread(model), [model])
  return useMemo(() => presentLayout(model.seed, count, spread), [model.seed, count, spread])
}

// Rendered from the same GLB for browsers without a working WebGL context.
// In the silhouette these sit between the trunk and the lower sprays.
export function Wrapped({ model, layer }) {
  const row = useParcels(model)
  return [0, 2, 1, 3, 4].map((index) => {
    if (!row[index] || (layer && (layer === 'front') !== row[index].z > 10)) return null
    const { shape, palette, pattern, width, x, bottom, yaw } = row[index]
    return (
      <span
        key={shape + '-' + palette}
        className="still-present"
        data-parcel={index}
        data-support={index}
        style={{ left: left(x), bottom: bottom - 0.25 * width + '%', width: 2 * width + '%' }}
      >
        <img
          alt=""
          draggable={false}
          src={'/tree/presents/' + shape + '-' + palette + '.webp'}
          onLoad={revealSnowArt}
          style={{
            left: -pattern * 100 + '%',
            transformOrigin: (pattern + 0.5) * 25 + '% 50%',
            scale: yaw < 0 ? '-1 1' : undefined,
          }}
        />
      </span>
    )
  })
}

function Powder({ row }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const host = ref.current
    const game = host.closest('.game')
    const plant = host.closest('.plant')
    // Expose the same village snow under the front edge of each parcel.
    // The rear pockets stop at the silhouette of the parcel in front.
    const rims = row.map((_, index) => snowPatch(host, 'snow-rim', String(index)))
    let placedField, placedScale
    function place() {
      const field = game.fieldCamera
      // ResizeObserver and field-camera can describe the very same zoom.
      const scaled = plant.hasAttribute('data-field-scale')
      if (field && (field.detail || scaled) && field === placedField && placedScale === scaled) return
      placedField = field
      placedScale = scaled
      // Growing from a smaller size uses the final frame's geometry.
      // fieldCamera has it already, including the origin of the map.
      const projected = field && (field.detail || scaled || plant.hasAttribute('data-growing'))
      const area = projected
        ? { left: 0, top: 0, width: field.mapWidth, height: field.mapHeight }
        : game.getBoundingClientRect()
      const box = projected ? field.plant : plantedBounds(plant)
      const { x: mapX = 0, y: mapY = 0, scale = 1 } = field ?? {}
      // During a shared gesture the plant is a fixed view-height layer.
      // Express the patch and the matching panorama sample in its local units.
      const k = field && scaled ? Number(plant.style.getPropertyValue('--size')) || 1 : 1
      const unit = box.height / (100 * k)
      row.forEach(({ shape, width, x, yaw, bottom, z }, i) => {
        const halfFace = width * packages[shape].depth * 0.5
        const reach = 0.59 * width
        let min = x - reach,
          max = x + reach
        for (const other of row) {
          if (other.z <= z) continue
          if (other.x < x) min = Math.max(min, other.x + other.width * 0.47)
          else max = Math.min(max, other.x - other.width * 0.47)
        }
        const cx = (min + max) / 2
        const px = box.width / (2 * k) + unit * cx
        const slope = shape === 'Round' ? 0 : -Math.tan(yaw) * Math.sin(pitch)
        const py =
          box.height / k -
          unit * (bottom - halfFace * Math.sin(pitch) + width * 0.018 - slope * (cx - x))
        const rim = rims[i]
        rim.place(
          px,
          py,
          (max - min) * unit,
          width * unit * 0.235,
          0.94,
          0,
          (box.left - area.left - mapX) / k + px,
          (box.top - area.top - mapY) / k + py,
          (area.width * scale) / k,
          (area.height * scale) / k,
        )
        // Rotate around the contact patch, not around the tree's top left.
        if (slope) rim.el.style.transform += ' rotate(' + Math.atan(slope) + 'rad)'
      })
    }
    const observer = new ResizeObserver(place)
    observer.observe(plant)
    observer.observe(game)
    // While zoomed the projection is already known. Otherwise let layout
    // finish before sampling the actual box, including interrupted zooms.
    // Observing a new row already schedules its first pre-paint placement.
    function request() {
      if (game.fieldCamera?.detail || plant.hasAttribute('data-field-scale')) return place()
      observer.unobserve(plant)
      observer.observe(plant)
    }
    const pan = (event) => {
      if (event.target === plant) request()
    }
    game.addEventListener('field-camera', request)
    plant.addEventListener('transitionend', pan)
    return () => {
      observer.disconnect()
      game.removeEventListener('field-camera', request)
      plant.removeEventListener('transitionend', pan)
      for (const rim of rims) rim.el.remove()
    }
  }, [row])
  return <div ref={ref} className="present-powder" aria-hidden="true" />
}

// In the fallback, sample the same damped roll about the bottom edge.
function rockStill(button, image, { shape }, direction) {
  const rock = createRock()
  rock.tap(0, direction)
  const yaw = fallbackYaw[shape]
  const frames = Array.from({ length: 33 }, (_, i) => {
    const { angle, x, y } = rock.sample(i * 30, yaw, packages[shape].depth / 0.95, shape === 'Round')
    return {
      transform: 'translate(' + 59.375 * x + '%, ' + -59.375 * y + '%) rotate(' + -angle + 'rad)',
    }
  })
  for (const running of image.getAnimations()) running.cancel()
  const animation = image.animate(frames, 960)
  button.dataset.rocking = ''
  animation.onfinish = animation.oncancel = () => {
    if (!image.getAnimations().length) delete button.dataset.rocking
  }
}

export function Presents({ model, locked, t, reveal, reduced }) {
  const row = useParcels(model)
  if (!row.length) return null
  const labels = reduced
    ? [
        t('Постучать по подарку слева', 'Tap the gift on the left'),
        t('Постучать по подарку в центре', 'Tap the gift in the middle'),
        t('Постучать по подарку справа', 'Tap the gift on the right'),
        t('Постучать по крайнему подарку слева', 'Tap the far left gift'),
        t('Постучать по крайнему подарку справа', 'Tap the far right gift'),
      ]
    : [
        t('Качнуть подарок слева', 'Rock the gift on the left'),
        t('Качнуть подарок в центре', 'Rock the gift in the middle'),
        t('Качнуть подарок справа', 'Rock the gift on the right'),
        t('Качнуть крайний подарок слева', 'Rock the far left gift'),
        t('Качнуть крайний подарок справа', 'Rock the far right gift'),
      ]
  function tap(event, index) {
    const button = event.currentTarget
    const plant = button.closest('.plant')
    if (locked || plant.hasAttribute('data-panning')) return
    const { shape, x } = row[index]
    playFx('bounce', {
      scope: 'tree',
      volume: 0.8,
      pan: x / 26,
      rate: shape === 'Wide' ? 0.9 : shape === 'Round' ? 1.1 : 1,
    })
    if (!motionAllowed()) return
    const rect = button.getBoundingClientRect()
    const direction = event.detail
      ? event.clientX >= rect.left + rect.width / 2
        ? 1
        : -1
      : x > 0
        ? -1
        : 1
    const image = plant.querySelector('[data-parcel="' + index + '"]')
    if (image) rockStill(button, image, row[index], direction)
    else
      button.dispatchEvent(
        new CustomEvent('fir-present', { bubbles: true, detail: { index, direction } }),
      )
  }
  return (
    <>
      <div className="present-shadows" aria-hidden="true">
        {row.map(({ width, bottom, x }, i) => (
          <span
            key={i}
            className="snow-contact"
            data-support={i}
            style={{
              left: left(x),
              top: 100 - bottom + width * 0.067 + '%',
              width: 1.62 * width + '%',
              height: width * 0.39 + '%',
            }}
          />
        ))}
      </div>
      <Powder row={row} />
      {!locked &&
        row.map(({ x, width, top, bottom }, i) => (
          <button
            key={i}
            type="button"
            className="present-target"
            data-present={i}
            data-support={i}
            data-edge={
              i === 3 || (i === 0 && !row[3])
                ? 'left'
                : i === 4 || (i === 2 && !row[4])
                  ? 'right'
                  : undefined
            }
            style={{
              left: left(x),
              width: width * 1.25 + '%',
              bottom: bottom - 0.09 * width + '%',
              height: top - bottom + 0.07 * width + '%',
            }}
            aria-label={
              row.length === 1
                ? reduced
                  ? t('Постучать по подарку', 'Tap the gift')
                  : t('Качнуть подарок', 'Rock the gift')
                : labels[i]
            }
            onClick={(event) => tap(event, i)}
            onFocus={(event) => {
              if (event.currentTarget.matches(':focus-visible')) reveal(0.97, 0.5 + x / 80)
            }}
          />
        ))}
    </>
  )
}
