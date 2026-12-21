import { clamp, ease, mix, arc } from './math.js'

export const visitors = {
  'keeper-hello': [],
  'keeper-tea': [],
  'keeper-window': [],
  'georgy-toast': ['cloud'],
  'georgy-look': ['cloud', 'top-gold'],
  'georgy-nod': ['cloud', 'heart-toy'],
}

// Greet and Tea share the six foot contacts in the original GLB. The
// pelvis travels half a stride on the first and last steps. Leave the
// planted intervals stationary, even if the screen is very wide.
function stride(t) {
  let distance = 0
  for (let i = 0; i < 6; i++) {
    const lift = 1.335 + i * 0.415
    distance += (i === 0 || i === 5 ? 0.1 : 0.2) * ease((t - lift) / 0.36)
  }
  return distance
}

// Repeat only an authored left/right pair with matching foot contacts.
// Absolute time keeps pauses, resizes and dropped frames deterministic.
function strideTime(t, start, period, cycles) {
  const repeats = Math.min(cycles, Math.max(0, Math.floor((t - start) / period)))
  return t - repeats * period
}

function inspect(s, size) {
  const { time, floor, w, stop, model } = s
  // Window has a short inward shuffle between two distinct walks. Let
  // him stop, turn and inspect the garland before stepping closer.
  const t = 0.72 + time * 0.842
  const exit = clamp((t - 7.41) / 3.2)
  const pose = t < 7.41 ? t : strideTime(7.41 + exit * (3.2 + 1.84), 8.79, 0.92, 2)
  const pause = Math.min(stop, Math.max(w * 0.16, size * 0.85))
  const approach = ease((t - 0.72) / 2.29)
  const closer =
    0.2 * ease((t - 4.38) / 0.41) + 0.46 * ease((t - 4.84) / 0.41) + 0.34 * ease((t - 5.3) / 0.41)
  const depart = clamp((exit - 0.06) / 0.94)
  const step = Math.min(size * 0.29, w * 0.093)
  const x = mix(-size * 0.24, pause, approach) + step * closer
  // Continue towards the tree. On wide displays the far bank hides him
  // behind the fir instead of making him skate across the entire screen.
  const cross = w <= size * 2.6
  const end = cross ? w + size * 0.23 : w * 0.5
  const progress = depart * (0.72 + 0.28 * depart)
  const height = size * (1 - (cross ? 0 : 0.21) * progress)
  const y = floor - (cross ? 0 : 0.18) * size * progress
  const opacity = cross ? 1 : 1 - ease((depart - 0.79) / 0.195)
  model(
    mix(x, end, progress),
    y - height * 0.43,
    height,
    pose,
    0.18 * arc((t - 2.7) / 4.7),
    0,
    0,
    opacity,
  )
  s.cue('wave', 0.36)
}

function keeper(s) {
  const { id, time, w, h, floor, stop, model, duration } = s
  const size = Math.min(290, h * 0.52, w * 0.46)
  if (id === 'keeper-window') return inspect(s, size)
  const tea = id === 'keeper-tea'
  const turn = tea ? 11.38 : 8.38
  // Trim the still frames originally spent waiting behind a door. Keep
  // the complete pouring, swallowing, waving and three-step pivot.
  const cycles = w > size * 3.2 ? 1 : 0
  const pair = 0.83 * cycles
  const entering = time < 3.82
  const raw = entering
    ? mix(1.33, 3.82 + pair, time / 3.82)
    : ((time - turn) * (3.81 + pair)) / (duration / 1000 - turn)
  const phase = strideTime(raw, entering ? 1.72 : 2.13, 0.83, cycles)
  const progress = (stride(phase) + ((raw - phase) * 0.4) / 0.83) / (1 + 0.4 * cycles)
  const t = entering ? phase : time < turn ? time : turn + phase
  const walk = entering ? progress : 1 - progress
  const tall = size * (0.81 + 0.19 * walk)
  const x = mix(-size * 0.23, stop, walk)
  const y = floor - size * 0.155 * (1 - walk) - tall * 0.43
  const toward = 1.43 * (1 - ease((time - 2.63) / 1.14)) + 1.45 * ease((t - turn - 0.9) / 1.18)
  model(x, y, tall, t, toward)
  s.cue(tea ? 'warm' : 'bells', tea ? 0.39 : 0.357)
}

function georgy(s) {
  const { id, p, time, w, h, stop, prop, model } = s
  const toast = id === 'georgy-toast'
  const lookout = id === 'georgy-look'
  const tall = Math.min(340, w * 0.54, h * (lookout ? 0.55 : 0.62))
  const arrive = ease(p / 0.235)
  const leave = ease((p - 0.744) / 0.256)
  const distance = arrive - leave
  const seat = Math.max(stop, tall * 0.43)
  const x = mix(mix(-tall * 0.48, seat, arrive), w + tall * 0.49, leave)
  // Soft braking on arrival and a small rise into the toast. Feet
  // and cloud share the same centre of mass, including in fallback.
  const settle = arc((p - 0.18) / 0.12)
  const salute = toast ? arc((time - 2.1) / 3.75) : 0
  const size = tall * (0.69 + 0.31 * distance + 0.045 * salute)
  const y =
    mix(h * 0.295, h * (lookout ? 0.578 : 0.527), distance) +
    size * (0.013 * Math.sin(time * 2.35) + 0.035 * settle - 0.021 * salute)
  const tilt = 0.025 * Math.cos(time * 2.35) + 0.055 * arc((p - 0.77) / 0.22) - 0.035 * arc(p / 0.21)
  const turn = 0.08 * distance + 0.026 * Math.sin(time * 1.6) - 0.18 * salute
  const rock = tilt * 0.48
  prop('ride', 'cloud', x, y + size * 0.562, size * 0.705, (tilt * 180) / Math.PI)
  if (toast) {
    model(x, y, size, time - 1.96, turn, 0.03 * salute, -rock)
    s.cue('warm', 0.448)
  } else if (lookout) {
    const fly = (p - 0.206) / 0.52
    for (let i = 0; i < 5; i++) {
      const q = fly - 0.029 * i
      const shine = ease(q / 0.13) * ease((1 - q) / 0.16)
      prop(
        'comet' + i,
        'top-gold',
        mix(-size * 0.2, w + size * 0.2, q),
        h * (0.258 - 0.153 * arc(q)),
        size * (0.32 - i * 0.052),
        285 * q,
        shine * (1 - i * 0.17),
      )
    }
    const glance = clamp((fly - 0.008) / 0.88)
    model(
      x,
      y,
      size,
      glance * 2.12,
      turn - 0.19 * arc(glance * 2) + 0.18 * arc(glance * 2 - 1),
      -0.085 * arc(glance),
      -rock,
    )
    s.cue('star', 0.46)
  } else {
    model(x, y, size, time - 1.95, turn, 0, -rock)
    for (let i = 0; i < 3; i++) {
      const q = (p - 0.314 - 0.073 * i) / 0.32
      const dx = size * (0.246 + 0.121 * Math.sin(q * 4 + i))
      prop(
        'thanks' + i,
        'heart-toy',
        x + dx,
        y + size * (0.02 - 0.62 * q),
        size * (0.19 + 0.014 * i),
        20 * Math.sin(q * 5),
        arc(q),
      )
    }
    s.cue('wave', 0.352)
  }
}

export function playVisitors(s) {
  if (s.actor === 'keeper') keeper(s)
  else georgy(s)
}
