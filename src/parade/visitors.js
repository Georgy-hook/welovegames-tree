import { ease, mix, arc } from './math.js'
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

function keeper(s) {
  const { id, time, duration, floor, stop, size } = s
  const inspect = id === 'keeper-window'
  const tea = id === 'keeper-tea'
  const width = Math.min(256, size * 1.65, stop * 2.3)
  s.cue(inspect ? 'wave' : tea ? 'warm' : 'bells', inspect ? 0.51 : tea ? 0.39 : 0.357)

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
  const anchor = s.model(x, y, width, t, 0, 0, 0, alpha)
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
  const { clipTime, yaw, pitch, roll, bank } = georgyPoseAt(clip, time)
  const lift = Math.max(width * 0.13, floor - y - width * 0.455)
  s.ground?.('cloud', x, floor, width * 0.49, lift, opacity * 0.57)
  s.model(x, y, width, clipTime, yaw, pitch, roll, opacity, bank)
  if (clip === 'Toast') {
    s.cue('warm', 0.412)
  } else if (clip === 'Look') {
    // All four sparks fly along the same arc in the sky, including when
    // the rider changes altitude. The eyes follow the brightest one.
    const fly = (time - 1.05) / 5.5
    const span = Math.min(1.11 * width, s.w * 0.244)
    const trail = (width * 0.129) / (2 * span)
    for (let i = 3; i >= 0; i--) {
      const q = fly - trail * i
      if (q <= 0 || q >= 1) continue
      prop(
        'comet' + i,
        'top-gold',
        mix(x - span, x + span, q),
        altitude - width * (0.372 + 0.287 * arc(q)),
        width * (0.136 - i * 0.033),
        215 * q,
        ease(q / 0.12) * ease((1 - q) / 0.17) * (1 - i * 0.22),
      )
    }
    s.cue('star', 0.46)
  } else {
    // Release one heart at each nod. Let it rise independently as the
    // cloud coasts beneath it, clear of the glass, hand and hat.
    for (let i = 0; i < 2; i++) {
      const start = i === 0 ? 1.714 : 4.26
      const q = (time - start) / 1.78
      if (q <= 0 || q >= 1) continue
      const origin = cloudFlight(s, start)
      prop(
        'thanks' + i,
        'heart-toy',
        origin.x + width * (0.175 + 0.117 * q + 0.044 * Math.sin(q * 6)),
        origin.y - width * (0.11 + 0.512 * q * (1.36 - 0.36 * q)),
        width * (0.126 + 0.019 * i) * ease(q / 0.17),
        15 * Math.sin(q * 7),
        ease((1 - q) / 0.315),
      )
    }
    s.cue('wave', 0.262)
  }
}

export function playVisitors(s) {
  if (s.actor === 'keeper') keeper(s)
  else georgy(s)
}
