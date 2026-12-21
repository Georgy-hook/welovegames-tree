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
  const run = w + width * 1.1
  const at = (t) => run * t - width * 0.55
  const height = (t) =>
    h * (0.21 + 0.068 * Math.sin(t * tau * 1.6)) + (id === 'santa-bells' ? 0.12 * h * arc(t) : 0)
  const x = at(p),
    y = height(p)
  if (id === 'santa-gift') {
    // Drop from the back of the sleigh, follow a ballistic arc, then bounce twice.
    const release = 0.34
    const fall = clamp((p - release) / 0.24)
    const thrown = at(release) - width * 0.215
    // Keep the landing beside the lowest branches even when the tree fills a phone.
    const landing = mix(w * 0.118, s.stop + size * 0.1, ease((w / h - 0.84) / 0.72))
    const gift = size * 0.49
    const bounce = 0.34 * arc((p - 0.58) / 0.093) + 0.12 * arc((p - 0.673) / 0.065)
    const opacity = ease((p - release) / 0.028) * ease((0.88 - p) / 0.13)
    prop(
      'box',
      'gift',
      mix(thrown, landing, ease(fall)) + 0.12 * size * arc(fall),
      mix(height(release) + 0.09 * width, s.floor - gift * 0.44, fall * fall) - bounce * size,
      gift,
      fall * 360 - bounce * 35,
      opacity,
    )
    cue('warm', 0.58)
  } else if (id === 'santa-bells') {
    for (let i = 0; i < 3; i++) {
      const t = p - ((i + 1) * 0.49 * size) / run
      prop(
        'chime' + i,
        'bell',
        at(t) - 0.38 * width,
        height(t) + width * (0.15 + 0.032 * Math.sin(s.time * 6 - i)),
        size * 0.32,
        24 * Math.sin(9 * s.time - i),
        ease((1 - p) / 0.11),
      )
    }
    cue('bells', 0.53)
  } else {
    for (let i = 0; i < 6; i++) {
      const t = p - ((i + 1) * 0.34 * size) / run
      prop(
        'star' + i,
        'top-gold',
        at(t) - 0.415 * width,
        height(t) + width * (0.05 + 0.027 * Math.sin(5 * s.time - i)),
        size * (0.3 - i * 0.033),
        -p * 310 + i * 30,
        (0.98 - i * 0.13) * ease((1 - p) / 0.12),
      )
    }
    cue('star', 0.46)
  }
  const slope = (height(p + 0.005) - height(p - 0.005)) / (0.01 * run)
  sleigh(s, x, y, width, -3 + 10 * Math.tanh(2.5 * slope))
}

function bird(s) {
  const { p, id, w, h, size, time, model } = s
  const width = Math.min(size * 1.85, w * 0.4, h * 0.43)
  const wide = ease((w / h - 0.9) / 0.7)
  if (id === 'flamingo-santa') {
    const t = mix(-width * 0.56, w + width * 1.86, p)
    const y = h * (0.25 + 0.095 * Math.sin(p * tau))
    // The sleigh follows the leader through the same bank a beat later.
    const trail = p - (width * 1.12) / (w + width * 2.42)
    sleigh(
      s,
      t - width * 1.12,
      h * (0.32 + 0.085 * Math.sin(tau * trail)),
      width * 1.16,
      7 * Math.cos(tau * trail),
    )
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
    // Place the pickup in clear sky, allowing for the neck ahead of the body.
    const run = w + 1.2 * width
    const peak = (mix(0.247, 0.3, wide) * w + 0.16 * width) / run
    const depth = mix(0.205, 0.34, wide) * h
    const delta = p - peak
    const dip = depth * Math.exp((-delta * delta) / 0.027)
    const y = h * 0.199 + dip
    const roll = 0.55 * Math.tanh((2 * delta * dip) / (0.027 * run))
    // The bill bobs with the 16/19 s wing cycle. The heart hangs vertically
    // below that rotated point and stays still until the beak touches it.
    const bob = (t) => 0.055 - 0.022 * Math.cos((t * tau * 19) / 16 + 0.3)
    const reach = 0.44 * width
    const down = bob(time) * width
    const heart = size * 0.28
    const caught = delta >= 0
    const tipX = caught ? x + reach * Math.cos(roll) + down * Math.sin(roll) : run * peak - 0.16 * width
    const tipY = caught
      ? y + down * Math.cos(roll) - reach * Math.sin(roll)
      : 0.199 * h + depth + width * bob((peak * s.duration) / 1000)
    s.prop(
      'heart',
      'heart-toy',
      tipX,
      tipY + heart * 0.39,
      heart,
      caught ? 18 * Math.sin((11 * delta * s.duration) / 1000) : 0,
      ease(p / 0.07),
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
    0.25 * Math.cos(tau * 1.5 * p),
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
    const wide = ease((w / h - 0.9) / 0.7)
    const landing = mix(w * 0.115, s.stop + size * 0.4, wide)
    const flutter = Math.sin(4 * Math.PI * q) * (1 - q * q)
    s.prop(
      'envelope',
      'mail',
      mix(x(0.32), landing, ease(q)) + size * flutter * mix(0.22, 0.52, wide),
      mix(y(0.32), s.floor - size * 0.17, q - 0.08 * arc(q)),
      size * 0.44,
      Math.cos(4 * Math.PI * q) * 32 * (1 - ease((q - 0.78) / 0.22)),
      ease((p - 0.32) / 0.028) * ease((0.89 - p) / 0.12),
    )
    model(x(p), y(p), width, time * 0.76, 0, 0.2 * Math.sin(11 * p), 0.18 * Math.cos(tau * p))
    s.cue('warm', 0.72)
    return
  }
  // Match horizontal velocity and tangent at entry and exit of a vertical loop.
  const wide = ease((w / h - 1.12) / 0.55)
  const cx = mix(0.199 * w, s.stop + 0.042 * w, wide)
  const radius = Math.min(0.118 * w, 0.225 * h)
  const length = w + 1.4 * width + tau * radius
  const dist = p * length - 0.7 * width - cx
  // Trade speed for height near the apex without changing the speed at either join.
  const phase = clamp(dist / (radius * tau)) * tau
  const theta = phase + 0.16 * Math.sin(phase) * (1 - Math.cos(phase))
  const climb = mix(0.08, 0.23, wide) * h
  const exit = clamp((dist - radius * tau) / (w - cx))
  const x = cx + Math.min(dist, 0) + Math.max(dist - radius * tau, 0) + radius * Math.sin(theta)
  const y = h * mix(0.245, 0.4, wide) + radius * Math.cos(theta) - climb * ease(exit)
  const pitch = Math.atan2(6 * climb * exit * (1 - exit), w - cx)
  model(
    x,
    y,
    width * (0.77 + 0.2 * p),
    time * 0.73,
    0.18 * Math.sin(theta),
    0.15 * Math.sin(theta),
    theta + pitch,
  )
  s.cue('frost', (cx + 0.7 * width + Math.PI * radius) / length)
}

export function playSky(s) {
  if (s.actor === 'santa') flight(s)
  else if (s.actor === 'flamingo') bird(s)
  else plane(s)
}
