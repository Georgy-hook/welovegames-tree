import { arc, clamp, ease, mix } from './math.js'
import { rabbitSoles } from './rabbitSoles.js'
import { foxSoles } from './foxSoles.js'
import { elfSoles, penguinSoles } from './performerSoles.js'

export const turn = Math.PI * 2
export const cycle = (n) => n - Math.floor(n)
export const beat = (p, start, end) => clamp((p - start) / (end - start))
export const fade = (p) => ease(p / 0.075) * ease((1 - p) / 0.075)

// A centred 1.18× zoom crops 7.63% of each bank. Frame the important
// beats inside it once, in map space. Never move a planted guest on zoom.
export const bankInset = (s) => (!s.rail && s.w * 1.5 <= s.mapHeight ? 0.078 * s.w : 0)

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
  footprint,
  originX,
) {
  const rad = (angle * turn) / 360
  const sin = Math.sin(rad),
    cos = Math.cos(rad)
  const scale = width / 320
  // A planted print can use the full projected sole. Bias only a
  // freely rolling pressure point toward the toe, never the boot itself.
  const pitch = clamp(Math.abs(sin) * 4)
  const roll = footprint == null ? pitch : 0
  const supports = soles[actor][frame].map(([left, right, bottom]) => {
    const half = (right - left) / 2
    const u = face * (left + half - 160)
    const v = bottom - 160
    return {
      x: (u + Math.sign(sin) * half * roll) * cos - v * sin,
      y: u * sin + v * cos + half * Math.abs(sin) * pitch * 0.5,
      width: 2 * half * scale * cos * (1 - 0.38 * roll),
    }
  })
  const low = Math.max(...supports.map((foot) => foot.y))
  const cx = x + scale * 140 * sin
  const cy = ground - lift - scale * low
  // Use the loaded foot as the track origin. A separate footprint for the
  // light foot stays attached to this sprite even on the sloping banks.
  if (supports[1]?.y > supports[0].y) supports.reverse()
  supports.forEach((foot, i) => {
    const centre = cx + scale * foot.x
    // The pad or boot rolls over a stationary patch of snow. Limit the
    // pressure point to its sole, including on unusually long strides.
    const roll =
      i || footprint == null ? 0 : Math.max(-0.5, Math.min(0.5, (footprint - centre) / foot.width))
    s.ground?.(
      i ? key + '-other' : key,
      centre + roll * foot.width,
      ground,
      foot.width * (1 - Math.abs(roll)),
      lift + scale * (low - foot.y),
      opacity,
      originX ?? cx,
    )
  })
  s.sprite(key, actor, frame, cx, cy, width, angle, opacity, face, originX ?? cx)
  // Attachment points in the source image, including pitch around the foot.
  return (u, v) => {
    const dx = (face * (u - 160)) / 320,
      dy = (v - 160) / 320
    // Props sample the bank at the sprite centre. A planted actor samples
    // it at the stance instead, even while the head and hands tilt.
    const bank = (at) => s.slope(s.side === 'right' ? s.w - at : at)
    const offset = s.slope && originX != null ? bank(originX) - bank(cx) : 0
    return [cx + width * (dx * cos - dy * sin), cy + width * (dx * sin + dy * cos) + offset]
  }
}

// In portrait the two clearings are separated by a broad area of foliage.
// Speed up the hidden transit. Drive the cues from the same clock as the props.
export function trackPace(s) {
  return 1 - 0.36 * clamp((0.235 - s.stop / s.w) / 0.145)
}

export function track(s, pace = trackPace(s)) {
  return mix(s.p, ease(beat(s.p, 0.36, 0.64)), 1 - pace)
}

// Two runners a body length apart can be on different elevations of the
// bend around the gramophone. Sample the *same* stretch for the entire
// jump so clearance increases smoothly, without moving either footprint.
export function bankRise(s, mark, size) {
  if (!s.slope) return 0
  const x = s.side === 'right' ? s.w - mark : mark
  const center = s.slope(x)
  const uphill = Math.max(
    center - s.slope(x - size),
    center - s.slope(x + size),
    0.5 * (center - s.slope(x - 1.45 * size)),
    0.5 * (center - s.slope(x + 1.45 * size)),
  )
  return Math.max(0, Math.min(0.74, uphill / size - 0.12))
}

// Falling props drift round the horn, returning to the catch point below
// it. Pick a side from the final mark, never from a fluttering trajectory.
export function driftPastHorn(s, x, y, d, mark, targetY, origin = x) {
  const horn = s.gramophone
  if (s.side !== 'left' || !horn?.right) return x
  const margin = 0.56 * d
  const left = horn.left - margin
  const right = horn.right + margin
  const outside = left > (s.rail || 0) + margin && mark < (left + right) / 2
  const gap = outside ? Math.min(0, left - x) : Math.max(0, right - x)
  if (!gap) return x
  const bottom = horn.bottom - s.top - (s.slope?.(origin) || 0) + margin
  const free = ease(beat(y, Math.min(bottom, targetY - 0.72 * d), targetY))
  return x + gap * (1 - free)
}

// A loose leaf and a letter can leave from below the horn on a short
// landscape screen. Coming from the far bank, carry them above it and
// ease out the displacement of the runner's path during the flight.
export function windRoute(s, x, y, d, origin) {
  const horn = s.gramophone
  if (!horn?.right) return y
  if (s.side === 'left') {
    const near = ease(beat(x, horn.right + s.size, horn.right + d))
    const clear = horn.bottom - s.top - (s.slope?.(origin) || 0) + 0.65 * d
    return y + near * Math.max(0, clear - y)
  }
  const dx = s.w - x
  const flight = ease(beat(dx, horn.right + 1.75 * s.size, horn.right + d))
  const clear = horn.top - s.top - (s.slope?.(s.w - origin) || 0) - 0.68 * d
  return y - flight * Math.max(0, y - clear + 0.11 * d * arc(beat(dx, horn.right, horn.left)))
}

// Distance to the opaque edge and lateral centre of the contact patch
// on the 329 × 324 illustration, measured clockwise every 10 degrees.
const radii = [
  161, 160.5, 161.3, 161.3, 163, 164.5, 164.9, 162.7, 163.9, 164.5, 162.5, 162.6, 160.3, 159.4, 159,
  156.8, 156.5, 160, 161, 159.7, 155.9, 158.4, 158.7, 156.5, 159.4, 158.6, 162.2, 163.5, 164.2, 166.2,
  166.2, 167.1, 164.9, 163.6, 163, 163.1,
]
const contact = [
  -19, 15, -3, 6, 0, 11, -7, -5, 6, -2, -5, -4, -24, 3, -7, -8, 13, 14, 0, -15, -3, 9, -7, 1, 6, -13, 21,
  3, 6, 0, 4, -2, -12, -2, -1, 0,
]

export function packedSnow(s, key, x, d, angle, opacity = 1) {
  const phase = cycle(angle / 360) * radii.length
  const i = Math.floor(phase)
  const next = (i + 1) % radii.length
  const radius = mix(radii[i], radii[next], phase - i)
  const pad = mix(contact[i], contact[next], phase - i)
  s.ground?.(key, x + (d * pad) / 329, s.floor, d * 0.32, 0, opacity, x)
  s.prop(key, 'snowball', x, s.floor - (d * radius) / 329, d, angle, opacity)
}
