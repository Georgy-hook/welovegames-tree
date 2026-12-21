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
function sleigh(s, x, y, width, tilt) {
  // The near-identical airborne extremes get half the exposure on the seam.
  const beat = (s.time * 1.35) % 1
  const pose = Math.min(5, Math.floor(beat * 5 + 0.5))
  s.sprite('sleigh', 'santa', pose, x, y + width * 0.013 * Math.cos(tau * beat), width, tilt)
}

function flight(s) {
  const { p, id, prop, cue, w, h, size } = s
  const width = Math.min(size * 2.15, w * 0.45, h * 0.52)
  const at = (t) => mix(-width * 0.55, w + width * 0.55, t)
  const height = (t) =>
    h * (0.21 + 0.068 * Math.sin(t * tau * 1.6)) + (id === 'santa-bells' ? 0.12 * h * arc(t) : 0)
  const x = at(p),
    y = height(p)
  if (id === 'santa-gift') {
    // Drop from the back of the sleigh, follow a ballistic arc, then bounce twice.
    const release = 0.34
    const fall = clamp((p - release) / 0.24)
    const thrown = at(release) - width * 0.215
    const landing = s.stop + size * 0.1
    const gift = size * 0.49
    const bounce = 0.44 * arc((p - 0.58) / 0.093) + 0.16 * arc((p - 0.673) / 0.065)
    const opacity = ease((p - release) / 0.028) * ease((0.88 - p) / 0.13)
    prop(
      'box',
      'gift',
      mix(thrown, landing, fall),
      mix(height(release) + 0.09 * width, s.floor - gift * 0.44, fall * fall) - bounce * size,
      gift,
      fall * 360 - bounce * 35,
      opacity,
    )
    cue('warm', 0.58)
  } else if (id === 'santa-bells') {
    for (let i = 0; i < 3; i++) {
      const t = p - (i + 1) * 0.056
      prop(
        'chime' + i,
        'bell',
        at(t) - 0.23 * width,
        height(t) + width * 0.15,
        size * 0.32,
        29 * Math.sin(27 * s.time - i),
        ease((1 - p) / 0.11),
      )
    }
    cue('bells', 0.53)
  } else {
    for (let i = 0; i < 6; i++) {
      const t = p - (i + 1) * 0.038
      prop(
        'star' + i,
        'top-gold',
        at(t) - 0.32 * width,
        height(t) + width * 0.05,
        size * (0.3 - i * 0.033),
        -p * 310 + i * 30,
        (0.98 - i * 0.13) * ease((1 - p) / 0.12),
      )
    }
    cue('star', 0.46)
  }
  sleigh(s, x, y, width, -4 + 6 * Math.cos(p * tau * 1.6))
}

function bird(s) {
  const { p, id, w, h, size, time, model } = s
  const width = Math.min(size * 1.85, w * 0.4, h * 0.43)
  if (id === 'flamingo-santa') {
    const t = mix(-width, w + width * 1.98, p)
    const y = h * (0.25 + 0.095 * Math.sin(p * tau))
    sleigh(s, t - width * 1.16, y + 0.085 * h, width * 1.16, -5 * Math.sin(11 * p))
    model(
      t,
      y,
      width * 0.83,
      time,
      0.25 * Math.sin(tau * p),
      0.13 * Math.sin(6 * p),
      -0.18 * Math.cos(tau * p),
    )
    s.cue('wave', 0.44)
    return
  }
  const x = mix(-width * 0.6, w + width * 0.6, p)
  if (id === 'flamingo-dive') {
    const peak = 0.282
    const depth = (t) => Math.exp(-((t - peak) ** 2) / 0.027)
    const y = h * (0.199 + 0.34 * depth(p))
    const roll = 0.45 * Math.sin(Math.max(-Math.PI, Math.min(Math.PI, (p - peak) * 14)))
    const beak = (t) => mix(-width * 0.6, w + width * 0.6, t) + width * 0.37
    const carry = clamp((p - peak) / 0.017)
    s.prop(
      'heart',
      'heart-toy',
      mix(beak(peak), x + width * 0.37 * Math.cos(roll), carry),
      mix(h * 0.539, y, carry) + width * (0.138 - 0.37 * Math.sin(roll)),
      size * 0.27,
      17 * Math.sin(10 * time),
    )
    model(x, y, width, time, 0.12 * Math.sin(p * 9), 0, roll)
    s.cue('warm', peak)
    return
  }
  const bank = Math.sin(p * tau * 1.5)
  model(
    x,
    h * (0.235 - 0.081 * bank),
    width * (0.72 + 0.24 * arc(p)),
    time,
    0.58 * bank,
    0.27 * Math.cos(8 * p),
    0.18 * Math.cos(9 * p),
  )
  s.cue('wave', 0.48)
}

function plane(s) {
  const { id, w, h, p, time, size, model } = s
  const width = Math.min(size * 1.7, w * 0.34, h * 0.39)
  if (id === 'airmail-letter') {
    const x = (t) => mix(-width, w + width, t)
    const y = (t) => h * (0.28 - 0.11 * Math.sin(t * tau))
    const q = clamp((p - 0.32) / 0.4)
    s.prop(
      'envelope',
      'mail',
      x(0.32) + size * (q * 0.58 + Math.sin(4 * Math.PI * q) * 0.48),
      mix(y(0.32), s.floor - size * 0.17, q),
      size * 0.44,
      Math.cos(14 * q) * 32,
      ease((p - 0.32) / 0.028) * ease((0.89 - p) / 0.12),
    )
    model(x(p), y(p), width, time * 0.76, 0, 0.2 * Math.sin(11 * p), 0.18 * Math.cos(tau * p))
    s.cue('warm', 0.71)
    return
  }
  // Match horizontal velocity and tangent at entry and exit of a vertical loop.
  const narrow = w < 1.38 * h
  const cx = narrow ? 0.199 * w : s.stop + 0.042 * w
  const radius = Math.min(0.118 * w, 0.225 * h)
  const length = w + 1.4 * width + tau * radius
  const dist = p * length - 0.7 * width - cx
  const theta = clamp(dist / (radius * tau)) * tau
  const x = cx + Math.min(dist, 0) + Math.max(dist - radius * tau, 0) + radius * Math.sin(theta)
  const y =
    h * (narrow ? 0.245 : 0.4) +
    radius * Math.cos(theta) -
    h * (narrow ? 0.08 : 0.23) * ease((x - cx) / (w * 0.75))
  model(
    x,
    y,
    width * (0.77 + 0.2 * p),
    time * 0.73,
    0.18 * Math.sin(theta),
    0.15 * Math.sin(theta),
    theta + 0.15 * ease((x - cx) / w),
  )
  s.cue('frost', (cx + 0.7 * width + Math.PI * radius) / length)
}

export function playSky(s) {
  if (s.actor === 'santa') flight(s)
  else if (s.actor === 'flamingo') bird(s)
  else plane(s)
}
