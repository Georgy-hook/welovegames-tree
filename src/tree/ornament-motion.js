import { useLayoutEffect, useRef } from 'react'
import { motionAllowed } from '../motion'
import { shedSnow } from '../valley/snowCover.js'
import { playFx } from '../music/effects.js'
import { nudge } from './sway'
import { watchBreeze } from './breeze.js'
import { watchGlassChime } from './glassChime.js'
import { watchGlassContacts } from './glassContacts.js'
import { windAt } from '../parade/wind.js'
import { wavePeriod } from './growth.js'
import { hitPosition, hitsNeedles } from './hitPose.js'
import './ornament-motion.css'

// The light travels along the projected tree, so changing species, zoom or
// screen size doesn't change which tier receives the impulse first.
const active = new WeakMap()
function play(node, frames, duration, delay = 0) {
  if (!node?.animate) return
  active.get(node)?.cancel()
  const motion = node.animate(frames, { duration, delay, easing: 'ease-out' })
  active.set(node, motion)
  return motion
}

function pulseLights(root, travel, origin, radius = Infinity) {
  const bulbs = root.querySelectorAll('.winter-bulb:not([data-covered])')
  // Sample the garland in branch order, keeping the animation budget fixed.
  const stride = Math.max(1, Math.ceil(bulbs.length / 30))
  for (let i = 0; i < bulbs.length; i += stride) {
    const bulb = bulbs[i]
    const x = Number(bulb.dataset.x) / 100
    const y = Number(bulb.dataset.y) / 100
    const distance = origin
      ? Math.hypot((x - origin.x) * 0.8, y - origin.y)
      : Math.max(0, (0.9 - y) / 0.8)
    if (distance > radius) continue
    play(
      bulb,
      [{ scale: 1 }, { scale: 2.15, offset: 0.32 }, { scale: 0.86, offset: 0.76 }, { scale: 1 }],
      340,
      distance * travel,
    )
  }
}

function cascade(root, travel, origin) {
  if (!motionAllowed()) return
  pulseLights(root, travel, origin)
  play(
    root.querySelector('.winter-star .topper-art') ?? root.querySelector('.winter-star'),
    [
      { scale: 1, rotate: '0deg' },
      { scale: 1.095, rotate: '-9deg', offset: 0.25 },
      { scale: 0.96, rotate: '5deg', offset: 0.55 },
      { scale: 1.03, rotate: '-2deg', offset: 0.78 },
      { scale: 1, rotate: '0deg' },
    ],
    520,
    Math.max(0, travel * (origin?.y ?? 1) - 130),
  )
}

// Route taps only after the camera and expanded ornament targets have
// had their say. The local canvas and the worker receive the same point.
const nextRustle = new WeakMap()
export function tapBough(root, surface, model, x, y) {
  const now = performance.now()
  if (nextRustle.get(model) > now || !hitsNeedles(surface, model, x, y)) return
  nextRustle.set(model, now + 110)
  shedSnow(root, 'fir', { x, y })
  playFx('rustle', { scope: 'tree', volume: 0.8, pan: x - 0.5, rate: 1.09 - 0.18 * y })
  if (!motionAllowed()) return
  root.dispatchEvent(
    new CustomEvent('fir-cue', {
      detail: { kind: 'rustle', x, y, power: 0.7, color: 0x9feaff },
    }),
  )
  pulseLights(root, 650, { x, y }, 0.16)
}

export function tapTopper(node) {
  playFx('bell', { scope: 'tree', volume: 0.8 })
  if (!motionAllowed()) return
  const root = node.closest('.plant')
  const x = 0.5
  const y = 0.12
  root.dispatchEvent(
    new CustomEvent('fir-cue', {
      detail: { kind: 'shine', x, y, power: 0.84, color: 0xffe6a8 },
    }),
  )
  cascade(root, 540, { x, y })
}

export function tapOrnament(node, point) {
  const { x } = hitPosition(node, point)
  const shape = node.dataset.shape
  const rate = shape === 'drop' ? 0.92 : shape === 'star' ? 1.08 : 1
  playFx('glass', { scope: 'tree', volume: 0.8, pan: x - 0.5, rate })
  nudge(node, x < 0.5 ? -1.35 : 1.35)
}

// Only move artwork. The focus ring, hit area and saved point stay fixed.
// Rotation is owned by the shape-dependent pendulum in sway.js.
export function catchOrnament(node, point) {
  playFx('hang', { scope: 'tree', pan: point.x - 0.5 })
  if (!motionAllowed()) return
  play(
    node.querySelector('.bauble'),
    [
      { scale: 1 },
      { scale: 0.91, offset: 0.23 },
      { scale: '0.95 1.1', offset: 0.46 },
      { scale: '1.04 0.97', offset: 0.7 },
      { scale: 1 },
    ],
    440,
  )
  const plant = node.closest('.plant')
  plant.dispatchEvent(
    new CustomEvent('fir-cue', {
      detail: { kind: 'hang', x: point.x, y: point.y, power: 0.82, color: 0xffd675 },
    }),
  )
  cascade(plant, 700, point)
}

export function useTreeMotion(ref, key, model, topper) {
  const prior = useRef({ key, model, topper })
  const sharedWave = useRef(-Infinity)
  const rippleFrame = useRef(null)
  useLayoutEffect(
    () => () => {
      if (rippleFrame.current !== null) cancelAnimationFrame(rippleFrame.current)
      rippleFrame.current = null
    },
    [key],
  )
  useLayoutEffect(() => watchGlassChime(ref.current), [ref, key])
  useLayoutEffect(() => watchGlassContacts(ref.current), [ref, key])
  useLayoutEffect(() => watchBreeze(ref.current, windAt), [ref, key])
  useLayoutEffect(() => {
    const root = ref.current
    const ready = () => {
      if (!root.querySelector('.mutation-reveal')) cascade(root, 880)
    }
    root.addEventListener('fir-ready', ready)
    return () => root.removeEventListener('fir-ready', ready)
  }, [ref])
  useLayoutEffect(() => {
    const old = prior.current
    prior.current = { key, model, topper }
    if (!motionAllowed()) return
    const root = ref.current
    if (key === 'world' && root.querySelector('.mutation-reveal')) return
    if (key !== old.key) {
      // Fade the entire projection together, including the fallback renderer.
      play(root, [{ opacity: 0.45 }, { opacity: 1 }], 260)
      cascade(root, 880)
    } else if (model !== old.model) {
      // A stream can batch new heights every 500 ms. Allow the last sweep
      // and the swinging ornaments to finish before sending another one.
      if (key === 'world') {
        const now = performance.now()
        if (now - sharedWave.current < wavePeriod) return
        sharedWave.current = now
      }
      cascade(root, 660)
      if (model.height > old.model.height) {
        const toys = root.querySelectorAll('.hanging:not(.preview)')
        const stride = Math.max(1, Math.ceil(toys.length / 24))
        const wave = key === 'world' && toys.length >= 60
        const hits = []
        for (let i = 0; i < toys.length; i += stride) {
          const toy = toys[i]
          if (!wave) nudge(toy, parseFloat(toy.style.left) < 50 ? -0.85 : 0.85)
          else {
            const p = hitPosition(toy, {
              x: parseFloat(toy.style.left) / 100,
              y: parseFloat(toy.style.top) / 100,
            })
            hits.push({ toy, at: Math.max(0, (0.9 - p.y) * 825), speed: p.x < 0.5 ? -0.85 : 0.85 })
          }
        }
        // Follow the same 660 ms light sweep up the tree. Starting all
        // pendulums in one React commit delayed input on a crowded phone.
        if (hits.length) {
          if (rippleFrame.current !== null) cancelAnimationFrame(rippleFrame.current)
          hits.sort((a, b) => a.at - b.at)
          const start = performance.now()
          let i = 0
          function follow() {
            rippleFrame.current = null
            if (document.hidden || !motionAllowed() || root.querySelector('.mutation-reveal')) return
            const elapsed = performance.now() - start
            if (elapsed > 850) return
            while (i < hits.length && hits[i].at <= elapsed) {
              const { toy, speed } = hits[i++]
              if (toy.parentNode === root && !toy.matches(':active')) nudge(toy, speed)
            }
            if (i < hits.length) rippleFrame.current = requestAnimationFrame(follow)
          }
          rippleFrame.current = requestAnimationFrame(follow)
        }
      }
    } else if (topper !== old.topper) {
      cascade(root, 660, { x: 0.5, y: 0 })
    }
  }, [ref, key, model, topper])
}

export function useStageMotion(step) {
  const host = useRef(null)
  const previous = useRef(step)
  useLayoutEffect(() => {
    const root = host.current
    const ready = () => cascade(root, 600)
    root.addEventListener('fir-ready', ready)
    return () => root.removeEventListener('fir-ready', ready)
  }, [])
  useLayoutEffect(() => {
    const old = previous.current
    previous.current = step
    if (step === old || !motionAllowed()) return
    const root = host.current
    const forward = step > old
    play(
      root.querySelector('.fir-portrait > div'),
      [{ scale: forward ? 0.85 : 1.09 }, { scale: forward ? 1.026 : 0.98, offset: 0.62 }, { scale: 1 }],
      410,
    )
    play(
      root.querySelector('.fir-stage'),
      [
        { opacity: 0.5, translate: forward ? '0 10px' : '0 -10px' },
        { opacity: 1, translate: '0 0' },
      ],
      220,
    )
    cascade(root, 400, forward ? undefined : { x: 0.5, y: 0 })
  }, [step])
  return host
}
