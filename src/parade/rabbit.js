import { arc, ease, mix } from './math.js'
import {
  beat,
  bankInset,
  bankRise,
  cycle,
  driftPastHorn,
  fade,
  windRoute,
  packedSnow,
  pose,
  track,
  turn,
} from './forestMotion.js'

// Hold the forward pose through the crest (0.48). On the steeper
// descent over a hurdle, extend the forepaws a little earlier.
// After the forepaws take the weight, settle back on the haunches (4).
const bound = [0.049, 0.146, 0.2, 0.28, 0.4, 0.604, 0.664, 0.719, 0.772, 0.821, 0.906, 0.94]
const leap = [0.049, 0.135, 0.19, 0.26, 0.37, 0.552, 0.621, 0.688, 0.753, 0.821, 0.906, 0.96]
// Measured centre of the painted body, relative to its pad. Delay the
// extension until the rear feet have left the snow. The chest can then
// stay on the same arc as the paws swing through, including at the apex.
const chest = [0, 165, 167, 164, 165, 157, 165, 175, 173, 169, 171]
const abovePad = [0, 98, 116, 128, 105, 102, 72, 111, 108, 115, 110]

export function hop(s, x, t, height, width = s.size, ground = s.floor, lean = 0, stride = 0) {
  const ends = height > 0.5 ? leap : bound
  const phase = t > ends.at(-1) ? 0 : ends.findIndex((end) => t <= end)
  const air = beat(t, 0.1, 0.86)
  // Hold position through both planted phases. In a race x already
  // includes the lead change, so only remap this one stride's travel.
  const at = x + (air - t) * stride
  const flying = air > 0 && air < 1
  const forward = flying ? mix(165, 171, air) - chest[phase] : 0
  const raised = flying ? mix(98, 110, air) - abovePad[phase] : 0
  const lift = width * Math.max(0, height * arc(air) + raised / 320)
  let pitch =
    lean +
    (air - 0.46) * 13 * arc(air) +
    2.5 * arc(beat(t, 0.86, ends.at(-1))) -
    (height > 0.5 ? 4 : 2.2) * arc(beat(t, 0, 0.1))
  const tap = s.tap?.('bunny')
  if (tap) {
    // Rock back on the haunches, then pitch the ears in flight. At
    // touchdown the forepaws take over, so the hind legs lift instead.
    const tuck = -3.4 * tap.pulse * arc(t / 0.2)
    const land = 1.8 * tap.pulse * arc((t - 0.8) / 0.2)
    const twist = height > 0.5 ? 2 : 5
    pitch += mix(tuck + land, -twist * tap.side * tap.swing, ease(lift / (0.12 * width)))
  }
  // Frames 4 and 5 push from the haunch at x=156.5. Land on the
  // forepaw at x=196.5 and keep that print while the hind legs fold.
  const pad = phase < 2 ? -3.5 : 36.5
  const footprint = lift > 0 ? undefined : at + (pad * width) / 320
  // Pitch moves the canvas centre even when the paws are planted.
  // Sample the bank at the stride position for the whole body and print.
  pose(
    s,
    'bunny',
    'rabbit',
    phase + 4,
    at + (forward * width) / 320,
    width,
    pitch,
    lift,
    ground,
    1,
    1,
    footprint,
    at,
  )
}

function run(s, start, end, steps, p, height, target) {
  const { size } = s
  const stride = (end - start) / steps
  const phase = p === 1 ? 1 : cycle(p * steps)
  const x = mix(start, end, p)
  let lean = 0
  if (target && phase > 0.1 && phase < bound[5]) {
    // Follow the drifting leaf with the reach of the forepaws. Release the
    // tilt before looking down so neither planted foot slides on the snow.
    const air = beat(phase, 0.1, 0.86)
    const at = x + (air - phase) * stride
    const dx = target.x - at - 0.22 * size
    const screen = (value) => (s.side === 'right' ? s.w - value : value)
    const bank = s.slope ? s.slope(screen(at)) - s.slope(screen(target.lane)) : 0
    const dy = s.floor - (0.44 + height * arc(air)) * size - target.y + bank
    const reach = arc(beat(phase, 0.1, bound[5]))
    lean = -10 * reach * beat(Math.atan2(dy, Math.max(dx, 0.24 * size)), 0.12, 1)
  }
  hop(s, x, phase, height, size, s.floor, lean, stride)
}

export function hurdles(s) {
  const { w, stop, size } = s
  // A phone has a very short visible run-up. Keep the two high jumps
  // readable there without stretching one jump across several seconds.
  const p = mix(s.p, track(s), 0.3)
  const edge = -0.65 * size
  const span = w - edge * 2
  // Keep the landing marks in the clear on both banks. Shortening the
  // whole stride to fit a phone put the muzzle and then the hind feet
  // inside the snow. Move the take-off and obstacle together instead.
  const room = Math.min(0.85 * size, Math.max(0.39 * size, stop - size / 2), (w - 2 * stop) / 4)
  // Leave room for the muzzle and trailing toes to swing on a tap,
  // even when a row of presents pushes the ball up a steep bank.
  const firstHalf = Math.max(0.615 * size, room)
  const lastHalf = Math.max(0.68 * size, room)
  // The hero can enter from offscreen. The first snowball and the
  // rabbit's ears above it must already be in the clearing at the crest.
  const edgeMark = bankInset(s) + 0.35 * size
  const firstLand = Math.max(stop + room, edgeMark + firstHalf)
  const end = Math.min(w - stop + room, w - edgeMark + lastHalf)
  const rise = (at, half) => {
    // Keep headroom beneath the gramophone when passing in front.
    const x = s.side === 'right' ? w - at : at
    const gap = !s.behind && s.gramophone ? beat((x - s.gramophone.right) / size, -0.07, 0.21) : 1
    return 0.65 * gap * bankRise(s, at, half)
  }
  const start = firstLand - 2 * firstHalf
  const lastStart = end - 2 * lastHalf
  const steps = Math.max(8, Math.min(15, Math.round(span / size / 1.32)))
  const extra = Math.max(
    1,
    Math.min(Math.floor((steps - 3) / 2), Math.round(((start - edge) / span) * steps)),
  )
  const lane = p * steps
  const first = lane - extra
  const last = lane - (steps - extra - 1)
  for (const [i, at] of [firstLand - firstHalf, end - lastHalf].entries()) {
    const d = size * (i ? 0.37 : 0.26)
    const kick = ease(beat(i ? last : first, 0.63, 0.96))
    packedSnow(s, 'drift' + i, at + 0.15 * d * kick, d, 17 * kick, fade(p))
  }
  if (first < 0) run(s, edge, start, extra, lane / extra, 0.29)
  else if (first < 1) run(s, start, firstLand, 1, first, 0.68 + rise(start, firstHalf))
  else if (last < 0) {
    const middle = steps - 2 * extra - 2
    run(s, firstLand, lastStart, middle, (first - 1) / middle, 0.35)
  } else if (last < 1) run(s, lastStart, end, 1, last, 0.87 + rise(end, lastHalf))
  else run(s, end, w - edge, extra, (last - 1) / extra, 0.3)
  if (first >= 0.5) s.cue('frost', 0)
}

const sneeze = 0.49
const chase = 0.585
// End phase, pose, horizontal registration of the planted haunch.
const sniff = [
  [0.326, 17, -2],
  [0.44, 16, 0],
  [0.46, 17, -2],
  [sneeze, 18, -9],
  [0.518, 19, 0],
  [0.533, 15, 0],
  [0.546, 5, 0],
  [0.558, 16, 0],
  [0.575, 17, -2],
  [chase, 5, 0],
]

// The tip of the stem sits on the nose, not at the centre of the leaf.
// Leave from the same point even when the frame at release was skipped.
function catchLeaf(s, mark, arrive) {
  const { p, size, floor } = s
  if (p >= arrive && p < chase) {
    const recoil = 4 * arc(beat(p, sneeze, 0.526)) - 6 * arc(beat(p, 0.546, chase))
    // Ease back into the authored release. The stem stays at the nose
    // until the instant it leaves on its own independent arc.
    const tap = s.tap?.('bunny')
    // The brief landing on the forepaw (.518–.533) must finish
    // before shifting weight back onto the haunches.
    const nod = tap ? -4.5 * tap.pulse * (ease((sneeze - p) / 0.019) + ease((p - 0.533) / 0.019)) : 0
    const lean = 1.7 * Math.sin(turn * beat(p, arrive, 0.4)) + recoil + nod
    // Bridge the deep crouch and the upright sniff with the chest
    // halfway up. Keep the rear paw planted throughout the nod.
    const [, frame, rest] = p < arrive + 0.011 ? [0, 5, 0] : sniff.find(([until]) => p < until)
    // Let the shoulders drive the sneeze over the planted haunch. The
    // old 19px snap at release reversed again on the next drawing.
    const dx =
      p >= sneeze && p < 0.533
        ? -9 + 12 * ease(beat(p, sneeze, 0.509)) - 3 * ease(beat(p, 0.509, 0.533))
        : rest
    // Return the weight to the same rear paw after the sneeze. Frame
    // 15 catches the body on the forepaw just as on a normal landing.
    const print = mark + ((frame === 15 ? 36.5 : -3.5) * size) / 320
    const point = pose(
      s,
      'bunny',
      'rabbit',
      frame,
      mark + (size * dx) / 320,
      size,
      lean,
      0,
      s.floor,
      1,
      1,
      print,
      mark,
    )
    if (p < sneeze) {
      // Keep the leaf moving continuously as the nose rises. Follow the
      // stem across pose cuts even if the browser skipped a drawing.
      const dip = ease(beat(p, 0.319, 0.333)) - ease(beat(p, 0.433, 0.447))
      const raise = ease(beat(p, 0.453, 0.467))
      const u = 101 + 10 * dip - 18 * raise
      const v = 166 - 16 * dip + 7 * raise
      return [...point(160 + u - dx, 300 - v + (frame === 18 ? 1 : 0)), point(160, 160)[0]]
    }
  }
  if (p < arrive) return [mark + (101 * size) / 320, floor - (166 * size) / 320, mark]
  // Nose on frame 18, with the bank still sampled at the planted paw.
  return [mark + (83 * size) / 320, floor - (173 * size) / 320, mark]
}

export function leaf(s) {
  const { p, stop, size, floor } = s
  const mark = Math.max(stop - 0.12 * size, bankInset(s) + 0.39 * size)
  const from = -0.65 * size
  const to = s.w + 0.65 * size
  const hops = Math.max(2, Math.round((mark - from) / size / 1.25))
  const arrive = Math.min(0.264, 0.08 * hops)
  const [nx, ny, origin] = catchLeaf(s, mark, arrive)
  const d = size * 0.265
  const fall = beat(p, 0.01, 0.399)
  const gust = beat(p, sneeze, chase)
  const wind = beat(p, chase, 1)
  const flutter = Math.sin(turn * fall * 1.8) * arc(fall)
  // Hold the leaf upright by its stem when the lower branches leave
  // little room past the nose. Release the tilt with the first gust.
  const narrow = bankInset(s) ? beat((s.treeWidth ?? 0) / s.w, 0.73, 0.95) : 0
  const held = ease(fall) * (1 - ease(gust))
  const angle = 42 * flutter - 32 * narrow * held + 360 * ease(gust) + 32 * Math.sin(turn * wind * 2)
  // Pivot around the stem at (22,230) in the 225 × 248 source.
  const rad = (angle * turn) / 360
  const tipX = nx + (d * (90.5 * Math.cos(rad) + 106 * Math.sin(rad))) / 248
  const tipY = ny + (d * (90.5 * Math.sin(rad) - 106 * Math.cos(rad))) / 248
  const x =
    mix(stop + 0.87 * size, tipX, ease(fall)) +
    size * (0.25 * flutter + 0.49 * ease(gust)) +
    (s.w + 0.65 * size - mark) * wind
  const y =
    mix(floor - 2.1 * size, tipY, ease(fall)) -
    size * (0.09 * flutter + 0.73 * ease(gust) + 0.26 * arc(gust) + 0.14 * Math.sin(turn * wind * 2))
  const lane = mix(x, origin, held)
  const leafX = fall < 1 ? driftPastHorn(s, x, y, d, mark + 0.38 * size, tipY, lane) : x
  const leafY = gust ? windRoute(s, x, y, d, lane) : y
  if (p < arrive) run(s, from, mark, hops, p / arrive, 0.33, { x: leafX, y: leafY, lane })
  else if (p >= chase) {
    const exit = Math.max(5, Math.min(10, Math.round((to - mark) / size / 1.61)))
    run(s, mark, to, exit, wind, 0.39, { x: leafX, y: leafY, lane })
  }
  // The path bends near the gramophone. While attached, the leaf must
  // follow the slope at the rabbit, not the slope under its own centre.
  s.prop('leaf', 'leaf', leafX, leafY, d, angle, ease(p / 0.065), lane)
  s.cue('wave', sneeze, 'rustle', leafX)
}
