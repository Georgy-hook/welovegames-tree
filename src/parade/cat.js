import { packedSnow } from './forestMotion.js'
import { findToy, touchToy } from './treeEffects.js'
import { ease, mix, arc, clamp } from './math.js'

export const cat = { 'cat-paw': ['toy1'], 'cat-chase': ['toy1'], 'cat-ambush': ['packed-snow'] }
const low = [12, 13, 14, 15, 16, 17, 18, 19]
const high = [28, 29, 30, 31, 32, 33, 34, 35]
const turn = [36, 37, 38, 39]
export const catFrames = {
  'cat-paw': [...low, ...high, ...turn, 4, 6, 7, 8, 9, 10, 20, 21, 22, 23, 26, 27],
  'cat-chase': [...low, ...high],
  'cat-ambush': [...low, ...turn, 20, 22, 24, 25, 26, 27],
}
// Contact points on the existing 320px poses, measured from the frame centre.
const feet = 139 / 320
const reach = 115 / 320
const height = feet + 97 / 320

// Measured loading points [x, width, optional second x and width] on the
// 320px poses. The two gallops share paw positions but lift the chin and
// turn the eyes independently of the stride when the bauble springs up.
const running = [
  [80, 52],
  [48, 37],
  [242, 40],
  [212, 48],
  [178, 42],
  [158, 42, 121, 37],
  [119, 46],
  [68, 34],
]
const paws = {
  4: [198, 54, 118, 49],
  6: [162, 151],
  7: [199, 101, 83, 42],
  8: [157, 134],
  9: [162, 89],
  10: [168, 76],
  20: [173, 47, 86, 41],
  21: [164, 52, 86, 41],
  22: [185, 71, 92, 48],
  23: [169, 50, 273, 39],
  24: [79, 45],
  25: [143, 42],
  26: [183, 37],
  27: [195, 53, 246, 40],
  36: [185, 44, 93, 42],
  37: [178, 38, 94, 38],
  38: [191, 74],
  39: [174, 42],
}
for (const [i, stance] of running.entries()) paws[low[i]] = paws[high[i]] = stance

// Pivot about the loaded paw rather than the centre of the image. When a
// footprint is supplied, even a change of pose cannot move that paw in X.
function kitten(s, x, pose, lift = 0, facing = 1, angle = 0, footprint, lane = footprint ?? x) {
  const { floor, size } = s
  const [paw, span, rear, rearSpan] = paws[pose]
  const scale = size / 320
  const rad = (angle * Math.PI) / 180
  const bottom = pose === 9 ? 140 : 139
  const dx = (paw - 160) * facing
  const offset = scale * (dx * Math.cos(rad) - bottom * Math.sin(rad))
  const footX = footprint ?? x + offset
  const cx = footX - offset
  const footY = scale * (dx * Math.sin(rad) + bottom * Math.cos(rad))
  s.ground?.('kitten', footX, floor, span * scale, lift, 1, lane)
  if (rear) {
    const gap = (rear - paw) * facing * scale
    s.ground?.(
      'kitten-other',
      footX + gap * Math.cos(rad),
      floor,
      rearSpan * scale,
      lift + Math.max(0, scale - gap * Math.sin(rad)),
      1,
      lane,
    )
  }
  s.sprite('kitten', 'cat', pose, cx, floor - footY - lift, size, angle, 1, facing, lane)
}

// Distances in sprite pixels since front paw touchdown. The forepaw stays
// at +52 through impact, compression and gathering. The hind paw then
// takes over at +36. Only the flight stretches as the stride gets longer.
const beats = [
  [21, 3, 52],
  [47, 4, 52],
  [69, 5, 52],
  [98, 6, 36],
  [128, 0, 36],
]
function gallop(s, x, mark, goal, facing = 1, stride = 268) {
  const scale = s.size / 320
  const distance = ((x - mark) * facing) / scale
  const d = distance - stride * Math.floor(distance / stride + 1e-8)
  const origin = x - d * scale * facing
  const flight = clamp((d - 128) / (stride - 128))
  const lift = s.size * 0.19 * arc(flight)
  const lane = origin + (52 + stride * flight) * scale * facing
  // Target and eyes in the same local coordinates. Mirror the whole scene,
  // never the gaze alone. When there is no target, watch the landing.
  const sight = goal
    ? Math.atan2(
        s.floor - goal.y - lift - 0.32 * s.size,
        Math.max(0.13 * s.size, goal.x - x - 0.28 * s.size),
      )
    : -0.3
  // Select a head pose from the target's height above the path. Looking
  // at the instantaneous angle alone flips the chin on every short hop.
  const frames = goal && s.floor - goal.y > s.size * 0.42 ? high : low
  const focus = Math.max(-3, Math.min(3, ((frames === high ? 0.42 : -0.45) - sight) * 7))
  for (const [until, frame, contact] of beats) {
    if (d >= until) continue
    const pose = frames[frame]
    const roll = d - contact + paws[pose][0] - 160
    const lean = Math.max(-4, Math.min(4, roll * 0.36 + focus))
    return kitten(s, x, pose, 0, facing, lean * facing, origin + contact * scale * facing, lane)
  }
  const frame = flight < 0.28 ? 7 : flight < 0.65 ? 1 : 2
  kitten(s, x, frames[frame], lift, facing, (focus + 7 * (flight - 0.5)) * facing, undefined, lane)
}

// Turn through the viewer with one paw on the snow. The tail sits well to
// the left of the front-facing drawing, so centre its feet, not the canvas.
function pivot(s, x, progress) {
  const i = Math.min(4, Math.floor(clamp(progress) * 5))
  const pose = [36, 37, 38, 37, 39][i]
  kitten(s, x, pose, 0, i < 3 ? 1 : -1, 0, x)
}

function enter(s, x, t, goal) {
  const travel = mix(-s.size * 0.65, x, t * (1.34 - 0.34 * t))
  gallop(s, travel, x - (34 / 320) * s.size, goal)
}

function leave(s, x, t) {
  const travel = mix(x, -s.size * 0.65, t * (0.74 + 0.26 * t))
  gallop(s, travel, x + (77 / 320) * s.size, null, -1)
}

// The glass is centred 25 px below the centre of the 314px artwork.
// Rotate around the glass, accounting for the loop only at contact.
function bauble(s, x, lift, travel, lane) {
  const width = s.size * 0.31
  const radius = (width * 117) / 314
  const offset = (width * 25) / 314
  const angle = travel / radius
  const cx = x + offset * Math.sin(angle)
  // When the hanging loop rolls under the glass it is the first point
  // to touch the snow. Let the ball rock over it instead of clipping it.
  const loop = (width * 152) / 314
  const rise = Math.max(0, -loop * Math.cos(angle) + (width * 17) / 314 - radius)
  const weight = ease(rise / (0.04 * width))
  const clearance = lift - rise * ease(lift / (0.4 * width))
  s.ground?.(
    'ball',
    x + loop * Math.sin(angle) * weight,
    s.floor,
    width * mix(0.32, 0.11, weight),
    clearance,
    1,
    lane,
  )
  s.prop(
    'ball',
    'toy1',
    cx,
    s.floor - radius - rise - clearance - offset * Math.cos(angle),
    width,
    (angle * 180) / Math.PI,
    1,
    lane,
  )
  return { x, y: s.floor - radius - rise - clearance }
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
    return { floor, size, x: point.x - reach * size, rise: Math.max(0, clearance - height * size) }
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
  // Step towards a high branch only when the paws can actually leave
  // the ground. A low pendant can be reached from a standing stretch.
  const leap = hit && hit.rise > 0.02 * size ? ease(hit.rise / (0.18 * size)) : 0
  const rest = hit ? hit.x - size * 0.12 * leap : stop - size * 0.18
  const land = hit ? hit.x : rest
  let goal
  if (hit) {
    goal = { x: hit.x + reach * size, y: s.floor - height * size - hit.rise }
  } else {
    // Roll right up to the paw. The glass only springs away after the tap.
    const strike = rest + 0.53 * size
    const distance = s.w + size * 0.25 - strike
    const travel =
      distance * ((1 - clamp((p - 0.062) / 0.398)) ** 1.55 + 1 - (1 - clamp((p - 0.52) / 0.46)) ** 1.4)
    const lane = mix(rest + size * (20 / 320), strike + travel, ease(travel / size))
    goal = bauble(s, strike + travel, size * rebound((p - 0.52) / 0.36), travel, lane)
    s.cue('wave', 0.52)
  }

  if (p < 0.29) return enter(s, rest, (p - 0.062) / 0.228, goal)
  if (p > 0.72) return leave(s, land, (p - 0.72) / 0.28)
  if (p >= 0.658) return pivot(s, land, (p - 0.658) / 0.062)

  if (!hit) {
    // Nose down to inspect the ball. Follow the first bounce with the
    // head and keep the supporting forepaw fixed through the actual swipe.
    if (p > 0.54 && s.floor - goal.y > size * 0.31) return kitten(s, rest, 4)
    const pose = p < 0.406 ? 20 : p < 0.455 ? 21 : p < 0.505 ? 22 : p < 0.54 ? 23 : p < 0.57 ? 22 : 20
    return kitten(s, rest, pose, 0, 1, 0, rest + (20 / 320) * size)
  }

  const touch = !s.struck && p >= 0.52 && p < 0.56
  if (touch) {
    stage.struck = true
    touchToy(s.target, s.side, s.signal)
    s.layer.dataset.touched = 'true'
  }
  const jump = touch ? 1 : arc((p - 0.465) / 0.11)
  const x = mix(rest, land, touch ? 1 : ease((p - 0.465) / 0.055))
  let pose = 4
  if (touch || (p >= 0.51 && p < 0.53)) pose = 10
  else if (p >= 0.617) pose = 4
  else if (p >= 0.575) pose = leap ? 27 : 7
  else if (p >= 0.545 && leap) pose = 26
  else if (p >= 0.465) pose = 9
  else if (p >= 0.44) pose = 8
  else if (p >= 0.4) pose = 7
  else if (p >= 0.342) pose = 6
  kitten(s, x, pose, hit.rise * jump)
}

function chase(s) {
  const { p, size, w, stop } = s
  // Both taps use the extended leading paw just before touchdown. The
  // next pose tucks it under the chin and would bump the ball with the nose.
  const start = stop - size * 0.24
  const end = w - stop - size * 0.24
  const leg = p < 0.24 ? -1 : p < 0.76 ? 0 : 1
  const t = leg < 0 ? p / 0.24 : leg === 0 ? (p - 0.24) / 0.52 : (p - 0.76) / 0.24
  const from = leg < 0 ? -size * 1.11 : leg === 0 ? start : end
  const to = leg < 0 ? start : leg === 0 ? end : w + size * 0.55
  // Cross the hidden middle of the canopy a little faster so the visible
  // paws spend more time on the two open stretches of snow.
  const pace = leg === 0 ? mix(t, ease((t - 0.28) / 0.44), Math.min(0.3, (size * 2.1) / w)) : t
  const x = mix(from, to, pace)
  const gap = leg < 0 ? 0.5 * (1 - t * t) : leg === 0 ? 0.55 * arc(t) : 0.74 * (1 - (1 - t) ** 2)
  const ball = x + size * (0.49 + gap)
  const hop = leg < 0 ? 0 : rebound((p - (leg ? 0.76 : 0.24)) / 0.35)
  const distance = (320 * (end - start)) / size
  const stride = distance / Math.max(1, Math.min(10, Math.round(distance / 268)))
  const toLand = 0.07
  const mark = start + (size * (stride - 128) * toLand) / 320
  // At contact both objects occupy one ground plane. Otherwise a ball on
  // a bend can climb the bank before the kitten has even touched it.
  const lane = mix(x + size * ((52 - 128 * toLand) / 320), ball, ease(gap / 0.42))
  const goal = bauble(s, ball, size * hop, ball, lane)
  gallop(s, x, mark, goal, 1, stride)
  s.cue('wave', 0.24)
}

function ambush(stage) {
  const { p, w, stop, treeWidth = 0, rail = 0 } = stage
  // Keep the entire landing, including the nose, outside the lower boughs.
  // Narrow banks shorten the jump and scale the snowball with its hunter.
  const edge = rail + 0.04 * stage.size
  const room = Math.max(stage.size * 0.92, w / 2 - treeWidth * 0.39 - rail - 0.08 * stage.size)
  const size = Math.min(stage.size, room / 1.28)
  const span = Math.min(0.28 * size, room / 2 - size * 0.45)
  const inset = span + size * 0.45
  const crossing = Math.max(edge + inset, Math.min(edge + room - inset, stop + size * 0.08))
  const s = size === stage.size ? stage : { ...stage, size }
  const radius = size * 0.215
  const bx = mix(w + size * 0.3, crossing, p / 0.57)
  const roll = bx / radius
  packedSnow(s, 'snow', bx, radius * 2, (roll * 180) / Math.PI)
  const rest = crossing - span
  const land = crossing + span
  const speed = (w + size * 0.3 - crossing) / 0.57
  const half = Math.max(0.046, Math.min(0.067, (0.665 * size) / speed))
  if (p < 0.29) {
    enter(s, rest, p / 0.29, { x: bx, y: s.floor - radius })
  } else if (p < 0.57 - half) {
    kitten(s, rest, p < 0.435 && bx - rest > size * 1.7 ? 20 : 22)
  } else if (p < 0.57 + half) {
    const t = clamp((p - 0.57 + half) / (2 * half))
    const leap = arc(t)
    // Tuck while looking at the snowball below, then reach for the landing
    // BEFORE the descent. Never turn around while the front paws are up.
    const pose = t < 0.16 ? 24 : t < 0.36 ? 19 : t < 0.59 ? 25 : 26
    kitten(s, mix(rest, land, t), pose, size * 0.68 * leap, 1, leap * (t - 0.38) * 21)
  } else if (p < 0.685) {
    kitten(s, land, 27)
  } else if (p < 0.745) {
    pivot(s, land, (p - 0.685) / 0.06)
  } else {
    leave(s, land, (p - 0.745) / 0.255)
  }
  s.cue('frost', 0.57)
}

export function playCat(s) {
  if (s.id === 'cat-paw') return swat(s)
  if (s.id === 'cat-chase') return chase(s)
  return ambush(s)
}
