import { mutationFor, MUTATION_IMPACT_MS as impactMs, REVEAL_LEAD_MS } from '../../shared/world-lab.mjs'
import { playFx } from './effects.js'

// The chime is an existing piece of glass from the same bank as the
// ornaments. A little more weight on warm needles, brighter on frosted ones.
const timbre = { frost: 0.735, amber: 0.705, ruby: 0.68 }
const latestMs = impactMs + 100
const silent = () => {}
let lastRound = 0

export function playMutationFx({ key, round, elapsedMs = 0, reduced = false }) {
  const form = mutationFor(key)
  if (!form || !Number.isSafeInteger(round) || round <= lastRound || !Number.isFinite(elapsedMs))
    return silent
  // Reconnects and later volume or visibility changes must not repeat
  // a result. The host supplies elapsed server time once, then we use
  // monotonic and audio clocks, unaffected by wall-clock adjustments.
  if (elapsedMs < -REVEAL_LEAD_MS - 400) return silent
  lastRound = round
  if (elapsedMs > latestMs) return silent

  const start = performance.now() - elapsedMs
  const controller = new AbortController()
  const rate = timbre[form.genome.tips] ?? 0.655
  const cue = (name, at, volume, speed, pan = 0) =>
    playFx(name, {
      scope: 'tree',
      cue: { at: start + at, deadline: start + latestMs },
      signal: controller.signal,
      incidental: name !== 'glass',
      rate: speed,
      volume,
      pan,
    })

  // Reserve the impact first. At the six-voice limit the quieter layers
  // yield to user input. A late packet never produces an isolated tail.
  if (!cue('glass', impactMs, reduced ? 0.58 : 0.84, rate)) return silent
  if (!reduced) {
    cue('bell', 0, 0.3, 0.66, -0.15)
    cue('whoosh', 392, 0.27, 0.73)
    cue('sparkle', 1330, 0.23, rate + 0.11, 0.22)
  }
  return () => controller.abort()
}
