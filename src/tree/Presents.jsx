import { useLayoutEffect, useMemo, useRef } from 'react'
import { motionAllowed } from '../motion.js'
import { lampColor, starColor, pulseLight, lightHex } from '../nightLight.js'
import { playFx } from '../music/effects.js'
import { revealSnowArt, snowPatch } from '../snowSeat.js'
import {
  fallbackYaw,
  glintKey,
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

// If WebGL fails, the already loaded parcel doubles as its own alpha mask.
// Keep both reflections inside the sprite so they follow its rocking pivot.
function StillGlint({ sprite, pattern, yaw, x }) {
  const ref = useRef(null)
  const mirrored = yaw < 0
  useLayoutEffect(() => {
    const node = ref.current
    const game = node.closest('.game')
    if (!game) return
    const side = x < 0 ? 0 : 1
    let lamp, star, key
    function update() {
      const field = game.querySelector('.fir-pool')
      const next = field && field.dataset.palette + '/' + field.dataset.top + '/' + motionAllowed()
      if (next === key) return
      key = next
      lamp?.cancel()
      star?.cancel()
      if (!field) return
      node.style.setProperty('--lamp', lightHex(lampColor(field.dataset.palette, side)))
      node.style.setProperty('--star', lightHex(starColor(field.dataset.top)))
      lamp = pulseLight(node.firstElementChild, side, 0.025, 0.22)
      star = pulseLight(node.lastElementChild, 2, 0.02, 0.14)
    }
    game.addEventListener('night-lights', update)
    update()
    return () => {
      game.removeEventListener('night-lights', update)
      lamp?.cancel()
      star?.cancel()
    }
  }, [x])
  return (
    <span
      className="still-glint"
      ref={ref}
      style={{
        '--sprite': 'url(' + sprite + ')',
        maskPosition: (pattern * 100) / 3 + '% 0',
        scale: mirrored ? '-1 1' : undefined,
        '--side': x < 0 !== mirrored ? 'right' : 'left',
      }}
    >
      <i />
      <i />
    </span>
  )
}

// Rendered from the same GLB for browsers without a working WebGL context.
// In the silhouette these sit between the trunk and the lower sprays.
export function Wrapped({ model, layer }) {
  const row = useParcels(model)
  return [0, 2, 1, 3, 4].map((index) => {
    if (!row[index] || (layer && (layer === 'front') !== row[index].z > 10)) return null
    const { shape, palette, pattern, width, x, bottom, yaw } = row[index]
    const sprite = '/tree/presents/' + shape + '-' + palette + '.webp'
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
          src={sprite}
          onLoad={revealSnowArt}
          style={{
            left: -pattern * 100 + '%',
            transformOrigin: (pattern + 0.5) * 25 + '% 50%',
            scale: yaw < 0 ? '-1 1' : undefined,
          }}
        />
        <StillGlint sprite={sprite} pattern={pattern} yaw={yaw} x={x} />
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
    let last
    function place() {
      const field = game.fieldCamera
      if (!field) return
      // The shared renderer scales the whole plant, snow included. Its
      // local sample stays fixed during a pinch or pan. No DOM measurements.
      const k = plant.hasAttribute('data-field-scale') ? 1 / field.fit : field.scale
      const { treeLeft, treeTop, treeWidth, mapWidth, mapHeight } = field
      const sample = [k, treeLeft, treeTop, treeWidth, mapWidth, mapHeight]
      if (last && sample.every((n, i) => n === last[i])) return
      last = sample
      const unit = (treeWidth * k) / 80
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
        const px = unit * (40 + cx)
        const slope = shape === 'Round' ? 0 : -Math.tan(yaw) * Math.sin(pitch)
        const py =
          100 * unit - unit * (bottom - halfFace * Math.sin(pitch) + width * 0.018 - slope * (cx - x))
        const rim = rims[i]
        rim.place(
          px,
          py,
          (max - min) * unit,
          width * unit * 0.235,
          0.94,
          0,
          treeLeft * k + px,
          treeTop * k + py,
          mapWidth * k,
          mapHeight * k,
        )
        // Rotate around the contact patch, not around the tree's top left.
        if (slope) rim.el.style.transform += ' rotate(' + Math.atan(slope) + 'rad)'
      })
    }
    place()
    game.addEventListener('field-camera', place)
    // Renderer fallback can switch the plant back to physical CSS units.
    const observer = new MutationObserver(place)
    observer.observe(plant, { attributes: true, attributeFilter: ['data-field-scale'] })
    return () => {
      observer.disconnect()
      game.removeEventListener('field-camera', place)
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

// Store just the three masks sampled from the GLB. The compositor blends
// them over the material and can pulse them while the renderer sleeps.
const settledGlints = new WeakMap()

function Glint({ layout, lights, topper, day }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const node = ref.current
    const plant = node.closest('.plant')
    const game = node.closest('.game')
    const layers = Array.from(node.children)
    const animations = []
    function animate() {
      for (const a of animations.splice(0)) a?.cancel()
      if (day || !node.hasAttribute('data-ready')) return
      for (const [channel, layer] of layers.entries())
        animations.push(pulseLight(layer, channel, 0.04, channel === 2 ? 0.32 : 0.49))
    }
    function tint() {
      const snapshot = settledGlints.get(plant)
      if (day || snapshot?.layout !== layout) return
      const { maps } = snapshot
      for (const [i, layer] of layers.entries()) {
        const ctx = layer.getContext('2d')
        if (!ctx) return
        ctx.putImageData(maps[i], 0, 0)
        ctx.globalCompositeOperation = 'source-in'
        ctx.fillStyle = lightHex(i === 2 ? starColor(topper) : lampColor(lights, i))
        ctx.fillRect(0, 0, layer.width, layer.height)
      }
      node.dataset.ready = ''
      animate()
    }
    function receive({ detail }) {
      if (detail.key !== layout) return
      const { pixels, width, height } = detail
      // Convert the three independent irradiance channels to alpha.
      const maps = layers.map((_, c) => {
        const mask = new ImageData(width, height)
        for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) mask.data[i] = pixels[i - 3 + c]
        return mask
      })
      // A quick visit can remount React before the GPU sees a new layout.
      // Keep exactly one cached set on the plant, never on a player.
      settledGlints.set(plant, { layout, maps })
      tint()
    }
    tint()
    plant.addEventListener('gift-light', receive)
    game.addEventListener('light-motion', animate)
    return () => {
      plant.removeEventListener('gift-light', receive)
      game.removeEventListener('light-motion', animate)
      for (const a of animations) a?.cancel()
      delete node.dataset.ready
    }
  }, [layout, lights, topper, day])
  return (
    <div className="present-glint" ref={ref} aria-hidden="true">
      {[0, 1, 2].map((channel) => (
        <canvas key={channel} data-channel={channel} width="240" height="80" />
      ))}
    </div>
  )
}

export function Presents({ model, locked, t, reveal, reduced, lights, topper, day }) {
  const row = useParcels(model)
  const layout = useMemo(() => glintKey(model), [model])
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
      <Glint key={layout} layout={layout} lights={lights} topper={topper} day={day} />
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
