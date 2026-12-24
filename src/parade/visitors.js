import { ease, mix, arc, clamp } from './math.js'
import { cloudFlight, georgyPoseAt } from './cloudFlight.js'

export const visitors = {
  'keeper-hello': [],
  'keeper-tea': [],
  'keeper-window': [],
  'georgy-toast': [],
  'georgy-look': ['top-gold'],
  'georgy-nod': ['heart-toy'],
}

const supports = ['model-left', 'model-right', 'model-cane']

// All targets are in units of one actor canvas, before the stage mirrors
// the whole encounter. Follow the actual crown width as the tree grows.
export function garlandFocus(t, x, y, width, { w, h, treeWidth = h * 0.77 }) {
  const row = 0.36 - 0.2 * ease((t - 2.19) / 0.94) + 0.58 * ease((t - 5.79) / 1.53)
  return {
    x: (w * 0.5 - treeWidth * (0.04 + 0.33 * row) - x) / width,
    y: (h * row - y) / width,
    weight: ease((t - 2.08) / 0.79) * ease((8.85 - t) / 0.46),
  }
}

function keeper(s) {
  const { id, time, duration, floor, stop, size } = s
  const inspect = id === 'keeper-window'
  const tea = id === 'keeper-tea'
  const width = Math.min(256, size * 1.65, stop * 2.3)
  if (inspect) s.cue('wave', 0.51, 'sparkle')
  else if (tea) s.cue('warm', 0.39, 'glass')
  else s.cue('bells', 0.357, 'bell')

  const end = duration / 1000
  let t,
    x = stop
  if (inspect) {
    // The Window clip already has the shuffle, the turn towards the lights
    // and a second walk. Centre the inspection, allowing for its root offset.
    t = mix(0.73, 11.07, s.p)
    x -= 0.05 * width
  } else {
    // Keep the entire walk continuous. Even when two strides have
    // identical foot contacts, the hand, cane and teapot poses differ.
    const turn = tea ? 11.38 : 8.38
    const actionEnd = end - 4.45
    if (time < 3.2) t = mix(1.33, 3.82, time / 3.2)
    else if (time < actionEnd) t = mix(3.82, turn, (time - 3.2) / (actionEnd - 3.2))
    else t = turn + 3.81 * ((time - actionEnd) / 4.45)
  }
  const alpha = ease(time / 1.3) * ease((end - time) / (inspect ? 2.35 : 1.5))
  const y = floor - width * 0.426
  const anchor = inspect
    ? s.model(x, y, width, t, 0, 0, 0, alpha, 0, garlandFocus(t, x, y, width, s))
    : s.model(x, y, width, t, 0, 0, 0, alpha)
  const feet = x + (anchor?.dx ?? 0) * width
  if (!anchor?.contacts) {
    s.ground?.('model', feet, floor, width * (inspect ? 0.29 : 0.32), 0, alpha)
    return
  }
  // Take the slope at the same origin as the model, even on a wide stride.
  anchor.contacts.forEach(([dx, dy, span, lift], index) => {
    s.ground?.(
      supports[index],
      feet + dx * width,
      y + dy * width,
      span * width,
      lift * width,
      alpha,
      feet,
    )
  })
}

function georgy(s) {
  const { clip, time, floor, prop } = s
  const { x, y, width, altitude, opacity } = cloudFlight(s)
  // The cloud starts fully offstage. Wait for its centre to enter the
  // opening, which happens at different times on phones and wide screens.
  if (s.p < 0.238 && x >= 0 && opacity > 0.6) s.sound?.('fly', x, 0.9)
  if (s.p >= 0.8) s.sound?.('whoosh', x, 0.45, 0.94)
  const { clipTime, yaw, pitch, roll, bank } = georgyPoseAt(clip, time)
  const lift = Math.max(width * 0.13, floor - y - width * 0.455)
  s.ground?.('cloud', x, floor, width * 0.49, lift, opacity * 0.57)
  const ride = (px, py, weight) =>
    s.model(x, y, width, clipTime, yaw, pitch, roll, opacity, bank, {
      x: (px - x) / width,
      y: (py - y) / width,
      weight,
    })
  if (clip === 'Toast') {
    s.model(x, y, width, clipTime, yaw, pitch, roll, opacity, bank)
    s.cue('warm', 0.412, 'glass', x + width * 0.17)
  } else if (clip === 'Look') {
    // All four sparks fly along the same arc in the sky, including when
    // the rider changes altitude. The eyes follow the brightest one.
    const fly = (time - 1.05) / 5.5
    const span = Math.min(1.11 * width, s.w * 0.244)
    const trail = (width * 0.129) / (2 * span)
    const starX = (q) => mix(x - span, x + span, q)
    const starY = (q) => altitude - width * (0.372 + 0.287 * arc(q))
    // On a narrow stage the leading spark can start beyond the edge.
    // Wait until it enters the mirrored play area before turning back.
    const sx = starX(clamp(fly))
    const entry = ease((sx / width + 0.068) / 0.39)
    ride(sx, starY(fly), entry * ease(fly / 0.13) * ease((1 - fly) / 0.14))
    for (let i = 3; i >= 0; i--) {
      const q = fly - trail * i
      if (q <= 0 || q >= 1) continue
      prop(
        'comet' + i,
        'top-gold',
        starX(q),
        starY(q),
        width * (0.136 - i * 0.033),
        215 * q,
        ease(q / 0.12) * ease((1 - q) / 0.17) * (1 - i * 0.22),
      )
    }
    s.cue('star', 0.46, 'sparkle', sx)
  } else {
    // Release one heart at each nod. Let it rise independently as the
    // cloud coasts beneath it, clear of the glass, hand and hat.
    const i = time < 3.56 ? 0 : 1
    const start = i === 0 ? 1.714 : 4.26
    const q = clamp((time - start) / 1.78)
    const origin = cloudFlight(s, start)
    const px = origin.x + width * (0.175 + 0.117 * q + 0.044 * Math.sin(q * 6))
    const py = origin.y - width * (0.11 + 0.512 * q * (1.36 - 0.36 * q))
    // Use the same fade for the eyes and the heart, even on the way out.
    const appear = ease(q / 0.17)
    const release = ease((1 - q) / 0.315)
    ride(px, py, appear * release)
    if (q > 0 && q < 1)
      prop(
        'thanks' + i,
        'heart-toy',
        px,
        py,
        width * (0.126 + 0.019 * i) * appear,
        15 * Math.sin(q * 7),
        release,
      )
    if (q >= 0.06) s.sound?.('pop', px, 0.6, 1 + 0.08 * i, i)
    s.cue('wave', 0.262)
  }
}

export function playVisitors(s) {
  if (s.actor === 'keeper') keeper(s)
  else georgy(s)
}
