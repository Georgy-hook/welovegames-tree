import { arc, clamp, ease, mix } from './math.js'
import { parcel } from './sky.js'

export const forest = {
  'rabbit-hurdles': ['packed-snow'],
  'rabbit-leaf': ['leaf'],
  'elf-juggle': ['toy1', 'toy2', 'toy3'],
  'elf-mail': ['mail'],
  'elf-gifts': ['gift', 'box'],
  'penguin-bells': ['bell'],
  'penguin-race': ['rabbit'],
  'penguin-avalanche': ['packed-snow'],
  'fox-star': ['top-gold'],
  'fox-hide': ['snow-friend'],
  'fox-lantern': ['top-gold'],
}

const turn = Math.PI * 2
const cycle = (n) => n - Math.floor(n)
const beat = (p, start, end) => clamp((p - start) / (end - start))
const fade = (p) => ease(p / 0.075) * ease((1 - p) / 0.075)

// Visible sole spans in the bottom six pixels of each 320px pose.
// Keep a gap between widely separated boots; the trailing boot may lift
// clear of the snow while the leading one still carries the weight.
const soles = {
  elf: [
    [
      [66, 98, 300],
      [225, 244, 299],
    ],
    [[136, 193, 300]],
    [[198, 236, 300]],
    [[120, 156, 300]],
  ],
  fox: [
    [
      [101, 141, 298],
      [204, 229, 300],
    ],
    [[134, 208, 300]],
    [
      [99, 138, 298],
      [202, 226, 300],
    ],
    [[128, 181, 300]],
  ],
  penguin: [
    [
      [116, 202, 300],
      [25, 40, 290],
    ],
    [[111, 194, 300]],
    [[98, 206, 300]],
    [[120, 189, 300]],
  ],
  rabbit: [[[109, 221, 300]], [[100, 147, 300]], [[39, 65, 300]], [[122, 207, 301]]],
}

function pose(s, key, actor, frame, x, width, angle, lift = 0, ground = s.floor, face = 1) {
  const rad = (angle * turn) / 360
  const sin = Math.sin(rad),
    cos = Math.cos(rad)
  const scale = width / 320
  const supports = soles[actor][frame].map(([left, right, bottom]) => {
    const half = (right - left) / 2
    const u = face * (left + half - 160)
    const v = bottom - 160
    // A rounded sole bears more weight at the toe as the foot rolls.
    const roll = clamp(Math.abs(sin) * 4)
    return {
      x: (u + Math.sign(sin) * half * roll) * cos - v * sin,
      y: u * sin + v * cos + half * Math.abs(sin) * roll * 0.5,
      width: 2 * half * scale * (1 - 0.38 * roll),
    }
  })
  const low = Math.max(...supports.map((foot) => foot.y))
  const cx = x + scale * 140 * sin
  const cy = ground - lift - scale * low
  // Use the loaded foot as the track origin. A separate footprint for the
  // light foot stays attached to this sprite even on the sloping banks.
  if (supports[1]?.y > supports[0].y) supports.reverse()
  supports.forEach((foot, i) => {
    s.ground?.(
      i ? key + '-other' : key,
      cx + scale * foot.x,
      ground,
      foot.width,
      lift + scale * (low - foot.y),
      1,
      cx,
    )
  })
  s.sprite(key, actor, frame, cx, cy, width, angle, 1, face)
  // Attachment points in the source image, including pitch around the foot.
  return (u, v) => {
    const dx = (face * (u - 160)) / 320,
      dy = (v - 160) / 320
    return [cx + width * (dx * cos - dy * sin), cy + width * (dx * sin + dy * cos)]
  }
}

function cross(s, mark, pause, depart) {
  const t = beat(s.p, 0, pause),
    u = beat(s.p, depart, 1)
  // Brake only in the final part of the approach. Spend less of the exit
  // hidden by the tree, and give the last few strides room to slow down.
  const arrive = t * (1 + t - t * t)
  const exit = 0.35 * u * u * (2 - u) + 0.65 * ease(beat(u, 0.06, 0.85))
  return mix(mix(-0.55 * s.size, mark, arrive), s.w + 0.65 * s.size, exit)
}

function walk(
  s,
  x,
  mark,
  lean = 0,
  face = 1,
  width = s.size,
  ground = s.floor,
  stride = Math.max(width * (s.actor === 'elf' ? 0.9 : 0.69), s.w / 18),
) {
  const step = cycle((face * (x - mark)) / stride + 0.375)
  const frame = Math.floor(4 * step)
  // Both passing frames are planted. Let the leg extension carry the
  // shoulders instead of vertically translating the feet off the snow.
  const rock = 2.7 * Math.sin(turn * 2 * (step - 0.375))
  return pose(s, 'hero', s.actor, frame, x, width, lean + face * rock, 0, ground, face)
}

function hop(s, x, t, height, width = s.size, ground = s.floor, lean = 0) {
  const air = beat(t, 0.055, 0.93)
  const frame = t < 0.055 ? 0 : t < 0.3 ? 1 : t < 0.78 ? 2 : 3
  const pitch =
    lean +
    (air - 0.5) * 27 * Math.sin(Math.PI * air) +
    4 * arc(beat(t, 0.93, 1)) -
    3 * arc(beat(t, 0, 0.055))
  return pose(s, 'bunny', 'rabbit', frame, x, width, pitch, width * height * arc(air), ground)
}

// In portrait the two clearings are separated by a broad area of foliage.
// Speed up the hidden transit. Drive the cues from the same clock as the props.
function track(s) {
  const hidden = clamp((0.235 - s.stop / s.w) / 0.145)
  return mix(s.p, ease(beat(s.p, 0.36, 0.64)), 0.36 * hidden)
}

// The packed snow has a flattened shoulder and one raised ridge. They
// come round once per turn, shifting the centre without lifting the snow.
export function packedSnow(s, key, x, d, angle, opacity = 1) {
  const phase = cycle(angle / 360) * 360
  const ridge = ease(1 - Math.abs(phase - 162) / 22)
  const shoulder = ease(1 - Math.abs(phase - 232) / 54)
  const radius = 0.48 + 0.016 * ridge - 0.029 * shoulder
  s.ground?.(key, x, s.floor, d * (0.32 - 0.14 * ridge), 0, opacity)
  s.prop(key, 'packed-snow', x, s.floor - d * radius, d, angle, opacity)
}

function hurdles(s) {
  const { w, size, stop } = s
  const p = track(s)
  // Two fixed obstacles in the clearings. Include the same run-up and
  // landing distance at each end, even on a very narrow track.
  const stride = Math.min(1.75 * size, (w - 2 * stop) / 2)
  const start = stop - stride / 2
  const end = w - start
  const extra = Math.max(1, Math.round((start / size + 0.6) / 1.3))
  const entry = Math.max(0.045, Math.min(0.275, (start + size * 0.6) / (w + size * 1.2)))
  const run = beat(p, entry, 1 - entry)
  const middle = Math.max(1, Math.round((end - start) / stride) - 2)
  const steps = middle + 2
  const lane = run * steps
  const x =
    lane < 1
      ? start + stride * lane
      : lane > steps - 1
        ? end - stride * (steps - lane)
        : mix(start + stride, end - stride, (lane - 1) / middle)
  for (const [i, at] of [stop, w - stop].entries()) {
    const d = size * (i ? 0.37 : 0.26)
    const kick = beat((x - at) / size, 0.22, 0.85)
    const nudge = 0.15 * d * ease(kick)
    packedSnow(s, 'drift' + i, at + nudge, d, 17 * ease(kick), fade(p))
  }
  if (p < entry) hop(s, mix(-size * 0.6, start, p / entry), cycle((extra * p) / entry), 0.29)
  else if (p > 1 - entry) {
    const exit = beat(p, 1 - entry, 1)
    hop(s, mix(end, w + size * 0.6, exit), cycle(extra * exit), 0.29)
  } else hop(s, x, cycle(lane), lane < 1 ? 0.68 : lane >= steps - 1 ? 0.89 : 0.36)
  if (lane >= 0.5) s.cue('frost', 0)
}

function leaf(s) {
  const { p, stop, size, floor } = s
  const mark = stop - 0.12 * size
  const arrive = beat(p, 0, 0.31)
  const run = beat(p, 0.63, 1)
  const launch = beat(p, 0.49, 0.63)
  const x = mix(mix(-0.58 * size, mark, arrive), s.w + 0.6 * size, run)
  const hops = Math.max(1, Math.round((mark / size + 0.58) / 1.3))
  const recoil = -8 * arc(beat(p, 0.44, 0.49))
  if (p < 0.31) hop(s, x, cycle(arrive * hops), 0.34)
  else if (p >= 0.63) hop(s, x, cycle(run * Math.max(3, Math.round((s.w - mark) / size / 1.26))), 0.39)
  else hop(s, x, launch, 0.42, size, floor, recoil)
  // The stem rests on pixel (264,194) of the seated rabbit's nose.
  const fall = beat(p, 0.01, 0.42),
    wind = beat(p, 0.49, 1)
  const flutter = Math.sin(turn * fall * 2) * (1 - fall)
  const sneeze = beat(wind, 0, 0.3)
  const lift = arc(sneeze)
  const lx =
    mix(mark + 0.438 * size, s.w + 0.6 * size, wind * wind) +
    size * (0.52 * flutter + 0.47 * ease(sneeze) + (0.055 * recoil) / 8)
  const ly =
    mix(floor - 2.23 * size, floor - 0.45 * size, ease(fall)) -
    size * (0.18 * flutter + 0.96 * ease(sneeze) + 0.38 * lift + 0.14 * Math.sin(turn * wind * 2))
  s.prop(
    'leaf',
    'leaf',
    lx,
    ly,
    0.265 * size,
    60 * flutter + 360 * ease(sneeze) + 26 * Math.sin(turn * wind * 3),
    ease(p / 0.07),
  )
  s.cue('wave', 0.49)
}

function juggle(s) {
  const { p, size, stop } = s
  const mark = stop - 0.16 * size
  const x = cross(s, mark, 0.205, 0.696)
  const toss = beat(p, 0.22, 0.69) * 3
  const catchBeat = cycle(toss * 3)
  const lean = 4 * arc(beat(catchBeat, 0, 0.52)) - 2.8 * arc(beat(catchBeat, 0.52, 1))
  const point = walk(s, x, mark, lean)
  const [bx, by] = point(253, 114)
  // Stagger the throws by a third of a flight. A rising toy passes
  // outside a falling one. Each catches on the bow before its next throw.
  forest[s.id].forEach((art, i) => {
    const time = toss - i / 3
    if (time <= 0 || time >= 2) return
    const flight = cycle(time)
    const air = beat(flight, 0.045, 0.93)
    const up = arc(air)
    const visible = ease(time * 9) * ease((2 - time) * 9)
    s.prop(
      'toss' + i,
      art,
      mix(bx, mark + 0.386 * size, up) + size * 0.21 * Math.sin(turn * air),
      mix(by, s.floor - size * (1.55 + i * 0.145), up) - 0.091 * size,
      size * 0.22,
      360 * air,
      visible,
    )
  })
  // Second ball meets the hand at the end of its first flight.
  s.cue('bells', 0.22 + (0.47 * (1 / 3 + 0.93)) / 3)
}

function mail(s) {
  const { p, size, stop, w, floor } = s
  const mark = stop - 0.19 * size
  const x = cross(s, mark, 0.235, 0.51)
  const catchLean = 6 * arc(beat(p, 0.34, 0.394)) - 3 * arc(beat(p, 0.394, 0.46))
  const [bx, by] = walk(s, x, mark, catchLean)(274, 117)
  const land = beat(p, 0.025, 0.34)
  const fly = beat(p, 0.46, 0.91)
  const curl = Math.sin(turn * land * 1.6) * (1 - land)
  const lx = mix(mix(mark + size * 0.56, bx, ease(land)), w + size, ease(fly)) + size * 0.38 * curl
  const ly =
    mix(mix(floor - 2.2 * size, by - 0.105 * size, land * land), floor - 1.08 * size, fly) -
    size * (0.15 * curl + 0.87 * arc(fly))
  s.prop(
    'letter',
    'mail',
    lx,
    ly,
    0.28 * size,
    -6 + 56 * curl + 360 * ease(fly) + catchLean,
    ease(p / 0.065),
  )
  s.cue('wave', 0.46)
}

function tower(s) {
  const { p, floor, stop, w } = s
  const size = Math.min(s.size, stop * 1.39)
  const mark = stop - size * 0.26
  const stack = mark + 0.684 * size
  const wobble = beat(p, 0.435, 0.565)
  const recoil = arc(beat(p, 0.48, 0.625))
  walk(s, cross(s, mark, 0.215, 0.665), mark, -8 * recoil, 1, size)
  // First compress on impact, then tip the top parcel away. Launch in
  // reverse order so that the base never passes through a falling box.
  let base = floor
  for (let i = 0; i < 3; i++) {
    const key = 'parcel' + i
    const d = size * (0.46 - i * 0.04)
    const at = 0.224 + 0.105 * i
    const drop = beat(p, at - 0.18, at)
    const settle = beat(p, at, at + 0.08)
    const roll = beat(p, 0.626 - i * 0.057, 0.856 - i * 0.057)
    const fall = beat(roll, 0, 0.32)
    const hop = beat(roll, 0.32, 0.49)
    const tilt = i * Math.sin(turn * wobble) * arc(wobble)
    const bottom = d * (i === 1 ? 0.43 : 0.47)
    const x = mix(stack, w + size, roll) + size * 0.046 * tilt
    const rest = base - bottom
    const y =
      mix(-d, mix(rest, floor - bottom, fall * fall), drop * drop) -
      size * (0.07 * arc(settle) + 0.15 * arc(fall) + 0.058 * arc(hop))
    const skid = beat(roll, 0.49, 1)
    const angle = tilt * 7 + 270 * fall + 90 * hop + 6 * Math.sin(skid * turn * 2) * (1 - skid)
    if (drop > 0) parcel(s, key, i === 1 ? 'box' : 'gift', x, y, d, angle, 1, i ? ease(fall) : drop)
    // Allow the next box to seat on the lid, covering only the ribbon.
    base = rest - d * (i === 1 ? 0.325 : 0.263)
  }
  s.cue('bells', 0.224 + 2 * 0.105) // The last parcel lands.
}

function skate(s, x, phase, { ground = s.floor, width = s.size, lean = 0, lift = 0 } = {}) {
  const frame = lift > 0 ? 2 : phase < 0.21 ? 2 : phase < 0.46 ? 0 : phase < 0.76 ? 1 : 3
  pose(s, 'skater', 'penguin', frame, x, width, lean, lift, ground)
}

function bells(s) {
  const { stop, floor, size, w } = s
  const p = track(s)
  const x = mix(-size * 0.63, w + size * 0.63, p)
  const markers =
    stop > size * 1.64
      ? [stop - 0.63 * size, stop + 0.63 * size, w - stop - 0.63 * size, w - stop + 0.63 * size]
      : [stop, w - stop]
  let weave = 0
  function bellsOnLane(front) {
    for (const [i, at] of markers.entries()) {
      const ahead = i % 2 === 0
      if (ahead !== front) continue
      const dx = (x - at) / size
      const ring = beat(dx, -0.07, 1.14)
      const bounce = 0.096 * size * arc(beat(ring, 0.15, 0.52))
      const d = 0.29 * size
      const ground = floor - (front ? 0 : 0.31 * size)
      const key = 'bell' + i
      const angle = 36 * Math.sin(ring * turn * 2) * (1 - ring) ** 2
      // The bell rolls along its curved lip while the clapper stays above it.
      const tilt = Math.sin((angle * turn) / 360)
      const depth = 0.494 + 0.07 * Math.abs(tilt)
      s.ground?.(
        key,
        at + d * (0.008 + 0.11 * tilt),
        ground,
        d * (0.41 - 0.35 * Math.abs(tilt)),
        bounce,
        fade(p),
        at,
      )
      s.prop(key, 'bell', at, ground - depth * d - bounce, d, angle, fade(p))
    }
  }
  for (const [i, at] of markers.entries()) {
    weave += (i % 2 === 0 ? 1 : -1) * ease(1 - Math.abs(x - at) / (0.96 * size))
  }
  bellsOnLane(false)
  skate(s, x, cycle((x - stop) / (1.46 * size)), {
    width: size * (0.92 - 0.075 * weave),
    ground: floor - 0.176 * size * (1 + weave),
    lean: weave * 8,
  })
  bellsOnLane(true)
  if (x >= markers[0]) s.cue('bells', 0)
}

function race(s) {
  const { w, size, stop, floor } = s
  const p = track(s)
  // Offset starts and finishes. Hold the lead until the last clearing.
  // The pass is a leapfrog so both runners can use the same snow line.
  const x = mix(-size * 1.11, w + size * 1.11, p)
  const at = (w - stop + size * 1.11) / (w + size * 2.22)
  const duration = (1.92 * size) / (w + size * 2.22)
  const pass = beat(p, at - duration / 2, at + duration / 2)
  const lead = size * mix(0.57, -0.57, ease(pass))
  const runner = x + lead
  const before = at - duration / 2,
    after = at + duration / 2
  const phase =
    p < before
      ? cycle((p / before) * Math.max(2, Math.round((before * (w / size + 2)) / 1.2)))
      : p > after
        ? beat(p, after, 1)
        : pass
  hop(s, runner, phase, p < before || p > after ? 0.44 : 1.28, size * 0.8, floor - 0.085 * size)
  skate(s, x - lead, cycle((x - lead) / size / 1.48), {
    lean: 8 * arc(pass) + 3 * Math.sin((turn * x) / size / 1.48),
  })
  if (p >= at) s.cue('frost', 0)
}

function avalanche(s) {
  const { size, stop, w } = s
  const p = track(s)
  const path = w + 1.26 * size
  const x = mix(-size * 0.63, w + 0.63 * size, p)
  // Roll by distance / circumference, integrating while the ball grows.
  const at = (w - stop + 0.63 * size) / path
  const half = Math.min(0.115, (1.03 * size) / path)
  const growth = at - half
  const over = beat(p, growth, at + half)
  const d = size * mix(0.34, 0.81, clamp(p / growth))
  const extra = 2.04 * size * ease(over)
  const bx = x - 1.02 * size + extra
  const turns =
    (path * growth * Math.log(d / (0.34 * size))) / (Math.PI * 0.47 * size) +
    (Math.max(0, p - growth) * path + extra) / (Math.PI * d)
  const lift = size * 1.03 * arc(over)
  skate(s, x, cycle(x / (1.44 * size)), { lift, lean: arc(over) * (-18 + 36 * over) })
  packedSnow(s, 'drift', bx, d, 360 * turns)
  if (p >= at) s.cue('frost', 0)
}

function star(s) {
  const { p, size, stop, floor } = s
  const mark = stop - 0.19 * size
  const x = cross(s, mark, 0.265, 0.61)
  const reach = arc(beat(p, 0.312, 0.462))
  const salute = arc(beat(p, 0.49, 0.59))
  const [lx, ly] =
    p >= 0.265 && p <= 0.61
      ? pose(s, 'hero', 'fox', 1, x, size, -7 * reach + 5 * salute, 0.24 * size * reach)(281, 176)
      : walk(s, x, mark)(281, 176)
  const drop = beat(p, 0, 0.388)
  const rise = beat(p, 0.54, 0.79)
  // Fall onto the lantern, ride it through the landing, then spiral up.
  const swirl = Math.sin(turn * rise) * arc(rise)
  const sx = mix(mix(stop + 0.45 * size, lx, ease(drop)), stop, ease(rise)) + 0.33 * size * swirl
  const sy = mix(mix(-0.23 * size, ly, drop * drop), floor - 2.42 * size, ease(rise))
  s.prop(
    'star',
    'top-gold',
    sx,
    sy,
    size * (0.192 + 0.068 * salute + 0.1 * arc(rise)),
    360 * (drop + rise),
    1 - ease(beat(p, 0.704, 0.79)),
  )
  s.cue('star', 0.72)
}

function hide(s) {
  const { p, size, stop, floor } = s
  const width = Math.min(size, stop * 1.38)
  const fox = width * 0.69
  const approach = ease(p / 0.231) * (1 - ease(beat(p, 0.742, 1)))
  // Hold long enough to make eye contact on each side. The turn happens
  // out of sight, with both boots tucked behind the snowman's broad base.
  const face = p < 0.5 ? 1 : -1
  const peek = (t) => ease((t - 0.265) / 0.092) * ease((0.477 - t) / 0.072)
  const reveal = peek(p) - peek(p - 0.24)
  const travel = Math.min(stop - fox * 0.46, width * 0.424)
  const x = mix(-fox * 0.61, stop, approach) + travel * reveal
  const ground = floor - width * 0.042 * approach
  const lean = 6 * reveal + 1.65 * Math.sin(s.time * 6.8) * Math.abs(reveal)
  // Exactly one short stride out and back, so the fox stops with both
  // boots together even if the screen is resized during the peek.
  walk(s, x, stop, lean, face, fox, ground, approach === 1 ? travel : undefined)
  // Turn about the contact patch (157,314) in the 320px sprite. A small
  // delayed tip away from the fox reveals the lantern beside the scarf.
  const alpha = fade(p)
  const d = 1.23 * width
  const angle = -3.1 * (peek(p - 0.017) - peek(p - 0.257))
  const rad = (angle * turn) / 360
  const cx = stop + (d * (3 * Math.cos(rad) + 154 * Math.sin(rad))) / 320
  const cy = floor + (d * (3 * Math.sin(rad) - 154 * Math.cos(rad))) / 320
  s.ground?.('snowman', stop, floor, 0.39 * d, 0, alpha, cx)
  s.prop('snowman', 'snow-friend', cx, cy, d, angle, alpha)
  s.cue('warm', 0.374)
}

function lantern(s) {
  const { size, stop, w } = s
  const p = track(s)
  const x = mix(-0.67 * size, w + 0.84 * size, p)
  const spacing = Math.min(0.68 * size, 0.52 * stop)
  // Anchor each release to the lantern at the instant of passage. Once
  // airborne the sparks drift behind the walker, clear of the face.
  for (const [i, bank] of [stop, w - stop].entries()) {
    for (let j = -1; j <= 1; j++) {
      const sx = bank + j * spacing
      const age = (x + 0.299 * size - sx) / size
      if (age <= 0) continue
      const lit = beat(age, 0, 0.95)
      const glow = 0.5 + 0.5 * Math.sin(turn * s.time * 1.3 + i + j)
      const sy = s.floor - size * (0.27 + (1 - (1 - lit) ** 3) * (1.02 + 0.14 * j) + 0.063 * lit * glow)
      s.prop(
        'spark' + i + j,
        'top-gold',
        sx + size * (0.45 * arc(lit) + 0.13 * (1 - lit)),
        sy,
        size * (0.141 + 0.071 * arc(lit) + 0.025 * glow),
        360 * ease(lit),
        ease(lit * 6) * (1 - ease(beat(p, 0.924, 1))),
      )
    }
  }
  walk(s, x, stop, 2 * Math.cos((x * turn) / size))
  if (x + 0.299 * size >= stop) s.cue('warm', 0)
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
