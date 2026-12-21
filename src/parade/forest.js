import { arc, clamp, ease, mix } from './math.js'

export const forest = {
  'rabbit-hurdles': ['snowball'],
  'rabbit-leaf': ['leaf'],
  'elf-juggle': ['toy1', 'toy2', 'toy3'],
  'elf-mail': ['mail'],
  'elf-gifts': ['gift', 'box'],
  'penguin-bells': ['bell'],
  'penguin-race': ['rabbit'],
  'penguin-avalanche': ['snowball'],
  'fox-star': ['top-gold'],
  'fox-hide': ['snowman'],
  'fox-lantern': ['top-gold'],
}

const turn = Math.PI * 2
const cycle = (n) => n - Math.floor(n)
const beat = (p, start, end) => clamp((p - start) / (end - start))
const fade = (p) => ease(p / 0.09) * ease((1 - p) / 0.09)
const span = (s, p = s.p) => mix(-s.size, s.w + s.size, p)
// The feet land at pixel 300 of each 320px frame. Keep the point of contact
// fixed even when switching to the rabbit's lower, stretched midair pose.
const feet = 140 / 320

function cross(s, pause, depart) {
  // Enter already at speed, brake at the mark and accelerate out of the shot.
  const approach = clamp(s.p / pause)
  const exit = beat(s.p, depart, 1)
  const arrive = approach * (2 - approach)
  const leave = exit * exit * (2 - exit)
  return mix(mix(-0.65 * s.size, s.stop, arrive), s.w + 0.65 * s.size, leave)
}

// Index the gait by distance, with a ceiling on cadence for very wide stages.
function walk(s, x, { lean = 0, lift = 0, face = 1 } = {}) {
  const { actor, size, floor, sprite } = s
  const stride = Math.max(size * (actor === 'elf' ? 1.32 : 0.91), s.w / (actor === 'elf' ? 7 : 9))
  const step = cycle((face * (x - s.stop)) / stride + 0.375)
  const bob = 0.038 * Math.sin(turn * (step - 0.375)) ** 2
  sprite('hero', actor, Math.floor(step * 4), x, floor - size * (feet + bob + lift), size, lean, 1, face)
}

function hop(s, x, phase, height, size = s.size, ground = s.floor) {
  const air = beat(phase, 0.065, 0.94)
  const pose = phase < 0.075 ? 0 : phase < 0.34 ? 1 : phase < 0.83 ? 2 : 3
  const pitch = (air - 0.5) * 24 * Math.sin(Math.PI * air)
  s.sprite('bunny', 'rabbit', pose, x, ground - size * (feet + height * arc(air)), size, pitch)
}

function hurdles(s) {
  const { w, size, floor, prop, p } = s
  const x = span(s)
  // Place the peaks of the jumps over the snow, even on a narrow phone.
  const count = w > 8 * size ? 6 : 4
  const stride = w / count
  for (let i = 0; i < count; i++) {
    if (count === 6 && (i === 2 || i === 3)) continue
    const at = stride * (i + 0.5)
    const d = size * (i % 2 ? 0.36 : 0.24)
    const rock = arc((x - at) / size)
    prop('drift' + i, 'snowball', at + rock * d * 0.18, floor - d / 2, d, rock * 20, fade(p))
  }
  const jump = Math.floor(x / stride)
  hop(s, x, cycle(x / stride), jump % 2 ? 0.86 : 0.59)
  s.cue('frost', (0.5 * stride + size) / (w + 2 * size))
}

function leaf(s) {
  const { p, stop, size, floor, prop } = s
  const approach = clamp(p / 0.34)
  const launch = beat(p, 0.39, 0.61)
  const run = beat(p, 0.66, 1)
  const x = mix(mix(-size, stop, approach), s.w + size, run)
  if (p < 0.34) hop(s, x, cycle(approach * 2), 0.38)
  else if (p < 0.66) hop(s, x, launch, 0.53)
  else hop(s, x, cycle(run * 5), 0.44)
  // A leaf drifts onto the rabbit's nose. A sneeze sends it back into the wind.
  const fall = beat(p, 0.04, 0.5)
  const sneeze = beat(p, 0.525, 0.68)
  const wind = beat(p, 0.525, 1)
  const sway = Math.sin(fall * turn * 1.6) * (1 - fall)
  const lx = mix(stop + 0.426 * size, s.w + size, wind) + size * (sway + 0.26 * arc(sneeze))
  const ly =
    mix(0.12 * s.h, floor - 0.98 * size, fall) -
    size * (0.72 * arc(sneeze) + 0.23 * Math.sin(wind * turn * 2))
  prop('leaf', 'leaf', lx, ly, 0.32 * size, 75 * sway + 360 * sneeze, ease(p / 0.08))
  s.cue('wave', 0.52)
}

function juggle(s) {
  const { p, size, floor, prop } = s
  const x = cross(s, 0.21, 0.72)
  const toss = beat(p, 0.2, 0.72) * 3
  const bustle = Math.sin(toss * turn * 3)
  walk(s, x, { lean: -7 * bustle, lift: 0.045 * (1 + bustle) })
  // Three offset throws. Each returns to the bow of the parcel in his arms.
  forest[s.id].forEach((art, i) => {
    const flight = cycle(toss - i / 3)
    const visible = ease((toss - i / 3) * 8) * ease((2 + i / 3 - toss) * 8)
    if (!visible) return
    const side = i === 1 ? -1 : 1
    prop(
      'toss' + i,
      art,
      x + size * (0.35 + 0.43 * side * Math.sin(turn * flight) * arc(flight)),
      floor - size * (0.54 + arc(flight) * (1.08 + 0.18 * i)),
      size * 0.26,
      side * 360 * flight,
      visible,
    )
  })
  s.cue('bells', 0.46)
}

function mail(s) {
  const { p, prop, size, floor, w } = s
  const x = cross(s, 0.25, 0.49)
  const caught = arc(beat(p, 0.33, 0.41))
  walk(s, x, { lean: -9 * caught, lift: 0.11 * caught })
  // The headwind flips a sealed letter onto the parcel, then carries it
  // across the tree to the far bank before the courier catches up.
  const land = beat(p, 0, 0.37)
  const fly = beat(p, 0.45, 0.83)
  const carried = x + 0.39 * size
  const lx = mix(mix(-size, carried, ease(land)), w + size, fly)
  const ly = floor - size * (0.61 + 0.78 * (1 - land) + 0.47 * arc(land) + 1.4 * arc(fly) + 0.1 * caught)
  prop('letter', 'mail', lx, ly, 0.29 * size, -9 + 42 * Math.sin(turn * land) + 360 * fly)
  s.cue('wave', 0.62)
}

function tower(s) {
  const { p, prop, size, floor, stop, w } = s
  const stack = stop + 0.66 * size
  const topple = beat(p, 0.425, 0.61)
  const recoil = arc(topple)
  walk(s, cross(s, 0.22, 0.65) - 0.23 * size * recoil, { lean: -11 * recoil })
  for (let i = 0; i < 3; i++) {
    const drop = beat(p, 0.08 + i * 0.105, 0.25 + i * 0.105)
    const bounce = arc(beat(p, 0.25 + i * 0.105, 0.32 + i * 0.105))
    const roll = beat(p, 0.6 - i * 0.035, 0.93 - i * 0.04)
    const fall = beat(roll, 0, 0.25)
    const d = size * (0.48 - i * 0.045)
    const y =
      floor -
      d * 0.47 -
      size *
        (i * 0.36 * (1 - fall * fall) +
          0.12 * bounce +
          0.22 * arc(fall) +
          0.13 * arc(beat(roll, 0.25, 0.45)))
    const wobble = i * Math.sin(3 * Math.PI * topple) * recoil * (1 - fall)
    prop(
      'parcel' + i,
      i === 1 ? 'box' : 'gift',
      mix(stack, w + size, roll) + size * 0.055 * wobble,
      mix(-d, y, drop * drop),
      d,
      8 * wobble + 360 * roll,
    )
  }
  s.cue('bells', 0.535)
}

function skate(s, x, phase, { ground = s.floor, width = s.size, lean = 0, lift = 0 } = {}) {
  const pose = phase < 0.2 ? 0 : phase < 0.52 ? 1 : phase < 0.72 ? 2 : 3
  s.sprite('skater', 'penguin', pose, x, ground - width * feet - lift, width, lean)
}

function bells(s) {
  const { p, prop, size, floor, w } = s
  const x = span(s)
  const count = w > 8 * size ? 6 : 4
  const stride = w / count
  const lane = x / stride
  const weave = Math.sin(Math.PI * lane)
  function markers(front) {
    for (let i = front ? 0 : 1; i < count; i += 2) {
      const offset = lane - i - 0.5
      const ring = beat(offset, 0, 0.83)
      prop(
        'bell' + i,
        'bell',
        stride * (i + 0.5),
        floor - size * ((front ? 0.17 : 0.41) + 0.12 * arc(ring)),
        size * 0.34,
        42 * Math.sin(ring * turn * 2) * (1 - ring),
        fade(p),
      )
    }
  }
  markers(false)
  skate(s, x, cycle(lane), {
    width: size * (0.91 - 0.09 * weave),
    ground: floor - size * 0.15 * (1 + weave),
    lean: weave * 11,
  })
  markers(true)
  s.cue('bells', (0.5 * stride + size) / (w + 2 * size))
}

function race(s) {
  const { p, size, floor } = s
  // Keep the contestants apart behind the trunk. The rabbit takes a lead,
  // then the skater makes a late pass in the open on the opposite side.
  const lead = 0.124 * Math.sin(Math.PI * beat(p, 0.12, 0.82)) ** 2
  const finish = 0.043 * ease(beat(p, 0.68, 0.91))
  const runner = clamp(p + lead - 0.015 * Math.sin(Math.PI * p))
  const skater = clamp(p - lead + finish)
  const x = span(s, runner)
  hop(s, x, cycle(runner * 8), 0.54, size * 0.76, floor - 0.57 * size)
  skate(s, span(s, skater), cycle(skater * 5), { lean: 7 * Math.sin(turn * skater * 5) })
  s.cue('frost', 0.78)
}

function avalanche(s) {
  const { p, prop, size, floor, w } = s
  const x = span(s)
  // Snow accumulates over the first part of the track. Integrating distance /
  // circumference preserves the angle when the ball stops growing and overtakes.
  const path = w + 2 * size
  const growth = 0.6
  const d = size * mix(0.36, 0.88, clamp(p / growth))
  const growingTurns = (path * growth * Math.log(d / (0.36 * size))) / (Math.PI * 0.52 * size)
  const over = beat(p, growth, 0.78)
  const bx = x + size * mix(-1.04, 1.08, ease(over))
  const lift = size * 1.09 * arc(over)
  skate(s, x, over > 0 && over < 1 ? 0.6 : cycle(p * 6), { lift, lean: arc(over) * (-17 + 34 * over) })
  const rollingTurns = (Math.max(0, p - growth) * path + 2.12 * size * ease(over)) / (Math.PI * d)
  prop('drift', 'snowball', bx, floor - d / 2, d, 360 * (growingTurns + rollingTurns))
  s.cue('frost', 0.69)
}

function star(s) {
  const { p, size, prop, floor, w, h } = s
  const x = cross(s, 0.28, 0.62)
  const reach = arc(beat(p, 0.35, 0.51))
  const salute = arc(beat(p, 0.53, 0.67))
  walk(s, x, { lift: 0.32 * reach, lean: -9 * reach + 6 * salute })
  const drop = beat(p, 0, 0.43)
  const rise = beat(p, 0.56, 0.81)
  const lamp = x + 0.365 * size
  const sx = mix(mix(0.78 * w, lamp, drop), 0.5 * w, ease(rise)) + size * 0.1 * arc(rise)
  const sy = mix(mix(-size * 0.3, floor - size * (0.34 + 0.32 * reach), drop * drop), h * 0.09, rise)
  prop(
    'star',
    'top-gold',
    sx,
    sy,
    size * (0.28 + 0.12 * salute),
    360 * (drop + rise),
    1 - ease(beat(p, 0.78, 0.85)),
  )
  s.cue('star', 0.78)
}

function hide(s) {
  const { p, size, stop, prop, floor } = s
  const hiding = ease(p / 0.27) * (1 - ease(beat(p, 0.7, 1)))
  const peek = ease(arc(beat(p, 0.32, 0.49))) - ease(arc(beat(p, 0.51, 0.68)))
  const x = mix(-size, stop, hiding) + size * 0.55 * peek
  walk(s, x, { face: p < 0.5 ? 1 : -1, lean: peek * 10, lift: 0.1 * Math.abs(peek) })
  const look = ease(p / 0.2) * (1 - ease(beat(p, 0.82, 1)))
  prop('snowman', 'snowman', stop, floor + size * (0.68 - 1.19 * look), size * 1.25, -9 * peek, look)
  s.cue('warm', 0.52)
}

function lantern(s) {
  const { p, size, floor, w, prop } = s
  const x = span(s)
  const lights = w > size * 8 ? 7 : 5
  const lane = ((x + 0.34 * size) / w) * lights
  // Each spark starts at the little lamp, then lifts out of the walking lane.
  for (let i = 0; i < lights; i++) {
    const lit = beat(lane - i - 0.5, 0, 0.86)
    if (!lit) continue
    const sx = ((i + 0.5) * w) / lights
    const glow = 0.5 + 0.5 * Math.sin(turn * s.time * 1.8 + i)
    const sy =
      floor - size * (0.32 + ease(lit) * (1.02 + 0.18 * (i % 2)) + 0.18 * arc(lit) + 0.05 * lit * glow)
    prop(
      'spark' + i,
      'top-gold',
      sx,
      sy,
      size * (0.16 + 0.1 * arc(lit) + 0.035 * glow),
      360 * lit,
      ease(lit * 6) * (1 - ease(beat(p, 0.86, 1))),
    )
  }
  // Draw the walker last so a spark never masks the fox’s face.
  walk(s, x, { lean: 4 * Math.cos(lane * turn) })
  s.cue('warm', 0.4)
}

const acts = {
  'rabbit-hurdles': hurdles,
  'rabbit-leaf': leaf,
  'elf-juggle': juggle,
  'elf-mail': mail,
  'elf-gifts': tower,
  'penguin-bells': bells,
  'penguin-race': race,
  'penguin-avalanche': avalanche,
  'fox-star': star,
  'fox-hide': hide,
  'fox-lantern': lantern,
}

export function playForest(stage) {
  acts[stage.id](stage)
}
