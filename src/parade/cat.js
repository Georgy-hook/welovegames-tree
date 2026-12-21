import { findToy, touchToy } from './treeEffects.js'
import { ease, mix, arc, clamp } from './math.js'

export const cat = { 'cat-paw': ['toy1'], 'cat-chase': ['toy1'], 'cat-ambush': ['snowball'] }
// Contact points on the existing 320px poses, measured from the frame centre.
const feet = 140 / 320
const extended = { x: 115 / 320, y: 97 / 320, frame: 10 }
const bent = { x: 104 / 320, y: 29 / 320, frame: 9 }

function gallop(s, x, size, face = 1, cycles = s.time * 2.35, liftScale = 1) {
  const phase = cycles - Math.floor(cycles)
  const lift = liftScale * 0.09 * Math.max(0, Math.cos((phase - 0.125) * Math.PI * 2))
  s.sprite('kitten', 'cat', Math.floor(phase * 4), x, s.floor - size * (feet + lift), size, 0, 1, face)
}

function aim(s) {
  // Lock the cast at the start. Re-read just that ornament while its branch
  // is moving, including during the CSS transition after a screen rotation.
  if (s.target === undefined) {
    const toy = findToy(s.game, s.side)
    s.target = toy?.element ?? null
    if (toy) {
      const point = s.local(toy)
      s.anchor = { x: point.x / s.w, y: point.y / s.floor }
    }
  }
  if (!s.target) return { x: Math.min(0.4 * s.w, s.stop + 0.73 * s.size), y: s.floor - s.size * 0.93 }
  if (s.target.isConnected && (s.p < 0.72 || s.layout !== s.local)) {
    const rect = s.target.getBoundingClientRect()
    if (rect.height) {
      const point = s.local({ x: rect.left + rect.width / 2, y: rect.bottom - rect.height * 0.06 })
      s.anchor = { x: point.x / s.w, y: point.y / s.floor }
    }
    s.layout = s.local
  }
  // An ornament removed mid-leap leaves the cat following its original arc.
  return { x: s.anchor.x * s.w, y: s.anchor.y * s.floor }
}

function spare(s, point, size) {
  const { p, floor, w, prop } = s
  const roll = 1 - (1 - clamp(p / 0.29)) ** 1.55
  const loft = clamp((p - 0.31) / 0.21)
  const leave = clamp((p - 0.52) / 0.36)
  const drop = clamp((p - 0.52) / 0.14)
  const bounce = 0.4 * arc((p - 0.66) / 0.09) + 0.16 * arc((p - 0.75) / 0.065)
  const x = mix(-size * 0.2, point.x, roll) + leave * (w + size - point.x)
  const toss = loft + 2.25 * loft * (1 - loft)
  const y = floor - size * 0.15 - (floor - point.y - size * 0.027) * (toss - drop ** 2 + bounce)
  prop('spare', 'toy1', x, y, 0.38 * size, 450 * roll + leave * 620)
}

function swat(s) {
  const { p, floor, side, layer, sprite } = s
  const point = aim(s)
  const clearance = floor - point.y
  const paw = clearance < 0.5 * s.size ? bent : extended
  const size = Math.max(s.size * 0.55, Math.min(s.size, clearance / (feet + extended.y)))
  const targetX = point.x - size * paw.x
  const rest = targetX - size * 0.18
  const touch = !s.struck && p >= 0.52 && p < 0.578
  if (touch) {
    s.struck = true
    if (s.target?.isConnected) {
      touchToy(s.target, side)
      layer.dataset.touched = 'true'
    } else s.cue('bells', 0.52)
  }
  if (!s.target) spare(s, point, size)
  const strides = Math.max(2, Math.min(7, (rest + size) / (size * 1.14)))
  if (p < 0.29) {
    const run = 1 - (1 - p / 0.29) ** 1.55
    return gallop(s, mix(-size, rest, run), size, 1, strides * run, 1 - ease((p - 0.24) / 0.05))
  }
  if (p > 0.72) {
    const q = (p - 0.72) / 0.28
    const run = q * q * 0.55 + 0.45 * q
    return gallop(s, mix(rest, -size, run), size, -1, strides * run + 0.5)
  }

  // Show the exact contact frame even if a slow device skipped the apex.
  const jump = touch ? 1 : arc((p - 0.462) / 0.116)
  const lift = jump * (clearance - size * (feet + paw.y))
  let pose = 5
  if (touch || (p >= 0.49 && p < 0.548)) pose = paw.frame
  else if (p < 0.31) pose = 4
  else if (p < 0.34) pose = 5
  else if (p < 0.393) pose = 6
  else if (p < 0.417) pose = 8
  else if (p < 0.462) pose = 7
  else if (p < 0.49) pose = lift > size * 0.08 ? 11 : 8
  else if (p < 0.576) pose = paw === bent ? 8 : 9
  else if (p < 0.607) pose = 7
  else if (p < 0.68) pose = 6
  else if (p > 0.7) pose = 7
  const x = mix(rest, targetX, touch ? 1 : ease((p - 0.462) / 0.05) * ease((0.6 - p) / 0.06))
  sprite('kitten', 'cat', pose, x, floor - size * feet - lift, size, 0, 1, p > 0.7 ? -1 : 1)
}

function chase(s) {
  const { p, size, floor, w } = s
  // Five strides between kicks. Each tap gives the ball a fresh impulse;
  // subsequent bounces lose height and flight time under the same gravity.
  const kick = (p - 0.36) / 0.32
  const t = kick - Math.floor(kick)
  const hop = 0.64 * arc(t / 0.47) + 0.29 * arc((t - 0.47) / 0.32) + 0.13 * arc((t - 0.79) / 0.21)
  const x = mix(-size * 1.1, w + size * 0.58, p)
  const gap = 0.528 + 0.4 * arc(t)
  s.prop('ball', 'toy1', x + size * gap, floor - size * (0.158 + hop), size * 0.4, 1120 * p)
  gallop(s, x, size, 1, kick * 5 + 0.125, 0.3 + 0.7 * arc(t))
  s.cue('wave', 0.36)
}

function ambush(s) {
  const { p, w, floor, size, stop } = s
  // The snowball passes below the belly at the apex. Keep it on the ground
  // until the hind paws clear it, even on a narrow portrait screen.
  const distance = size * 0.98
  const crossing = stop + distance * 0.5
  const bx = mix(w + size, crossing, (p - 0.13) / 0.37)
  const lift = 0.17 * arc((p - 0.57) / 0.095) + 0.06 * arc((p - 0.665) / 0.056)
  s.prop('snow', 'snowball', bx, floor - size * (0.24 + lift), size * 0.51, -800 * p)
  if (p < 0.25) {
    const run = 1 - (1 - p / 0.25) ** 1.5
    gallop(s, mix(-size * 0.68, stop, run), size, 1, run * Math.min(5, 1 + stop / size))
  } else if (p > 0.6) {
    const run = (p - 0.6) / 0.4
    gallop(
      s,
      mix(stop + distance, w + size * 0.6, run * (0.65 + 0.35 * run)),
      size,
      1,
      run * Math.min(9, w / size) + 0.5,
    )
  } else {
    const t = clamp((p - 0.43) / 0.14)
    const leap = arc(t)
    const pose =
      p < 0.315 ? 4 : p < 0.36 ? 8 : p < 0.43 ? 7 : t < 0.4 ? 11 : t < 0.82 ? 0 : t < 1 ? 1 : 7
    s.sprite(
      'kitten',
      'cat',
      pose,
      stop + distance * t,
      floor - size * (feet + 0.81 * leap),
      size,
      leap * (t - 0.5) * 34,
    )
  }
  s.cue('frost', 0.5)
}

export function playCat(s) {
  if (s.id === 'cat-paw') return swat(s)
  if (s.id === 'cat-chase') return chase(s)
  return ambush(s)
}
