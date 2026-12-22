import { clamp, ease, mix } from './math.js'
import { rabbitSoles } from './rabbitSoles.js'
import { foxSoles } from './foxSoles.js'
import { elfSoles, penguinSoles } from './performerSoles.js'

export const turn = Math.PI * 2
export const cycle = (n) => n - Math.floor(n)
export const beat = (p, start, end) => clamp((p - start) / (end - start))
export const fade = (p) => ease(p / 0.075) * ease((1 - p) / 0.075)

// Visible sole spans in the bottom six pixels of each 320px pose.
// Keep a gap between widely separated boots; the trailing boot may lift
// clear of the snow while the leading one still carries the weight.
const soles = { elf: elfSoles, fox: foxSoles, penguin: penguinSoles, rabbit: rabbitSoles }

export function pose(
  s,
  key,
  actor,
  frame,
  x,
  width,
  angle,
  lift = 0,
  ground = s.floor,
  face = 1,
  opacity = 1,
) {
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
      opacity,
      cx,
    )
  })
  s.sprite(key, actor, frame, cx, cy, width, angle, opacity, face)
  // Attachment points in the source image, including pitch around the foot.
  return (u, v) => {
    const dx = (face * (u - 160)) / 320,
      dy = (v - 160) / 320
    return [cx + width * (dx * cos - dy * sin), cy + width * (dx * sin + dy * cos)]
  }
}

// In portrait the two clearings are separated by a broad area of foliage.
// Speed up the hidden transit. Drive the cues from the same clock as the props.
export function trackPace(s) {
  return 1 - 0.36 * clamp((0.235 - s.stop / s.w) / 0.145)
}

export function track(s) {
  return mix(s.p, ease(beat(s.p, 0.36, 0.64)), 1 - trackPace(s))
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
