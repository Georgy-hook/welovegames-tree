import { useLayoutEffect, useRef } from 'react'
import {
  MUTATION_DURATION_MS as duration,
  MUTATION_IMPACT_MS as impact,
} from '../../shared/world-lab.mjs'
import { motionAllowed } from '../motion.js'
import { exposedToys } from './breeze.js'
import { nudge } from './sway.js'
import { seatY, topperHeight } from './mounts.js'
import './mutation-reveal.css'

// Needle light, edge light and a hue shift from the warm bulbs on the tree.
const palettes = {
  aurora: ['#69f7ff', '#bd86ff', 142],
  citrus: ['#ffd17e', '#ff8840', -14],
  berry: ['#ff829c', '#ffc674', -58],
  frost: ['#d3ffff', '#73bbff', 166],
  mint: ['#68ffca', '#83d7ff', 114],
  dawn: ['#ffdb8d', '#ff92de', -27],
  plum: ['#e1a3ff', '#ff7baa', -116],
  forest: ['#9dfbb5', '#ffdc81', 86],
}
const crest = 100 - seatY - topperHeight('community') / 2

export default function MutationReveal({ reveal, reduced }) {
  const ref = useRef(null)
  const { key, round, startedAt } = reveal
  const [light, edge, hue] = palettes[key] ?? palettes.forest
  useLayoutEffect(() => {
    const layer = ref.current
    const root = layer.parentElement
    if (reduced || !motionAllowed() || !layer.animate) return

    // Use the document clock for every layer, even if a slow frame or an
    // offscreen GL rebuild delays mounting. Never replay a missed wave.
    const motions = []
    function play(node, frames, at, length) {
      if (startedAt + at + length <= performance.now()) return
      const animation = node.animate(frames, { duration: length, easing: 'ease-in-out' })
      animation.startTime = startedAt + at
      motions.push(animation)
    }
    // The existing 3D shader ripples down from the real socket on the
    // opening chime. Skip a stale impulse if the reveal arrived late.
    const cue = new AbortController()
    const opening = () => {
      if (!motionAllowed() || performance.now() - startedAt > 100) return
      root.dispatchEvent(
        new CustomEvent('fir-cue', {
          detail: {
            kind: 'shine',
            x: 0.5,
            y: 1 - seatY / 100,
            power: 0.62,
            color: parseInt(light.slice(1), 16),
            signal: cue.signal,
          },
        }),
      )
    }
    const chime = setTimeout(opening, Math.max(0, startedAt - performance.now()))
    const [halo, sweep, wash, snow] = layer.children
    play(
      halo,
      [
        { opacity: 0, transform: 'scale(.5)' },
        { opacity: 0.8, transform: 'scale(1)', offset: 0.24 },
        { opacity: 0.16, transform: 'scale(.85)', offset: 0.52 },
        { opacity: 0.92, transform: 'scale(1.2)', offset: 0.74 },
        { opacity: 0, transform: 'scale(1.55)' },
      ],
      0,
      duration,
    )
    play(
      sweep,
      [
        { opacity: 0, transform: 'translateY(0) scaleX(.24)' },
        { opacity: 0.76, transform: 'translateY(48%) scaleX(.52)', offset: 0.43 },
        { opacity: 1, transform: 'translateY(119%) scaleX(.9)', offset: 0.74 },
        { opacity: 0, transform: 'translateY(168%) scaleX(1.1)' },
      ],
      0,
      impact + 240,
    )
    play(
      wash,
      [
        { opacity: 0, transform: 'scale(.83)' },
        { opacity: 0.22, transform: 'scale(.92)', offset: 0.32 },
        { opacity: 1, transform: 'scale(1)', offset: 0.5 },
        { opacity: 0.68, transform: 'scale(1.03)', offset: 0.6 },
        { opacity: 0, transform: 'scale(1.13)' },
      ],
      0,
      impact * 2,
    )

    // The incoming light drops from the crest. Resample after the change,
    // when the renderer has installed the winning crown's new hooks. Follow
    // the return ripple already emitted by the WebGL needles bottom to top.
    function cascade(returning) {
      const lamps = root.querySelectorAll('.winter-bulb:not([data-covered])')
      const stride = Math.max(1, Math.ceil(lamps.length / 20))
      const tint = 'hue-rotate(' + hue + 'deg) brightness(1.72) saturate(1.28)'
      for (let i = 0; i < lamps.length; i += stride) {
        const lamp = lamps[i]
        const y = Number(lamp.dataset.y) / 100
        const rise = returning ? impact + (1 - y) * 830 : y * 600
        play(
          lamp,
          [
            { filter: 'none', scale: 1 },
            { filter: tint, scale: 1.75, offset: 0.4 },
            { filter: 'none', scale: 1 },
          ],
          rise,
          returning ? 615 : 395,
        )
      }
      if (!returning || !lamps.length) return
      // Release a few of the village's actual snow sprites from visible
      // lights. Percentages stay on the same branches through zoom and pan.
      const flakes = snow.children
      const count = Math.min(flakes.length, lamps.length)
      for (let i = 0; i < count; i++) {
        const lamp = lamps[Math.floor((i * lamps.length) / count)]
        const flake = flakes[i]
        flake.style.left = lamp.style.left
        flake.style.top = lamp.style.top
        const side = Number(lamp.dataset.x) < 50 ? -1 : 1
        const at = impact + 240 + (1 - Number(lamp.dataset.y) / 100) * 700
        play(
          flake,
          [
            { opacity: 0, transform: 'scale(.3)' },
            {
              opacity: 0.86,
              transform: 'translate(' + side * 76 + '%,-92%) rotate(' + side * 40 + 'deg) scale(1)',
              offset: 0.38,
            },
            {
              opacity: 0,
              transform: 'translate(' + side * 215 + '%,-138%) rotate(' + side * 128 + 'deg) scale(.5)',
            },
          ],
          at,
          Math.min(990, duration - at),
        )
      }
    }
    cascade(false)
    function rebound() {
      if (!root.isConnected || !motionAllowed() || root.querySelector('.winter-fir[data-waiting]'))
        return
      cascade(true)
      if (performance.now() - startedAt > impact + 400) return
      // A refit is not a collision. Impulse only the outer glass, with
      // the game's existing pendulum clock and no extra collision sounds.
      const seen = new Set()
      for (const side of [-1, 1]) {
        for (const { node } of exposedToys(root, side)) {
          if (seen.has(node)) continue
          seen.add(node)
          const swing = nudge(node, side * 0.73)
          if (swing) motions.push(swing)
        }
      }
    }
    const timer = setTimeout(rebound, Math.max(0, startedAt + impact + 165 - performance.now()))
    return () => {
      clearTimeout(timer)
      clearTimeout(chime)
      cue.abort()
      for (const motion of motions) motion.cancel()
    }
  }, [startedAt, round, light, hue, reduced])

  return (
    <div
      ref={ref}
      className="mutation-reveal"
      data-mutation={key}
      data-round={round}
      data-reduced={reduced || undefined}
      aria-hidden="true"
      style={{ '--mutation-light': light, '--mutation-edge': edge, '--mutation-crest': crest + '%' }}
    >
      <i className="mutation-halo" />
      <i className="mutation-sweep" />
      <i className="mutation-wash" />
      <span>
        {!reduced &&
          Array.from({ length: 8 }, (_, i) => (
            <i key={i} style={{ backgroundImage: 'url(/hud/flakes/' + (i % 6) + '.webp)' }} />
          ))}
      </span>
    </div>
  )
}
