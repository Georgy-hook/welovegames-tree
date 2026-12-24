import { plantedBounds } from './bounds.js'
import { useLayoutEffect, useMemo, useRef } from 'react'
import { motionAllowed } from '../motion.js'
import { playFx } from '../music/effects.js'
import { revealSnowArt, snowPatch } from '../snowSeat.js'
import { fallbackYaw, packages, pitch, presentLayout } from './presentLayout.js'
import { createRock } from './presentMotion.js'
import './presents.css'

const left = (x) => 50 + x * 1.25 + '%'

// Rendered from the same GLB for browsers without a working WebGL context.
// In the silhouette these sit between the trunk and the lower sprays.
export function Wrapped({ seed, layer }) {
  const row = presentLayout(seed)
  return [0, 2, 1].map((index) => {
    if (layer && (layer === 'front') !== (index === 1)) return null
    const { shape, palette, pattern, width, x, bottom, yaw } = row[index]
    return (
      <span
        key={shape + '-' + palette}
        className="still-present"
        data-parcel={index}
        data-support={shape}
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
    const rims = row.map((spec) => snowPatch(host, 'snow-rim', spec.shape))
    function place() {
      const area = game.getBoundingClientRect()
      const box = plantedBounds(plant)
      const unit = box.height / 100
      row.forEach(({ shape, width, x, yaw, bottom }, i) => {
        const halfFace = width * packages[shape].depth * 0.5
        const reach = 0.59 * width
        const min = i === 2 ? Math.max(x - reach, row[1].x + row[1].width * 0.47) : x - reach
        const max = i === 0 ? Math.min(x + reach, row[1].x - row[1].width * 0.47) : x + reach
        const cx = (min + max) / 2
        const px = box.width / 2 + unit * cx
        const slope = shape === 'Round' ? 0 : -Math.tan(yaw) * Math.sin(pitch)
        const py =
          box.height - unit * (bottom - halfFace * Math.sin(pitch) + width * 0.018 - slope * (cx - x))
        const rim = rims[i]
        rim.place(
          px,
          py,
          (max - min) * unit,
          width * unit * 0.235,
          0.94,
          0,
          box.left - area.left + px,
          box.top - area.top + py,
          area.width,
          area.height,
        )
        // Rotate around the contact patch, not around the tree's top left.
        if (slope) rim.el.style.transform += ' rotate(' + Math.atan(slope) + 'rad)'
      })
    }
    const observer = new ResizeObserver(place)
    observer.observe(plant)
    observer.observe(game)
    const pan = (event) => {
      if (event.target === plant) place()
    }
    plant.addEventListener('transitionend', pan)
    place()
    return () => {
      observer.disconnect()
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

export function Presents({ seed, locked, t, reveal, reduced }) {
  const row = useMemo(() => presentLayout(seed), [seed])
  const labels = reduced
    ? [
        t('Постучать по подарку слева', 'Tap the gift on the left'),
        t('Постучать по подарку в центре', 'Tap the gift in the middle'),
        t('Постучать по подарку справа', 'Tap the gift on the right'),
      ]
    : [
        t('Качнуть подарок слева', 'Rock the gift on the left'),
        t('Качнуть подарок в центре', 'Rock the gift in the middle'),
        t('Качнуть подарок справа', 'Rock the gift on the right'),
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
      : index === 2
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
        {row.map(({ shape, width, bottom, x }) => (
          <span
            key={shape}
            className="snow-contact"
            data-support={shape}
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
        row.map(({ shape, x, width, top, bottom }, i) => (
          <button
            key={i}
            type="button"
            className="present-target"
            data-present={i}
            data-support={shape}
            style={{
              left: left(x),
              width: width * 1.25 + '%',
              bottom: bottom - 0.09 * width + '%',
              height: top - bottom + 0.07 * width + '%',
            }}
            aria-label={labels[i]}
            onClick={(event) => tap(event, i)}
            onFocus={(event) => {
              if (event.currentTarget.matches(':focus-visible')) reveal(0.97, 0.5 + x / 80)
            }}
          />
        ))}
    </>
  )
}
