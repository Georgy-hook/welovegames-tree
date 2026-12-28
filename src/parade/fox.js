import { arc, clamp, ease, mix } from './math.js'
import { bankInset, beat, cycle, fade, pose, turn } from './forestMotion.js'

// Launch/brake during just the first/last part of a crossing. A full
// ease-in-out here would almost double the speed halfway across the snow.
function travel(t, launch, brake) {
  t = clamp(t)
  const a = launch ? 0.16 : 0
  const b = brake ? 0.16 : 0
  const length = 1 - (a + b) / 2
  if (t < a) return (t * t) / (2 * a * length)
  if (t > 1 - b) return 1 - (1 - t) ** 2 / (2 * b * length)
  return (t - a / 2) / length
}

// One pair of steps covers 192 source pixels. Increasing that distance
// on wide screens pulls the loaded foot outside the painted boot.
function walk(
  s,
  x,
  mark,
  { face = 1, width = s.size, ground = s.floor, lean = 0, stride = width * 0.6 } = {},
) {
  const scale = width / 320
  const step = cycle(((x - mark) * face + scale * 54) / stride + 0.5)
  const leg = Math.floor((step + (11.5 * scale) / stride) * 2)
  const phase = step - leg * 0.5
  // The cut is where both adjacent drawings still cover the same pad.
  const rollAt = (stride * phase) / scale
  const heel = leg % 2 ? 10.5 : 9.5
  const index = rollAt < heel ? 0 : rollAt < 33 ? 1 : rollAt < 54 ? 2 : 3
  const frame = 10 + (leg % 2) * 4 + index
  const foot = x + face * (55 * scale - stride * phase)
  const roll = 0.95 * face * Math.sin(turn * 2 * step) + flinch(s)
  // On the two contact drawings a strong backward lean would put
  // the trailing boot lower than the new heel and swap prints twice.
  const pitch = frame === 14 || frame === 10 ? face * Math.max(-1.25, face * (lean + roll)) : lean + roll
  // A gradual transfer between the two stances avoids a vertical cut
  // on the steeper banks. Hold the lane through the middle of the step.
  const t = phase - (54 * scale) / stride
  const transfer = ease(beat(t, -0.46, -0.04)) - 1 + ease(beat(t, 0.04, 0.46))
  const lane = foot + face * (0.5 * stride * transfer - scale)
  pose(s, 'hero', 'fox', frame, x, width, pitch, 0, ground, face, 1, foot, lane)
}

function flinch(s) {
  const tap = s.tap?.('hero')
  return tap ? -4.4 * tap.side * tap.swing : 0
}

// Vertical room above the lamp on each bank. Both props use the same
// snow height as the fox, even on the way round the gramophone.
function headroom(s, mark) {
  const horn = s.gramophone
  if (!horn?.right) return Infinity
  const x = s.side === 'right' ? s.w - mark : mark
  const far = x + s.size * (s.side === 'right' ? -1 : 1)
  if (Math.max(x, far) < horn.left || Math.min(x, far) > horn.right) return Infinity
  const room = (s.top ?? 0) + s.floor + (s.slope?.(x) ?? 0) - horn.bottom
  return Math.max(0.46, room / s.size - 0.49)
}

// Target in sprite widths from the lamp. The pupil is about 0.15 widths
// behind and 0.35 above the light. The four complete head poses change
// the muzzle and pupils together, with most of the turn in the neck.
function watch(s, x, right, up, attention, recoil = 0) {
  const angle = attention * Math.atan2(up - 0.35, right + 0.15)
  const frame = angle > 0.93 ? 6 : angle > 0.28 ? 5 : angle < -0.38 ? 7 : 4
  const lean = -3.4 * angle + recoil + 0.5 * Math.sin(turn * s.time * 0.61) + flinch(s)
  const sole = x + s.size / 320
  return pose(s, 'hero', 'fox', frame, x, s.size, Math.min(5, lean), 0, s.floor, 1, 1, sole, x)
}

export function star(s) {
  const { p, size, stop } = s
  const mark = stop - 0.19 * size
  const start = -0.54 * size
  const arrive = 0.255,
    farewell = 0.735,
    depart = 0.77
  if (p < arrive) {
    const x = mix(start, mark, travel(p / arrive, false, true))
    walk(s, x, mark, {
      lean: -2.6 * arc(beat(p / arrive, 0.82, 1)),
    })
    return
  }
  if (p > depart) {
    // Once the spark leaves the lamp, retrace the same short walk. A
    // small fir cannot hide a visible fox or a departing lantern.
    const exit = beat(p, depart, 1)
    const x = mix(mark, start, travel(exit, true, false))
    walk(s, x, mark, {
      face: -1,
      lean: -3 * arc(exit / 0.19),
    })
  } else if (p >= farewell) {
    // Look out at the player before turning back. Mirror during the
    // closed-eye drawing, rocking over the same pair of planted boots.
    const t = beat(p, farewell, depart)
    const face = t < 0.5 ? 1 : -1
    const blink = t >= 0.34 && t < 0.66
    const frame = t < 0.84 ? (blink ? 9 : 8) : 4
    const tilt = flinch(s) - 1.4 * Math.sin(turn * t)
    pose(
      s,
      'hero',
      'fox',
      frame,
      mark,
      size,
      tilt,
      0,
      s.floor,
      face,
      1,
      mark + (face * size) / 320,
      mark,
    )
  } else {
    const drop = beat(p, 0.255, 0.452)
    const fall = 1 - ease(drop)
    const rise = beat(p, 0.535, 0.717)
    const fly = ease(rise)
    const attention = ease(beat(p, arrive, 0.28)) * (1 - ease(beat(p, 0.717, farewell)))
    // Approach from outside the muzzle. Land in the centre of the lantern
    // and stay attached as its owner absorbs the catch, then tip it up.
    const right = (0.16 + 0.1 * drop) * ease(fall * 5) + 0.28 * arc(fly) + 0.4 * fly
    const room = headroom(s, mark)
    const up = Math.min(1.7, room) * fall + Math.min(1.93, room) * fly
    const recoil = 3.2 * arc(beat(p, 0.442, 0.505)) - 3.4 * arc(beat(p, 0.523, 0.603))
    const point = watch(s, mark, right, up, attention, recoil)
    const [lx, ly] = point(255, 216)
    if (drop === 1) s.sound?.('bell', lx, 0.56)
    s.prop(
      'star',
      'top-gold',
      lx + size * right,
      ly - size * up,
      size * (0.19 + 0.07 * arc(beat(p, 0.45, 0.54)) + 0.1 * arc(rise)),
      360 * (drop + rise),
      ease(beat(p, 0.272, 0.302)) * (1 - ease(beat(p, 0.67, 0.717))),
      point(160, 160)[0],
    )
  }
  s.cue('star', 0.692, 'sparkle', mark + 0.4 * size)
}

export function hide(s) {
  const { p, size, stop, floor } = s
  const width = Math.min(size, stop * 1.38)
  const fox = width * 0.69
  const ground = floor - width * 0.042
  const alpha = fade(p)
  // When the outer bank is narrow, step less far and have the snowman
  // lean away. Neither the lamp nor the eye beside the scarf is cropped.
  const step = Math.max(0.36, Math.min(0.424, (stop - bankInset(s) - fox * 0.39) / width))
  const peek = (t) => ease(beat(t, 0.26, 0.34)) * (1 - ease(beat(t, 0.412, 0.477)))
  const reveal = Math.max(-1, Math.min(1, (peek(p) - peek(p - 0.248)) / 0.963))
  const arrive = 0.232,
    depart = 0.752
  if (p < arrive || p > depart) {
    const entering = p < arrive
    const time = entering ? arrive : 1 - depart
    const path = stop + 0.56 * fox
    const t = entering ? (arrive - p) / time : (p - depart) / time
    const x = stop - path * travel(t, true, false)
    // Return by the entrance. The turns happen under the snowman's
    // silhouette. Follow the snow below the horn on both passes.
    let dip = 0
    const horn = s.gramophone
    if (s.side === 'left' && horn && stop > horn.right) {
      const near = ease(beat(x, horn.left - fox, horn.left)) * ease(beat(x, stop, horn.right))
      const snow = ground + (s.top ?? 0) + (s.slope?.(x) ?? 0)
      const clearance = Math.min(horn.bottom + fox * 0.96, (s.growth?.top ?? Infinity) - 3)
      dip = near * Math.max(0, clearance - snow)
      // Rejoin a route that already bends around a moved figure.
      if (s.dipLimit) dip = Math.min(dip, Math.max(0, s.dipLimit(x)))
    }
    walk(s, x, stop, {
      face: entering ? 1 : -1,
      width: fox,
      ground: ground + dip,
    })
  } else {
    const face = p < 0.5 ? 1 : -1
    const x = stop + width * step * reveal
    // Mirror the same shift of weight on both sides. Let the boots
    // settle before looking at the player, then face forward again.
    const local = face === 1 ? p : p - 0.248
    const lean = reveal * (3.9 + 1.3 * Math.sin((local - 0.33) * 76))
    // Take a short step out, meet the player’s eyes, blink and retreat.
    // All three changes of direction happen under opaque snow.
    if (reveal === 0 || Math.abs(reveal) === 1) {
      const tap = s.tap?.('hero')
      const blink = (local >= 0.391 && local < 0.403) || tap?.pulse > 0.8
      const frame = local < 0.34 || local >= 0.412 ? 4 : blink ? 9 : 8
      if (frame === 8) s.sound?.('pop', x, 0.5, 1 + face * 0.05, face)
      const pitch = tap ? face * Math.min(5.2, face * (lean - 4.4 * tap.side * tap.swing)) : lean
      pose(s, 'hero', 'fox', frame, x, fox, pitch, 0, ground, face, 1, x + (face * fox) / 320, x)
    } else walk(s, x, stop, { face, ground, width: fox, lean, stride: width * step })
  }

  // Tilt the snowman a little after the peek, around its contact patch.
  const d = 1.23 * width
  const laugh = beat(p, 0.654, 0.719)
  const tap = s.tap?.('snowman')
  const sway =
    3.35 * (peek(p - 0.017) - peek(p - 0.265)) -
    72 * (0.424 - step) * reveal +
    1.55 * arc(laugh) * Math.sin(turn * 2 * laugh)
  const angle = sway - (tap ? 4.8 * tap.side * tap.swing : 0)
  const rad = (angle * turn) / 360
  const centre = (r) => stop + (d * (3 * Math.cos(r) + 154 * Math.sin(r))) / 320
  const cx = centre(rad)
  const lane = tap ? centre((sway * turn) / 360) : cx
  const cy = floor + (d * (3 * Math.sin(rad) - 154 * Math.cos(rad))) / 320
  s.ground?.('snowman', stop, floor, 0.39 * d, 0, alpha, lane)
  // The fox blinks first. Answer with a wink, switch gaze under a blink,
  // then laugh at the second peek. The whole pair mirrors across the square.
  let face = 1
  if (p >= 0.501 && p < 0.758) face = p >= 0.537 && p < 0.726 ? 5 : 2
  else if ((p >= 0.149 && p < 0.485) || (p >= 0.758 && p < 0.855)) face = 4
  if (p >= 0.408 && p < 0.439) face = 0
  else if ((p >= 0.493 && p < 0.507) || (p >= 0.654 && p < 0.719) || (p >= 0.748 && p < 0.762)) face = 3
  if (tap && tap.age > 0.05 && tap.age < 0.19) face = 0
  s.prop('snowman', 'snow-friend', cx, cy, d, angle, alpha, lane, face)
  s.cue('warm', 0.374)
}

export function lantern(s) {
  const { p, size, stop, w, floor } = s
  const start = -0.54 * size,
    end = w + 0.54 * size
  const inset = bankInset(s)
  const first = Math.max(stop - 0.19 * size, inset + 0.37 * size),
    last = w - Math.max(stop + 0.19 * size, inset + 0.67 * size)
  // Give each clearing its own moment. Scale the three walks by distance,
  // so pausing to light the lantern costs no dash on the way out.
  const hold = 0.096
  const speed = (end - start) / (1 - 2 * hold)
  const a = (first - start) / speed
  const b = (last - start) / speed + hold
  let watching = false
  for (const [i, mark, at] of [
    [0, first, a],
    [1, last, b],
  ]) {
    const t = (p - at) / hold
    if (t < 0 || t >= 1.7) continue
    const height = Math.min(1.11, headroom(s, mark))
    const edge =
      inset && !i
        ? w / 2 - (s.treeWidth ?? 0) * 0.285
        : Math.min(w - inset, s.side === 'left' ? (s.dock ?? w) : w)
    const spread = clamp(((edge - mark) / size - 0.45) / 0.57)
    const scale = mix(0.75, 1, clamp((height - 0.46) * 2))
    // Follow the leading light. Keep its climb steady even when the
    // horn limits its height, so the fox never nods with the flutter.
    const reach = (lift, j) => spread * ((0.25 + 0.16 * j) * lift + 0.15 * arc(lift))
    let point
    if (t <= 1) {
      const lift = ease((t - 0.11) / 0.66)
      const attention = ease(t / 0.11) * (1 - ease(beat(t, 0.83, 1)))
      point = watch(s, mark, reach(lift, 0), height * lift, attention)
      watching = true
    }
    const [lampX, lampY] = point ? point(255, 216) : [mark, floor]
    if (t >= 0.16) s.sound?.('sparkle', lampX, 0.68, 1 + i * 0.08, i)
    for (let j = 0; j < 3; j++) {
      const age = t - 0.11 - j * 0.18
      const lift = ease(age / 0.66)
      const dx = reach(lift, j)
      const flutter = j === 0 ? 0 : 0.055 * Math.sin(turn * (t + j / 3))
      const dy = (height - 0.15 * j + flutter) * lift
      if (age <= 0 || age > 1.22) continue
      const opacity = ease(age * 7) * (1 - ease(beat(age, 0.79, 1.22))) * fade(p)
      // Each spark starts inside the moving lantern. Release it onto
      // its own path before the fox takes the next step.
      const free = ease(age / 0.32)
      s.prop(
        'spark' + i + j,
        'top-gold',
        mix(lampX, mark + size * 0.3, free) + size * dx,
        mix(lampY, floor - size * 0.26, free) - size * dy,
        size * scale * (0.154 + 0.064 * arc(lift)),
        360 * lift,
        opacity,
        point ? mix(point(160, 160)[0], mark, free) : mark,
      )
    }
  }
  if (p >= a + 0.16 * hold) s.cue('warm', 0)
  if (watching) return
  if (p < a) walk(s, mix(start, first, travel(p / a, false, true)), first)
  else if (p > b) walk(s, mix(last, end, travel(beat(p, b + hold, 1), true, false)), last)
  else {
    const path = travel(beat(p, a + hold, b), true, true)
    const behind = 0.18 * clamp(((s.treeWidth ?? 0) / w - 0.36) * 2)
    const t = mix(path, ease(beat(path, 0.34, 0.66)), behind)
    const steps = Math.max(1, Math.ceil((last - first) / (size * 0.61)))
    walk(s, mix(first, last, t), first, { stride: (last - first) / steps })
  }
}
