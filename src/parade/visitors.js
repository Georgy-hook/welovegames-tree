import { clamp, ease, mix, arc } from './math.js'

export const visitors = {
  'keeper-hello': [],
  'keeper-tea': [],
  'keeper-window': [],
  'georgy-toast': [],
  'georgy-look': ['top-gold'],
  'georgy-nod': ['heart-toy'],
}

// Sparse pre-rendered takes contain no complete walking cycle. Let the
// keeper approach in depth and cut on planted poses. Sole rows are measured
// from the centre of each 224px frame, including the heel lifts in Window.
const soles = {
  Greet: [96, 96, 99, 96, 96, 96, 96, 96, 94, 95, 95, 95],
  Tea: [96, 94, 96, 96, 96, 96, 96, 96, 95, 94, 95, 95],
  Window: [96, 93, 97, 95, 97, 95, 96, 95, 96, 96],
}

function keeperFrames(s, width) {
  const { p, clip, floor, stop, duration } = s
  const rows = soles[clip]
  const windowWalk = clip === 'Window'
  const come = ease(p / (windowWalk ? 0.39 : 0.23))
  const go = ease((p - (windowWalk ? 0.64 : 0.76)) / (windowWalk ? 0.36 : 0.24))
  const depth = 1 - come + go
  const size = width * (1 - 0.18 * depth)
  const feet = floor - width * 0.09 * depth
  const alpha = ease(p / 0.14) * ease((1 - p) / 0.15)
  const x = windowWalk ? stop + size * (0.12 * go - 0.105 * (1 - come)) : stop
  // Hold the feet while he waves twice, using the three poses where
  // only his free arm and face change. Cut back to the original pivot.
  let frame = Math.round(p * (rows.length - 1))
  if (clip === 'Greet' && p >= 0.317 && p < 0.59) {
    frame = 5 - Math.round(Math.cos(((p - 0.317) / 0.273) * Math.PI * 5))
  }
  const row = rows[frame]
  s.model(
    x,
    feet - size * (row / 224),
    size,
    (frame * duration) / (1000 * (rows.length - 1)),
    0,
    0,
    0,
    alpha,
  )
  s.ground?.('model', x, feet, size * 0.31, 0, alpha)
}

function keeper(s) {
  const { id, time, duration, floor, stop, size } = s
  const inspect = id === 'keeper-window'
  const tea = id === 'keeper-tea'
  const width = Math.min(256, size * 1.65, stop * 2.3)
  s.cue(inspect ? 'wave' : tea ? 'warm' : 'bells', inspect ? 0.51 : tea ? 0.39 : 0.357)
  if (s.fallback) return keeperFrames(s, width)

  const end = duration / 1000
  let t,
    x = stop
  if (inspect) {
    // The Window clip already has the shuffle, the turn towards the lights
    // and a second walk. Centre the inspection, allowing for its root offset.
    t = mix(0.73, 11.07, s.p)
    x -= 0.05 * width
  } else {
    // Keep the entire walk continuous. Even when two strides have
    // identical foot contacts, the hand, cane and teapot poses differ.
    const turn = tea ? 11.38 : 8.38
    const actionEnd = end - 4.45
    if (time < 3.2) t = mix(1.33, 3.82, time / 3.2)
    else if (time < actionEnd) t = mix(3.82, turn, (time - 3.2) / (actionEnd - 3.2))
    else t = turn + 3.81 * ((time - actionEnd) / 4.45)
  }
  const alpha = ease(time / 1.3) * ease((end - time) / (inspect ? 2.35 : 1.5))
  const anchor = s.model(x, floor - width * 0.426, width, t, 0, 0, 0, alpha)
  const feet = x + (anchor?.dx ?? 0) * width
  s.ground?.('model', feet, floor, width * (inspect ? 0.29 : 0.32), 0, alpha)
}

function georgy(s) {
  const { id, p, time, floor, stop, prop, model } = s
  const toast = id === 'georgy-toast'
  const lookout = id === 'georgy-look'
  const size = Math.min(294, s.size * 1.87, stop * 2.75, floor * 0.76)
  const x = stop
  const y = floor - size * 0.453
  const alpha = ease(p / 0.135) * ease((1 - p) / 0.16)
  const breath = Math.sin(time * 2.13)
  s.ground?.('model', x - size * 0.01, floor, size * 0.285, 0, alpha)
  if (toast) {
    const t = clamp((p - 0.113) / 0.764)
    const raise = ease(t / 0.34) * ease((1 - t) / 0.29)
    model(x, y, size, t * 4, -0.18 * raise, 0.012 * breath - 0.045 * raise, 0, alpha)
    s.cue('warm', 0.412)
  } else if (lookout) {
    // Keep the head of the comet above the hat. Trail samples follow the
    // exact same parabola, slowing into the apex before falling behind the fir.
    const fly = (p - 0.11) / 0.61
    const span = Math.min(1.48 * size, x + 0.44 * size)
    const trail = (size * 0.134) / (2 * span)
    const glance = clamp((fly - 0.015) / 0.96)
    const turn = 0.28 * arc(glance * 2 - 1) - 0.125 * arc(glance * 2)
    model(x, y, size, glance * 2.12, turn, -0.072 * arc(glance), 0, alpha)
    for (let i = 3; i >= 0; i--) {
      const q = fly - trail * i
      if (q <= 0 || q >= 1) continue
      prop(
        'comet' + i,
        'top-gold',
        mix(x - span, x + span, q),
        floor - size * (0.99 + 0.213 * arc(q)),
        size * (0.147 - i * 0.036),
        215 * q,
        ease(q / 0.12) * ease((1 - q) / 0.17) * (1 - i * 0.22),
      )
    }
    s.cue('star', 0.46)
  } else {
    // Two replies to chat, each with a small delayed recoil at the waist.
    const beat = p < 0.5 ? (p - 0.12) / 0.32 : (p - 0.51) / 0.292
    const bow = arc((beat - 0.06) / 0.67)
    model(x, y, size, clamp(beat) * 1.2, 0.08 * bow, 0.089 * bow + 0.012 * breath, 0, alpha)
    for (let i = 0; i < 2; i++) {
      const q = (p - 0.241 - 0.367 * i) / 0.32
      if (q <= 0 || q >= 1) continue
      prop(
        'thanks' + i,
        'heart-toy',
        x + size * (0.205 + 0.111 * q + 0.036 * Math.sin(q * 6)),
        y - size * (0.04 + 0.59 * q * (1.36 - 0.36 * q)),
        size * (0.13 + 0.023 * i) * ease(q / 0.17),
        15 * Math.sin(q * 7),
        ease((1 - q) / 0.315),
      )
    }
    s.cue('wave', 0.262)
  }
}

export function playVisitors(s) {
  if (s.actor === 'keeper') keeper(s)
  else georgy(s)
}
