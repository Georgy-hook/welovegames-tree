import { arc, clamp, ease } from './math.js'

export function cloudSheet(clip) {
  // All 72 or 80 poses keep the same clock, including the second nod.
  const short = clip === 'Nod'
  return { width: 176, height: 200, pages: short ? 6 : 5, cells: short ? 12 : 16 }
}

// Clip time can stop or rewind for the second greeting. The rider's balance,
// the tassel and the cloud keep their own continuous scene clock throughout.
// This is also the pose source for the pre-rendered, WebGL-free version.
export const flightDuration = (clip) => (clip === 'Nod' ? 6.9 : clip === 'Toast' ? 8.1 : 8.2)

// Zero angular velocity at both ends of each bank and at the change
// of direction. A plain parabola snaps to rest as soon as it is clamped.
const bankPulse = (phase) => arc(phase) ** 2

export function georgyPoseAt(clip, seconds) {
  const end = flightDuration(clip)
  const p = seconds / end
  const arrival = bankPulse(p / 0.27)
  const departure = bankPulse((p - 0.74) / 0.26)
  const bank = -0.084 * arrival - 0.091 * departure + 0.023 * Math.sin(2.42 * seconds)
  const roll = -0.72 * bank + 0.014 * Math.sin(2.42 * seconds - 0.84)
  const breath = 0.011 * Math.sin(2.13 * seconds)
  const steer = 0.12 * arrival - 0.2 * departure
  if (clip === 'Toast') {
    const clipTime = 4 * clamp((seconds - 0.95) / 6.1)
    const lift = ease((clipTime - 0.23) / 1.26) * ease((3.86 - clipTime) / 1.42)
    return { clipTime, yaw: steer - 0.17 * lift, pitch: breath - 0.04 * lift, roll, bank }
  }
  if (clip === 'Look') {
    const t = clamp((seconds - 1.05) / 5.5)
    const turn = -0.09 * bankPulse(2 * t) + 0.18 * bankPulse(2 * t - 1)
    return { clipTime: 2.12 * t, yaw: steer + turn, pitch: breath - 0.06 * bankPulse(t), roll, bank }
  }
  const beat = seconds < 3.56 ? (seconds - 0.92) / 2.26 : (seconds - 3.56) / 2
  const bow = bankPulse((beat - 0.03) / 0.66) - 0.23 * bankPulse((beat - 0.69) / 0.29)
  return { clipTime: clamp(beat) * 1.2, yaw: steer + 0.06 * bow, pitch: breath + 0.08 * bow, roll, bank }
}

// Local coordinates run from the entrance towards the tree on either side.
// Sail into the upper opening, coast while greeting chat, then climb out.
// Keep the arc independent of both the snow slope and the keeper's footprint.
export function cloudFlight(
  {
    size,
    w,
    h,
    stop,
    treeWidth = 0,
    rail = 0,
    skyRoom = h,
    time,
    duration,
    side,
    mapHeight,
    gramophone,
    lamps,
  },
  seconds = time,
) {
  const p = (seconds * 1000) / duration
  const entry = 1 - ease(p / 0.238)
  const exit = ease((p - 0.753) / 0.247)
  const distance = entry + exit
  // Fit the full comet arc and the lowest point of the cloud between the
  // toolbar and the object under each flight path.
  // On a portrait tablet the side controls occupy part of the sky.
  // Leave one half-cloud plus its drift on each side of the mark.
  const edge = w / 2 - 0.237 * treeWidth
  const reach = 0.438
  // Leave headroom for the first zoom step with the phone's fixed toolbar.
  // The right-hand cloud stays on its own bank throughout the greeting.
  const portrait = !rail && w * 1.5 <= mapHeight
  const open = portrait && side === 'right' && !lamps && gramophone?.right < w * 0.35
  const span = Math.min(
    290,
    size * 1.94,
    h * 0.436,
    skyRoom / (portrait && !open ? 1.51 : 1.26),
    Math.max(1, edge - rail) / (2 * reach),
  )
  const altitude = Math.min(h * 0.345, (open ? h : skyRoom) - 0.533 * span)
  const width = span * (1 - 0.21 * distance)
  const preferred = Math.min(w * 0.336, Math.max(w * 0.201, stop + w * 0.029))
  const mark = Math.min(edge - reach * span, Math.max(rail + reach * span, preferred))
  const drift = 0.065 * Math.sin(seconds * 1.02 - 1.9)
  const x = (mark + width * drift) * (1 - distance) - 0.52 * width * distance
  const y = altitude + width * (0.095 * entry - 0.251 * exit + 0.036 * Math.sin(2.42 * seconds - 0.5))
  // Both ends are beyond the clip. Stay solid while still in view.
  return { x, y, width, altitude, opacity: 1 }
}
