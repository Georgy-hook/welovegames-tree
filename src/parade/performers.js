import { arc, clamp, ease, mix } from './math.js'
import { parcel } from './sky.js'
import { beat, cycle, fade, packedSnow, pose, track, trackPace, turn } from './forestMotion.js'
import { hop } from './rabbit.js'

// The bow moves with the hands. Each pair marks its upper loop in the
// standing sprite, before rotation about the soles.
const skyward = 4,
  high = 5,
  ahead = 6,
  down = 7,
  bend = 8,
  push = 9
const bows = [
  [240, 114],
  [241, 115],
  [237, 119],
  [231, 132],
  [227, 146],
  [246, 94],
]
// Each key describes the end of one pose on the scene or jump clock.
// There is no mutable player state when a frame is skipped or replayed.
function timedPose(clock, keys, rest) {
  for (const [end, frame] of keys) if (clock < end) return frame ?? rest
  return rest
}
const juggling = [
  [0.2, down],
  [0.22, bend],
  [0.245, push],
  [0.624, null],
  [0.645, ahead],
  [0.656, down],
  [0.675, bend],
  [0.696, down],
  [1, ahead],
]
const delivery = [
  [0.205, high],
  [0.268, skyward],
  [0.311, high],
  [0.34, ahead],
  [0.369, bend],
  [0.437, down],
  [0.473, push],
  [0.492, high],
  [0.529, null],
  [0.548, high],
  [1, ahead],
]
const landings = [0.252, 0.357, 0.462]

function perform(s, mark, arrival, departure, frame, lean, size = s.size) {
  if (s.p < arrival || s.p >= departure) {
    // Short push-off into a steady run. A second full easing curve here
    // used to make the elf sprint across the far clearing.
    const u = beat(s.p, departure, 1)
    const run = (u < 0.16 ? (u * u) / 0.32 : u - 0.08) / 0.92
    const t = beat(s.p, 0, arrival)
    const x =
      s.p < arrival ? mix(-0.55 * s.size, mark, t * (1 + t - t * t)) : mix(mark, s.w + 0.62 * size, run)
    const step = cycle((x - mark) / Math.max(size * 0.9, s.w / 18) + 0.375)
    const rock = 2.7 * Math.sin(turn * 2 * (step - 0.375))
    pose(s, 'hero', 'elf', Math.floor(4 * step), x, size, rock)
    return [mark + 0.26 * size, s.floor - 0.56 * size, mark]
  }
  const point = pose(s, 'hero', 'elf', frame, mark, size, lean)
  // While seated on the parcel, props follow the same slope as the boots.
  return [...point(...bows[frame - skyward]), point(160, 160)[0]]
}

export function juggle(s, toys) {
  const { p, size, stop } = s
  const mark = stop - 0.16 * size
  // Follow one high throw at a time instead of snapping the head to
  // every incoming toy. The body still cushions all eight beats.
  const toss = beat(p, 0.218, 0.66) * (8 / 3)
  const catchBeat = cycle(toss * 3)
  // Track the first ball twice, then the third on its way to the final catch.
  // Its higher arc warrants lifting the chin earlier and holding it longer.
  const finalThrow = toss >= 1.82
  const focus = finalThrow ? toss - 5 / 3 : cycle(toss)
  const look = Math.abs(focus - 0.49) < (finalThrow ? 0.29 : 0.24) ? skyward : high
  const face = timedPose(p, juggling, look)
  const lean = 4 * arc(beat(catchBeat, 0, 0.52)) - 2.8 * arc(beat(catchBeat, 0.52, 1))
  const [bx, by, origin] = perform(s, mark, 0.185, 0.71, face, lean)
  // Stagger the throws by a third of a flight. A rising toy passes
  // outside a falling one. Each catches on the bow before its next throw.
  toys.forEach((art, i) => {
    const time = toss - i / 3
    if (time <= 0 || time >= 2) return
    const flight = cycle(time)
    const air = beat(flight, 0.045, 0.93)
    const up = arc(air)
    const visible = ease(time * 9) * ease((2 - time) * 9)
    s.prop(
      'toss' + i,
      art,
      mix(bx + size * 0.069, mark + 0.49 * size, up) + size * 0.194 * Math.sin(turn * air),
      mix(by, s.floor - size * (1.45 + i * 0.145), up) - 0.079 * size,
      size * 0.207,
      360 * air,
      visible,
      mix(origin, mark, up),
    )
  })
  // Second ball meets the bow at the end of its first flight.
  s.cue('bells', 0.218 + (0.442 * (1 / 3 + 0.93)) / (8 / 3))
}

export function mail(s) {
  const { p, size, stop, w, floor } = s
  const mark = stop - 0.19 * size
  const reach = 0.34
  const release = 0.46
  const catchLean = 5 * arc(beat(p, reach, 0.394)) - 3 * arc(beat(p, 0.406, release))
  const fly = beat(p, release, 0.91)
  // On wide screens the letter quickly travels out in front. Raise the
  // chin for the steep throw, holding the pose across the whole beat.
  const launchX = mark + size * 0.362
  const launchY = floor - size * 0.671
  const airX = mix(launchX, w + size, ease(fly))
  const airY = mix(launchY, floor - 1.08 * size, fly) - size * 0.87 * arc(fly)
  const rising = w - launchX < 7 * size
  const face = timedPose(p, delivery, rising ? skyward : high)
  const [bx, by, origin] = perform(s, mark, 0.19, 0.56, face, catchLean)
  const land = beat(p, 0.025, reach)
  const curl = Math.sin(turn * land * 1.6) * (1 - land)
  // Once launched, the envelope leaves from the extended hands. The
  // next walking pose can no longer pull it back towards the runner.
  const lx = fly ? airX : mix(mark + size * 0.56, bx + size * 0.093, ease(land)) + size * 0.32 * curl
  const ly = fly ? airY : mix(floor - 2.2 * size, by - size * 0.03, land * land) - size * 0.15 * curl
  s.prop(
    'letter',
    'mail',
    lx,
    ly,
    0.233 * size,
    -6 + 56 * curl + 360 * ease(fly) + catchLean,
    ease(p / 0.065),
    mix(origin, lx, ease(fly * 3)),
  )
  s.cue('wave', release)
}

export function tower(s) {
  const { p, floor, stop, w } = s
  const size = Math.min(s.size, stop * 1.17)
  const mark = stop - size * 0.332
  const stack = mark + 0.638 * size
  const wobble = beat(p, 0.461, 0.565)
  const recoil = arc(beat(p, 0.48, 0.625))
  // Check each box as it lands, then spot the next one above. The
  // second and third land higher, so the gaze no longer drops to the snow.
  const target = p < landings[0] + 0.041 ? 0 : p < landings[1] + 0.036 ? 1 : 2
  // Follow the top parcel through its first bounce, then the last
  // parcel as it leaves the stack. Raise the eyes before starting to run.
  let face = ahead
  let flinch = 0
  // First compress on impact, then tip the top parcel away. Launch in
  // reverse order so that the base never passes through a falling box.
  let base = floor
  for (let i = 0; i < 3; i++) {
    const key = 'parcel' + i
    const d = size * (0.46 - i * 0.04)
    const at = landings[i]
    const drop = beat(p, at - 0.18, at)
    const settle = beat(p, at, at + 0.08)
    const roll = beat(p, 0.626 - i * 0.057, 0.856 - i * 0.057)
    const fall = beat(roll, 0, 0.32)
    const hop = beat(roll, 0.32, 0.49)
    const tilt = i * Math.sin(turn * wobble) * arc(wobble)
    const bottom = d * (i === 1 ? 0.43 : 0.47)
    const x = mix(stack, w + size, roll) + size * 0.046 * tilt
    const rest = base - bottom
    const y =
      mix(-d, mix(rest, floor - bottom, fall * fall), drop * drop) -
      size * (0.07 * arc(settle) + 0.15 * arc(fall) + 0.058 * arc(hop))
    flinch += arc(beat(p, at, at + 0.052))
    if (i === target && !roll) {
      // Lead the actual fall by a few frames. The sky can be much
      // taller relative to the elf on a phone than in landscape.
      const aim = mix(y, rest, ease(beat(p, at - 0.044, at - 0.011)))
      const elevation = (floor - aim) / size
      face = elevation > 1.65 ? skyward : elevation > 0.82 ? high : elevation > 0.38 ? ahead : down
    }
    if (i === 0 && p >= 0.566 && x - mark < size * 1.4) face = down
    if (i === 2 && roll) {
      // The top box rolls out first. On wide stages it is already far
      // away while still airborne. Only dip for the nearby base.
      const close = x - mark < size * 1.4
      if (close && floor - y > size * 0.82) face = high
    }
    const skid = beat(roll, 0.49, 1)
    const angle = tilt * 7 + 270 * fall + 90 * hop + 6 * Math.sin(skid * turn * 2) * (1 - skid)
    if (drop > 0) parcel(s, key, i === 1 ? 'box' : 'gift', x, y, d, angle, 1, i ? ease(fall) : drop)
    // Allow the next box to seat on the lid, covering only the ribbon.
    base = rest - d * (i === 1 ? 0.325 : 0.263)
  }
  perform(s, mark, 0.18, 0.67, face, -8 * recoil + 3 * flinch, size)
  s.cue('bells', landings[2]) // The last parcel lands.
}

// A skating stroke, an intentional glance and a jump are separate
// actions. Only the free glide changes frames according to distance.
const watchIce = 4,
  behind = 5,
  crouch = 6,
  spring = 7,
  tuck = 8,
  extend = 9
const jump = [
  [-0.74, null],
  [-0.225, behind],
  [-0.094, crouch],
  [0, 2],
  [0.235, spring],
  [0.625, tuck],
  [1, extend],
  [1.095, crouch],
  [1.19, watchIce],
  [1.32, 2],
]
function skate(s, x, phase, { ground = s.floor, width = s.size, lean = 0, lift = 0, frame } = {}) {
  const stroke = phase < 0.21 ? 2 : phase < 0.46 ? 0 : phase < 0.76 ? 1 : 3
  pose(s, 'skater', 'penguin', frame ?? stroke, x, width, lean, lift, ground)
}

export function bells(s) {
  const { stop, floor, size, w } = s
  const p = track(s)
  const x = mix(-size * 0.63, w + size * 0.63, p)
  const markers =
    stop > size * 1.64
      ? [stop - 0.63 * size, stop + 0.63 * size, w - stop - 0.63 * size, w - stop + 0.63 * size]
      : [stop, w - stop]
  let weave = 0,
    watch = 0
  function bellsOnLane(front) {
    for (const [i, at] of markers.entries()) {
      const ahead = i % 2 === 0
      if (ahead !== front) continue
      const dx = (x - at) / size
      const ring = beat(dx, -0.07, 1.14)
      const bounce = 0.096 * size * arc(beat(ring, 0.15, 0.52))
      const d = 0.29 * size
      const ground = floor - (front ? 0 : 0.31 * size)
      const key = 'bell' + i
      const angle = 36 * Math.sin(ring * turn * 2) * (1 - ring) ** 2
      // The bell rolls along its curved lip while the clapper stays above it.
      const tilt = Math.sin((angle * turn) / 360)
      const depth = 0.494 + 0.07 * Math.abs(tilt)
      s.ground?.(
        key,
        at + d * (0.008 + 0.11 * tilt),
        ground,
        d * (0.41 - 0.35 * Math.abs(tilt)),
        bounce,
        fade(p),
        at,
      )
      s.prop(key, 'bell', at, ground - depth * d - bounce, d, angle, fade(p))
    }
  }
  for (const [i, at] of markers.entries()) {
    // Read the bell in front of the beak, then look through the turn.
    // The rear lane is higher, so it needs less downward pitch.
    const distance = (at - x) / size
    const glance = ease(beat(distance, 0.11, 0.36)) * ease(beat(distance, 0.86, 0.61))
    watch = Math.max(watch, glance * (i % 2 === 0 ? 1 : 0.72))
    weave += (i % 2 === 0 ? 1 : -1) * ease(1 - Math.abs(x - at) / (0.96 * size))
  }
  bellsOnLane(false)
  skate(s, x, cycle((x - stop) / (1.46 * size)), {
    width: size * (0.92 - 0.075 * weave),
    ground: floor - 0.176 * size * (1 + weave),
    lean: weave * (7 - 5 * watch) + 4 * watch,
    frame: watch > 0.18 ? watchIce : undefined,
  })
  bellsOnLane(true)
  if (x >= markers[0]) s.cue('bells', 0)
}

// On a narrow screen keep the landing visible, and cap the time
// airborne. Stretching a normal jump across the whole clearing would
// leave both animals floating for three seconds in portrait.
function finish(s, entry, span) {
  const runout = 0.76
  const size = Math.min(s.size, s.stop * 1.065)
  // Give the landing its own stretch of level snow before the path
  // curves up behind the gramophone. Otherwise the ball climbs into
  // the descending skate on a right-hand entrance.
  const bank =
    s.side === 'right' && s.rail && s.gramophone
      ? Math.min(s.stop + 0.42 * size, s.gramophone.left + 0.87 * size)
      : 0
  const stop = Math.max(s.stop, size * (0.725 + runout), bank)
  const path = s.w + 2 * entry * size
  const at = (s.w - stop + entry * size) / path
  const half = (Math.min(span, stop / size - runout) * size) / path
  const t = track(s)
  const air = Math.min(half, 0.069 * trackPace(s))
  const p =
    t < at - air
      ? ((at - half) * t) / (at - air)
      : t > at + air
        ? mix(at + half, 1, beat(t, at + air, 1))
        : at + ((t - at) * half) / air
  return { size, stop, path, at, half, p, x: path * p - entry * size }
}

export function race(s) {
  const { w, floor } = s
  const { size, stop, path, at, half, p, x } = finish(s, 1.11, 1.09)
  // Both runners are still moving forward when the skater passes under
  // the rabbit. Keep the overtake centred in the far clearing.
  const before = at - half,
    after = at + half
  const pass = beat(p, before, after)
  const margin = 0.57 * size
  const lead = mix(margin, -margin, ease(pass))
  // Divide both the approach and the run-out into ordinary bounds.
  // The leap itself has a linear path so the rabbit can plant both
  // feet at either end while the skater accelerates underneath.
  const jumping = p >= before && p <= after
  const from = p < before ? 0 : after
  const to = p < before ? before : 1
  const count = Math.max(1, Math.round(((to - from) * path) / size / 1.15))
  const stride = jumping ? 2 * (half * path - margin) : ((to - from) * path) / count
  const phase = jumping ? pass : cycle(beat(p, from, to) * count)
  const runner = jumping ? w - stop + (pass - 0.5) * stride : x + lead
  hop(s, runner, phase, jumping ? 1.275 : 0.44, size * 0.8, floor - 0.085 * size, 0, stride)
  // Hold the upward stroke while the rabbit clears the headphones.
  // Its lead changes faster than its distance along the track, so wait
  // for it to clear the shoulder before turning, even on a short leap.
  const spot = ease(beat(pass, 0.08, 0.37)) * ease(beat(pass, 0.603, 0.538))
  const distance = (x - (w - stop)) / size
  const lookBack =
    ease(beat(-lead / size, 0.16, 0.45)) * ease(beat(distance, Math.min(0.96, stop / size - 0.97), 0.39))
  skate(s, x - lead, cycle((x - lead) / size / 1.48), {
    width: size,
    lean: -12 * spot + 3 * Math.sin((turn * x) / size / 1.48) * (1 - spot) + 4 * lookBack,
    frame: lookBack > 0 ? behind : pass > 0.08 && pass < 0.6 ? 1 : undefined,
  })
  if (p >= at) s.cue('frost', 0)
}

export function avalanche(s) {
  const { size, path, at, half, p, x } = finish(s, 0.63, 1.03)
  const growth = at - half
  const over = beat(p, growth, at + half)
  // The snowball steadily closes the gap. Integrate distance over
  // circumference while it grows, then pass beneath the tucked blades.
  const d = size * mix(0.34, 0.81, clamp(p / growth))
  const extra = 2.04 * size * ease(over)
  const gain = 0.34 * size
  const bx = x - 1.02 * size - gain * (1 - clamp(p / growth)) + extra
  const turns =
    ((path * growth + gain) * Math.log(d / (0.34 * size))) / (Math.PI * 0.47 * size) +
    (Math.max(0, p - growth) * path + extra) / (Math.PI * d)
  // Look back before loading the knees. Look down at the snowball
  // in flight, then pick the landing spot before extending the skates.
  const t = (p - growth) / (2 * half)
  const frame = timedPose(t, jump)
  // Correct the centre of mass as the skates pull up under the body.
  const feet = frame === tuck ? 0.092 : frame === spring ? -0.064 : 0
  const lift = size * Math.max(0, 0.965 * arc(over) + feet)
  const lean =
    5 * arc(beat(t, -0.225, -0.055)) + arc(over) * (-14 + 31 * over) + 6 * arc(beat(t, 0.95, 1.095))
  skate(s, x, cycle(x / (1.44 * size)), { width: size, frame, lift, lean })
  packedSnow(s, 'drift', bx, d, 360 * turns)
  if (p >= at) s.cue('frost', 0)
}
