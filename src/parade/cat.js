import { findToy, touchToy } from './treeEffects.js'
import { ease, mix, arc, clamp } from './math.js'

export const cat = { 'cat-paw': ['toy1'], 'cat-chase': ['toy1'], 'cat-ambush': ['packed-snow'] }
// Contact points on the existing 320px poses, measured from the frame centre.
const feet = 139 / 320
const reach = 115 / 320
const height = feet + 97 / 320

function kitten(s, x, pose, lift = 0, facing = 1, angle = 0) {
  const { floor, size } = s
  const stance = pose === 1 ? 0.09 : pose === 3 ? -0.08 : 0
  s.ground?.('kitten', x + stance * size * facing, floor, size * (pose === 10 ? 0.32 : 0.52), lift)
  s.sprite('kitten', 'cat', pose, x, floor - size * feet - lift, size, angle, 1, facing)
}

// One cycle per stride, with the stretched frame in flight and the two
// compression frames planted. Ease the final bound into a stationary pose.
function gallop(s, x, cycles, facing = 1, strength = 1) {
  const t = cycles - Math.floor(cycles)
  const lift = 0.105 * s.size * strength * arc(((t + 0.125) % 1) / 0.375)
  kitten(s, x, Math.floor(t * 4), lift, facing)
}

// The glass is centred 25 px below the centre of the 314px artwork.
// Rotate around the glass so the loop doesn't make the ball wobble.
function bauble(s, x, lift, travel) {
  const width = s.size * 0.31
  const radius = (width * 117) / 314
  const offset = (width * 25) / 314
  const angle = travel / radius
  s.ground?.('ball', x, s.floor, 1.65 * radius, lift)
  s.prop(
    'ball',
    'toy1',
    x + offset * Math.sin(angle),
    s.floor - radius - lift - offset * Math.cos(angle),
    width,
    (angle * 180) / Math.PI,
  )
}

function aim(s) {
  if (s.target === null) return
  const root = s.game?.querySelector?.(':scope > .view > .plant')
  if (!root) return
  const box = root.getBoundingClientRect()
  // Only reach out from the snow in front of an outer branch. Inner toys
  // would put the kitten's head inside the canopy, even if low enough.
  const floor = s.local({ x: box.left, y: box.bottom - 0.025 * box.height }).y
  const edge = s.local({ x: s.side === 'left' ? box.left : box.right, y: box.top }).x
  function contact(element) {
    const rect = element.getBoundingClientRect()
    const point = s.local({
      x: rect.left + rect.width * (s.side === 'left' ? 0.33 : 0.67),
      y: rect.bottom - rect.height * 0.205,
    })
    const clearance = floor - point.y
    const size = Math.min(s.size, clearance / height, point.x / 0.96)
    if (
      !rect.width ||
      point.x > edge + box.width * 0.235 ||
      size < 0.64 * s.size ||
      clearance > 1.52 * size ||
      floor > s.h
    )
      return
    return { floor, size, x: point.x - reach * size, rise: clearance - height * size }
  }
  if (s.target === undefined)
    s.target = findToy(s.game, s.side, ({ element }) => contact(element))?.element ?? null
  if (!s.target) return
  // Lock the aim during recoil. Reproject on rotation, never chase a
  // swinging pendant or switch branches in midair.
  if (!s.struck || s.layout !== s.local) {
    s.layout = s.local
    s.hit = root.contains(s.target) && contact(s.target)
    // A resize can briefly leave the branch at its previous projection.
    // Retry that same ornament until the strike, never replay a missed tap.
    if (!s.hit && s.p >= 0.52) s.target = null
  }
  return s.hit
}

function rebound(t) {
  return 0.52 * arc(t / 0.45) + 0.21 * arc((t - 0.45) / 0.29) + 0.08 * arc((t - 0.74) / 0.18)
}

function swat(stage) {
  const { p } = stage
  // The detail camera takes 480 ms to return. Cast once its branches settle.
  if (p < 0.062) return
  const hit = aim(stage)
  stage.foreground?.(!!hit)
  const s = hit ? { ...stage, size: hit.size, floor: hit.floor } : stage
  const { size, stop } = s
  const rest = hit ? hit.x - size * 0.13 : stop - size * 0.18
  if (!hit) {
    // A loose bauble rolls in from the far side, slows beside the cat,
    // then gets batted back. No phantom toss before the strike.
    const distance = s.w + size * 0.25 - rest - size * 0.526
    const travel =
      distance * ((1 - clamp((p - 0.062) / 0.398)) ** 1.55 + 1 - (1 - clamp((p - 0.52) / 0.46)) ** 1.4)
    bauble(s, rest + size * 0.526 + travel, size * rebound((p - 0.52) / 0.36), travel)
    s.cue('wave', 0.52)
  }
  const strides = Math.max(2, Math.round((rest / size + 0.55) / 1.08))
  if (p < 0.29) {
    const run = 1 - ((0.29 - p) / 0.228) ** 1.55
    return gallop(s, mix(-size * 0.55, rest, run), strides * run - 0.4, 1, 1 - ease((p - 0.21) / 0.08))
  }
  if (p > 0.72) {
    const q = (p - 0.72) / 0.28
    const run = q * (0.45 + 0.55 * q)
    return gallop(s, mix(rest, -size * 0.55, run), strides * run + 0.6, -1)
  }

  const touch = hit && !s.struck && p >= 0.52 && p < 0.56
  if (touch) {
    stage.struck = true
    touchToy(s.target, s.side, s.signal)
    s.layer.dataset.touched = 'true'
  }
  const jump = touch ? 1 : arc((p - 0.465) / 0.11)
  const lift = hit ? hit.rise * jump : 0
  const x = rest + 0.13 * size * jump
  let pose = 4
  if (p >= 0.69) pose = 7
  else if (p > 0.61) pose = hit ? 6 : 5
  else if (p > 0.575) pose = 7
  else if (touch || (p >= 0.506 && p < 0.542)) pose = hit ? 10 : 7
  else if (p >= 0.465) pose = hit ? 9 : 7
  else if (p >= 0.416) pose = 7
  else if (p >= 0.353) pose = hit ? 6 : 5
  kitten(s, x, pose, lift, p >= 0.705 ? -1 : 1)
}

function chase(s) {
  const { p, size, w, stop } = s
  // Make both taps visible, one on either side of the tree. Land the
  // forepaw at the same phase regardless of the distance between them.
  const start = stop - size * 0.24
  const end = w - stop - size * 0.24
  const leg = p < 0.24 ? -1 : p < 0.76 ? 0 : 1
  const t = leg < 0 ? p / 0.24 : leg === 0 ? (p - 0.24) / 0.52 : (p - 0.76) / 0.24
  const from = leg < 0 ? -size * 1.3 : leg === 0 ? start : end
  const to = leg < 0 ? start : leg === 0 ? end : w + size * 0.55
  const x = mix(from, to, t)
  const strides = Math.max(2, Math.round((to - from) / (size * 1.07)))
  const gap = leg < 0 ? 0.34 * (1 - t) : leg === 0 ? 0.49 * arc(t) : 0.64 * (1 - (1 - t) ** 2)
  const ball = x + size * (0.396 + gap)
  const hop = leg < 0 ? 0 : rebound((p - (leg ? 0.76 : 0.24)) / 0.35)
  bauble(s, ball, size * hop, ball)
  gallop(s, x, strides * t + 0.375)
  s.cue('wave', 0.24)
}

function ambush(s) {
  const { p, w, floor, size, stop } = s
  const crossing = stop + size * 0.08
  const radius = size * 0.215
  const bx = mix(w + size * 0.3, crossing, p / 0.57)
  const roll = bx / radius
  s.ground?.('snow', bx, floor, radius * 1.6)
  s.prop('snow', 'packed-snow', bx, floor - radius * 0.96, radius * 2, (roll * 180) / Math.PI)
  const rest = crossing - size * 0.28
  if (p < 0.29) {
    const run = 1 - (1 - p / 0.29) ** 1.5
    gallop(s, mix(-size * 0.55, rest, run), run * Math.max(2, Math.round(rest / size + 0.55)) - 0.4)
  } else if (p > 0.68) {
    const run = (p - 0.68) / 0.32
    const x = mix(crossing + size * 0.28, -size * 0.55, run * (0.6 + 0.4 * run))
    gallop(s, x, run * Math.max(2, Math.round(crossing / size + 0.83)) + 0.6, -1)
  } else {
    const t = clamp((p - 0.49) / 0.16)
    const leap = arc(t)
    const pose = p < 0.36 ? 4 : p < 0.42 ? 8 : p < 0.49 ? 7 : t < 0.4 ? 11 : t < 0.8 ? 0 : t < 1 ? 1 : 7
    kitten(
      s,
      rest + size * 0.56 * t,
      pose,
      size * 0.78 * leap,
      p > 0.667 ? -1 : 1,
      leap * (t - 0.5) * 34,
    )
  }
  s.cue('frost', 0.57)
}

export function playCat(s) {
  if (s.id === 'cat-paw') return swat(s)
  if (s.id === 'cat-chase') return chase(s)
  return ambush(s)
}
