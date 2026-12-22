import { arc, clamp, ease, mix } from './math.js'

export const sky = {
  'santa-gift': ['gift'],
  'santa-bells': ['bell'],
  'santa-star': ['top-gold'],
  'flamingo-glide': [],
  'flamingo-dive': ['heart-toy'],
  'flamingo-santa': ['santa'],
  'airmail-letter': ['mail'],
  'airmail-loop': [],
}

const tau = Math.PI * 2
const degrees = 360 / tau
// Fly faster through the occluded middle of the stage, lingering in each opening.
const pass = (p) => p + (0.26 * Math.sin(2 * tau * p)) / (2 * tau)
const hill = (t) => Math.exp(-t * t)

function sleigh(s, x, y, width, tilt) {
  const beat = (s.time * 1.35) % 1
  const pose = Math.round(beat * 5)
  s.sprite('sleigh', 'santa', pose, x, y + width * 0.01 * Math.cos(tau * beat), width, tilt)
}

// On tall phones the lowest boughs can reach into the landing zone.
const landing = ({ w, h, stop, sideControls }) =>
  sideControls ? stop : Math.min(stop, Math.max(0.073 * w, 0.5 * w - 0.43 * h))

// Support points measured at the visible corners, lid and bow. The
// letter uses the long side of its 284 x 227 image as object-fit scale.
// Its wax ribbons touch down before the corners of the envelope.
const parcels = {
  gift: [
    314,
    314,
    [
      [164, 306],
      [115, 295],
      [43, 270],
      [21, 180],
      [22, 133],
      [49, 70],
      [80, 39],
      [99, 34],
      [220, 32],
      [244, 40],
      [275, 88],
      [291, 128],
      [285, 170],
      [270, 255],
      [210, 291],
    ],
  ],
  box: [
    418,
    418,
    [
      [210, 390],
      [136, 369],
      [60, 335],
      [34, 194],
      [37, 147],
      [70, 64],
      [104, 23],
      [130, 14],
      [290, 13],
      [316, 26],
      [350, 69],
      [377, 144],
      [374, 194],
      [354, 333],
      [286, 367],
    ],
  ],
  mail: [
    284,
    227,
    [
      [160, 226],
      [194, 221],
      [274, 184],
      [284, 173],
      [260, 8],
      [248, 0],
      [15, 25],
      [1, 39],
      [20, 205],
      [30, 213],
      [106, 224],
    ],
  ],
}

export function parcel(s, key, art, x, y, width, angle, opacity = 1, pressure = opacity) {
  const [w, h, points] = parcels[art]
  const rad = angle / degrees
  const sin = Math.sin(rad)
  const cos = Math.cos(rad)
  const projected = points.map(([u, v]) => [
    ((u - w / 2) * cos - (v - h / 2) * sin) / w,
    ((u - w / 2) * sin + (v - h / 2) * cos) / w,
  ])
  const bottom = Math.max(...projected.map((point) => point[1]))
  // Transfer the load continuously between corners as the parcel tumbles.
  let mass = 0,
    center = 0,
    spread = 0
  for (const [dx, dy] of projected) {
    const load = ease(1 - (bottom - dy) / 0.05)
    mass += load
    center += load * dx
    spread += load * dx * dx
  }
  center /= mass
  const span =
    (art === 'mail' ? 0.12 : 0.19) + 2.2 * Math.sqrt(Math.max(0, spread / mass - center * center))
  // Keep the flight centre intact. During the last half-width of travel
  // match the nominal ground clearance to the currently lowest corner.
  const base = art === 'mail' ? 0.4 : art === 'box' ? 0.43 : 0.47
  const gap = Math.max(0, s.floor - y - width * base)
  const lift = gap + width * (base - bottom) * ease(gap / (0.5 * width))
  s.ground?.(key, x + width * center, s.floor, width * span, lift, pressure, x)
  s.prop(key, art, x, s.floor - width * bottom - lift, width, angle, opacity)
}

function delivery(s, release, x, y, paper) {
  const { p, size, floor } = s
  const stop = landing(s)
  const width = Math.min((s.groundSize ?? size) * (paper ? 0.4 : 0.46), stop * 1.04)
  const drop = paper ? 0.385 : 0.165
  const t = clamp((p - release) / drop)
  const after = p - release - drop
  const opacity = ease((p - release) / 0.018) * ease((0.97 - p) / 0.11)
  const key = paper ? 'envelope' : 'box'
  let angle, lift, center
  if (paper) {
    // Air drag bends the flight into two decreasing swings. The bottom
    // corner touches first, then the paper settles flat on the snow.
    const sway = Math.min(0.38 * size, 0.32 * stop)
    center = mix(x, stop, ease(t)) + sway * Math.sin(2 * tau * t) * (1 - t * t)
    angle = 6 + 33 * Math.cos(2 * tau * t) * (1 - ease((t - 0.75) / 0.25))
    lift = (floor - y - 0.4 * width) * (1 - t + 0.36 * t * (1 - t))
  } else {
    // One tumble, then carry residual horizontal speed through two impacts.
    // A rebound of duration d has height g*d²/8 at its apex.
    const first = 0.089
    const second = 0.037
    const rebound = (d, u) => ((0.5 * d) / drop) ** 2 * arc(u / d)
    const bounce = rebound(first, after) + rebound(second, after - first)
    const slide = first + second
    const skid = ((stop - x) * slide) / (2 * drop + slide)
    center = mix(x, stop - skid, t) + skid * (1 - (1 - clamp(after / slide)) ** 2)
    lift = (floor - y - 0.47 * width) * (1 - t * t + bounce)
    angle = -360 * (1 - t) + bounce * 170
  }
  parcel(
    s,
    key,
    paper ? 'mail' : 'gift',
    center,
    floor - width * (paper ? 0.4 : 0.47) - lift,
    width,
    angle,
    opacity,
  )
  s.cue('warm', release + drop)
}

function flight(s) {
  const { p, id, prop, cue, w, h, size, time } = s
  const width = Math.min(size * 2.08, w * 0.34, h * 0.44)
  const run = w + width * 1.1
  const at = (t) => run * t - width * 0.55
  const bells = id === 'santa-bells'
  const stars = id === 'santa-star'
  const height = (t) => {
    const u = at(t) / w
    if (bells) return h * (0.26 + Math.min(0.093, (0.066 * w) / h) * Math.sin(1.65 * tau * u - 0.7))
    if (stars) return h * (0.18 + (0.128 * (1 - Math.cos(tau * (u - 0.5)))) / 2)
    return h * (0.21 + 0.135 * hill((u - 0.22) / 0.17) + 0.058 * hill((u - 0.85) / 0.14))
  }
  const t = pass(p)
  if (!bells && !stars) {
    // Start behind the sack and emerge below the runner before turning.
    const stop = landing(s)
    const start = stop - Math.min(0.4 * size, stop * 0.32) + 0.32 * width
    const release = (start + 0.55 * width) / run
    delivery(s, release, start - 0.32 * width, height(release) + 0.066 * width, false)
  } else {
    // Sample the wake by distance. The last ornament clears the frame
    // continuously even when a short screen cannot fit the full train.
    const count = bells ? 3 : 6
    for (let i = 0; i < count; i++) {
      const lag = (0.57 + i * (bells ? 0.206 : 0.167)) * width
      const u = t - lag / run
      const beat = time * (bells ? 7 : 4) - i * 1.24
      const ring = Math.sin(beat)
      const length = width * (0.116 + 0.018 * i)
      const swing = 0.56 * ring
      const fade = ease((1 - p) / 0.094)
      if (bells) {
        prop(
          'chime' + i,
          'bell',
          at(u) - length * Math.sin(swing) * 0.44,
          height(u) + length * Math.cos(swing),
          width * 0.155,
          degrees * swing,
          fade,
        )
      } else {
        const k = 1 - i * 0.126
        prop(
          'star' + i,
          'top-gold',
          at(u),
          height(u) + width * (0.046 * ring + (0.088 * i) / count),
          width * 0.167 * k,
          32 * i - 58 * time,
          k * fade * (0.88 + 0.12 * Math.cos(beat)),
        )
      }
    }
    cue(bells ? 'bells' : 'star', bells ? 0.48 : 0.5)
  }
  const phase = bells || stars ? t : p
  const slope = (height(phase + 0.001) - height(phase - 0.001)) / (0.002 * run)
  sleigh(s, at(phase), height(phase), width, -2 + 13 * Math.tanh(2.6 * slope))
}

function dive(s, width) {
  const { p, w, h, time, size } = s
  const run = w + 1.12 * width
  const reach = 0.437 * width
  const hook = Math.max(s.stop, 0.22 * w)
  const catchAt = (hook - reach + 0.56 * width) / run
  const delta = p - catchAt
  const depth = Math.min(0.315 * h, 0.21 * w)
  const dip = depth * hill(delta / 0.128)
  const bottom = 0.213 * h + depth
  const x = p * run - 0.56 * width
  const y = 0.213 * h + dip
  const roll = 0.68 * Math.tanh((2 * delta * dip) / (0.128 ** 2 * run))
  const bill = s.model(x, y, width, time, 0.12 * Math.sin(p * 9), 0, roll)
  // The eight pre-rendered wing poses have different bill heights.
  const frame = Math.floor((time * 19) / 2) % 8
  const down = ([120, 124, 128, 130, 130, 127, 123, 122][frame] - 113) / 224
  const tipX = x + width * (bill?.x ?? 0.438 * Math.cos(roll) + down * Math.sin(roll))
  const tipY = y + width * (bill?.y ?? down * Math.cos(roll) - 0.438 * Math.sin(roll))
  const heart = Math.min(size * 0.31, width * 0.34)
  const elapsed = (delta * s.duration) / 1000
  // Catch a falling ornament by its eye, then let its weight swing below the bill.
  const lock = ease(1 + elapsed / 0.14)
  const eyeX = mix(hook - 0.32 * size * elapsed, tipX, lock)
  const eyeY = mix(bottom + 0.056 * width + 0.18 * h * elapsed, tipY, lock)
  const swing =
    0.76 * Math.sin(9 * elapsed) * Math.exp(-1.6 * Math.abs(elapsed)) * lock + 0.11 * Math.sin(7 * time)
  s.prop(
    'heart',
    'heart-toy',
    eyeX - 0.41 * heart * Math.sin(swing),
    eyeY + 0.41 * heart * Math.cos(swing),
    heart,
    swing * degrees,
    ease(1 + elapsed / 1.53),
  )
  s.cue('warm', catchAt)
}

function bird(s) {
  const { p, w, h, time, id, size } = s
  const width = Math.min(size * 1.34, w * 0.246, h * 0.345)
  if (id === 'flamingo-dive') return dive(s, width)
  if (id === 'flamingo-santa') {
    const train = Math.min(size * 2.1, w * 0.335, h * 0.45)
    const scout = train * 0.44
    const gap = train * 0.43
    const run = w + gap + 0.56 * (scout + train)
    const x = pass(p) * run - 0.56 * scout
    const wave = (u) => tau * ((1.29 * u) / w - 0.1)
    const turn = wave(x)
    const follow = turn - 0.32
    const band = 0.27 * h
    const waveHeight = Math.min(0.055 * h, 0.21 * train)
    sleigh(
      s,
      x - gap,
      band + 0.26 * train + waveHeight * Math.sin(follow),
      train,
      8 * Math.cos(follow) - 2,
    )
    s.model(
      x,
      band - 0.26 * train + waveHeight * Math.sin(turn),
      scout,
      time,
      0.24 * Math.sin(turn),
      0.18 * Math.sin(turn),
      -0.24 * Math.cos(turn),
    )
    s.cue('wave', 0.44)
    return
  }
  const u = pass(p)
  const turn = tau * (1.48 * u - 0.16)
  const bank = Math.sin(turn)
  const span = width * (0.76 + 0.24 * arc(p))
  s.model(
    mix(-0.56 * width, w + 0.56 * width, u),
    0.27 * h + Math.min(0.11 * h, 0.093 * w) * bank,
    span,
    time,
    0.42 * bank,
    0.25 * Math.cos(turn),
    -0.34 * Math.cos(turn),
  )
  s.cue('wave', 0.46)
}

function plane(s) {
  const { id, w, h, p, time, size, model } = s
  const width = Math.min(size * 1.54, w * 0.274, h * 0.37)
  if (id === 'airmail-letter') {
    const run = w + 1.12 * width
    const hatch = Math.max(0.14 * w, s.stop - 0.08 * width)
    const release = (hatch + 0.56 * width) / run
    const phase = (t) => tau * (t - release)
    const y = (t) => h * (0.256 + 0.086 * Math.cos(phase(t)))
    delivery(s, release, hatch, y(release) + 0.104 * width, true)
    model(
      p * run - 0.56 * width,
      y(p),
      width,
      time * 0.76,
      0,
      0.2 * Math.sin(11 * p),
      0.26 * Math.sin(phase(p)),
    )
    return
  }
  // Inscribe the entire loop beside the crown, including the propeller.
  const cx = Math.max(0.206 * w, s.stop)
  const radius = Math.min(0.115 * w, 0.19 * h)
  const span = Math.min(width, 1.56 * radius)
  const length = w + 1.2 * span + tau * radius
  const dist = p * length - 0.6 * span - cx
  const phase = clamp(dist / (radius * tau)) * tau
  const theta = phase + 0.145 * Math.sin(phase) * (1 - Math.cos(phase))
  const exit = clamp((dist - radius * tau) / (0.5 * w - cx))
  const base = h * 0.205 + radius * 2
  const climb = base - h * 0.211
  const x = cx + Math.min(dist, 0) + Math.max(dist - radius * tau, 0) + radius * Math.sin(theta)
  const y = base + radius * (Math.cos(theta) - 1) - climb * ease(exit)
  const pitch = Math.atan2(6 * climb * exit * (1 - exit), 0.5 * w - cx)
  model(
    x,
    y,
    span * (0.86 + 0.14 * arc(p)),
    time * 0.73,
    0.18 * Math.sin(theta),
    0.15 * Math.sin(theta),
    theta + pitch,
  )
  s.cue('frost', (cx + 0.6 * span + Math.PI * radius) / length)
}

export function playSky(s) {
  if (s.actor === 'santa') flight(s)
  else if (s.actor === 'flamingo') bird(s)
  else plane(s)
}
