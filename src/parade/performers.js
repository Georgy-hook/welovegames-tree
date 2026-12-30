import { arc, clamp, ease, mix } from './math.js'
import { parcel } from './sky.js'
import {
  bankRise,
  bankInset,
  beat,
  cycle,
  driftPastHorn,
  fade,
  windRoute,
  packedSnow,
  pose,
  track,
  trackPace,
  turn,
} from './forestMotion.js'
import { hop } from './rabbit.js'
import { bellFoot, bladePitch } from './performerSoles.js'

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
  // The first ball leaves the ribbon at .2255. Unbend through the
  // neutral drawings, then hold the push through the start of flight.
  [0.194, down],
  [0.205, bend],
  [0.215, down],
  [0.225, high],
  [0.244, push],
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
  [0.326, ahead],
  [0.34, down],
  [0.369, bend],
  [0.432, down],
  [0.444, ahead],
  [0.473, push],
  [0.492, high],
  [0.529, null],
  [0.548, high],
  [1, ahead],
]
const landings = [0.252, 0.357, 0.462]

// The hands jump up to 52 source pixels between drawings. Interpolate the
// point of contact across each cut so the prop continues moving at 60+ Hz.
function ribbon(p, keys, rest) {
  for (let i = 0; i < keys.length - 1; i++) {
    const [cut, before] = keys[i]
    const [next, after] = keys[i + 1]
    const span = Math.min(0.009, (next - cut) / 2, (cut - (keys[i - 1]?.[0] ?? 0)) / 2)
    if (Math.abs(cut - p) > span) continue
    const from = bows[(before ?? rest) - skyward]
    const to = bows[(after ?? rest) - skyward]
    const t = ease(beat(p, cut - span, cut + span))
    return [mix(from[0], to[0], t), mix(from[1], to[1], t)]
  }
  return bows[timedPose(p, keys, rest) - skyward]
}

function perform(s, mark, arrival, departure, frame, lean, bow, size = s.size, station) {
  const tap = s.tap?.('hero')
  // The hands and the ribbon must bow with the elf. Rejoin the throw
  // before the letter switches to its independent flight.
  const free = s.id === 'elf-mail' ? ease(Math.abs(s.p - 0.46) / 0.022) : 1
  const nod = tap ? (4.8 * tap.pulse - 1.3 * tap.side * tap.swing) * free : 0
  if (s.p < arrival || s.p >= departure) {
    // Short push-off into a steady run. A second full easing curve here
    // used to make the elf sprint across the far clearing.
    const u = beat(s.p, departure, 1)
    const run = (u < 0.16 ? (u * u) / 0.32 : u - 0.08) / 0.92
    const t = beat(s.p, 0, arrival)
    const x =
      s.p < arrival ? mix(-0.55 * s.size, mark, t * (1 + t - t * t)) : mix(mark, s.w + 0.62 * size, run)
    const stride = Math.max(size * 0.9, s.w / 18)
    const step = cycle((x - mark) / stride + 0.375)
    const frame = Math.floor(4 * step)
    // Register the whole boot during stance, including the instant the elf
    // goes from running to standing. Travel between prints while airborne.
    const swing = cycle(2 * (step - 0.375))
    const air = beat(swing, 0.11, 0.89)
    const at = x + (air - swing) * stride * 0.5
    // Measured centre above the loaded boot is 161/160 px on the two
    // stances, but only 150/154 px in the split drawings. Keep the torso
    // travelling up through those cuts instead of stamping down in mid-air.
    const stretch = frame === 0 ? 10.5 : frame === 2 ? 6.5 : 0
    const lift = size * (0.055 * arc(air) + stretch / 320)
    const rock = -2.7 * Math.sin(turn * air) + nod * arc(air)
    const print = at + ((frame === 1 ? 4.5 : -22) * size) / 320
    // On the split drawings the chest is at 160/161, versus 163/167
    // over the two stances. Re-register it only while both boots are up.
    const forward = frame === 0 ? mix(7, 3, air) : frame === 2 ? mix(2, 6, air) : 0
    // Approach the parcel stack along its own contour. On a slope, the
    // old path put the first landed box at eye level instead of boot level.
    // Fade the offset over more than 1.5 times its length. This keeps
    // the sampled lane moving forward even on the way out of the stack.
    const lane =
      station == null ? at : at + (station - mark) * ease(1 - Math.abs(at - mark) / (1.2 * size))
    pose(
      s,
      'hero',
      'elf',
      frame,
      at + (size * forward) / 320,
      size,
      rock,
      lift,
      s.floor,
      1,
      1,
      lift ? undefined : print,
      lane,
    )
    return [mark + 0.26 * size, s.floor - 0.56 * size, mark]
  }
  const print = mark + (4.5 * size) / 320
  const point = pose(
    s,
    'hero',
    'elf',
    frame,
    mark,
    size,
    // Prevent the final catch plus a click from rolling off the boot.
    lean + nod * (1 - 0.56 * ease(lean / 5)),
    0,
    s.floor,
    1,
    1,
    print,
    station ?? mark,
  )
  // While seated on the parcel, props follow the same slope as the boots.
  if (bow) return [...point(...bow), point(160, 160)[0]]
}

export function juggle(s, toys) {
  const { p, size, stop } = s
  const mark = Math.max(stop - 0.16 * size, bankInset(s) + 0.325 * size)
  // Follow one high throw at a time instead of snapping the head to
  // every incoming toy. The body still cushions all eight beats.
  const toss = beat(p, 0.218, 0.66) * (8 / 3)
  const catchBeat = cycle(toss * 3)
  // Track the first ball twice, then the third on its way to the final catch.
  // Its higher arc warrants lifting the chin earlier and holding it longer.
  const finalThrow = toss >= 1.82
  const focus = finalThrow ? toss - 5 / 3 : cycle(toss)
  const lookingUp = finalThrow ? focus > 0.2 : Math.abs(focus - 0.49) < 0.24
  const look = lookingUp ? skyward : high
  const face = timedPose(p, juggling, look)
  const lean = 4 * arc(beat(catchBeat, 0, 0.52)) - 2.8 * arc(beat(catchBeat, 0.52, 1))
  const [bx, by, origin] = perform(s, mark, 0.185, 0.71, face, lean, ribbon(p, juggling, look))
  // On the narrow bank, throw upward instead of into the lower boughs.
  // Move both sides of the arc together to preserve the catch and pass.
  const room = (s.w / 2 - (s.treeWidth ?? 0) * 0.33 - mark) / size
  const arcX = Math.max(0.27, Math.min(0.49, room - 0.25))
  // Stagger the throws by a third of a flight. A rising toy passes
  // outside a falling one. Each catches on the bow before its next throw.
  toys.forEach((art, i) => {
    const time = toss - i / 3
    if (time <= 0 || time >= 2) return
    if (time >= 0.93) s.sound?.('glass', bx, 0.55, 0.97 + i * 0.06, i)
    const flight = cycle(time)
    const air = beat(flight, 0.045, 0.93)
    const up = arc(air)
    // Once clear of the ribbon the toy has its own trajectory. A change
    // of gaze or a dip to catch another toy cannot tug it out of the air.
    const free = ease(up / 0.54)
    const handX = mix(bx + size * 0.069, mark + size * 0.325, free)
    const handY = mix(by, s.floor - size * 0.58, free)
    const visible = ease(time * 9) * ease((2 - time) * 9)
    s.prop(
      'toss' + i,
      art,
      mix(handX, mark + arcX * size, up) + size * 0.194 * Math.sin(turn * air),
      mix(handY, s.floor - size * (1.45 + i * 0.145), up) - 0.079 * size,
      size * 0.207,
      360 * air,
      visible,
      mix(origin, mark, free),
    )
  })
  // Second ball meets the bow at the end of its first flight.
  s.cue('bells', 0.218 + (0.442 * (1 / 3 + 0.93)) / (8 / 3))
}

export function mail(s) {
  const { p, size, stop, w, floor } = s
  const mark = Math.max(stop - 0.19 * size, bankInset(s) + 0.23 * size)
  const reach = 0.34
  const release = 0.46
  const catchLean = 5 * arc(beat(p, reach, 0.394)) - 3 * arc(beat(p, 0.406, release))
  const fly = beat(p, release, 0.91)
  // On wide screens the letter quickly travels out in front. Raise the
  // chin for the steep throw, holding the pose across the whole beat.
  const [u, v] = bows[push - skyward]
  const launchX = mark + size * ((u - 160) / 320 + 0.093)
  const launchY = floor - size * ((300 - v) / 320 + 0.03)
  const airX = mix(launchX, w + size, ease(fly))
  const airY = mix(launchY, floor - 1.08 * size, fly) - size * 0.87 * arc(fly)
  const rising = w - launchX < 7 * size
  const look = rising ? skyward : high
  const face = timedPose(p, delivery, look)
  const [bx, by, origin] = perform(s, mark, 0.19, 0.56, face, catchLean, ribbon(p, delivery, look))
  const land = beat(p, 0.025, reach)
  const curl = Math.sin(turn * land * 1.6) * (1 - land)
  // Once launched, the envelope leaves from the extended hands. The
  // next walking pose can no longer pull it back towards the runner.
  const grip = ease(beat(p, 0.29, reach))
  const targetX = mix(mark + size * 0.345, bx + size * 0.093, grip)
  const targetY = mix(floor - size * 0.57, by - size * 0.03, grip)
  const lx = fly ? airX : mix(mark + size * 0.56, targetX, ease(land)) + size * 0.32 * curl
  const ly = fly ? airY : mix(floor - 2.2 * size, targetY, land * land) - size * 0.15 * curl
  const lane = mix(fly ? mark : origin, lx, ease(fly * 3))
  const width = 0.233 * size
  s.prop(
    'letter',
    'mail',
    land < 1 ? driftPastHorn(s, lx, ly, width, mark + size * 0.345, targetY, lane) : lx,
    fly ? windRoute(s, lx, ly, width, lane) : ly,
    width,
    -6 + 56 * curl + 360 * ease(fly) + catchLean,
    ease(p / 0.065),
    lane,
  )
  if (p >= reach) s.sound?.('rustle', lx, 0.66)
  s.cue('wave', release, 'whoosh', lx)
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
    if (p >= at) s.sound?.(i ? 'bounce' : 'land', stack, 0.71 - i * 0.08, 0.92 + i * 0.11, i)
    const drop = beat(p, at - 0.18, at)
    // Each bounce ends before the next impact or the start of the roll.
    const settle = beat(p, at, at + 0.044)
    const rebound = beat(p, at + 0.044, at + 0.062)
    const roll = beat(p, 0.626 - i * 0.057, 0.856 - i * 0.057)
    const fall = beat(roll, 0, 0.32)
    const hop = beat(roll, 0.32, 0.49)
    const tilt = i * Math.sin(turn * wobble) * arc(wobble)
    const bottom = d * (i === 1 ? 0.43 : 0.47)
    const x = mix(stack, w + size, roll) + size * 0.046 * tilt
    const rest = base - bottom
    const y =
      mix(-d, mix(rest, floor - bottom, fall * fall), drop * drop) -
      size *
        (0.045 * arc(settle) + (i < 2 ? 0.0075 * arc(rebound) : 0) + 0.15 * arc(fall) + 0.058 * arc(hop))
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
    if (drop > 0 && roll < 1) {
      const drift = drop < 1 ? driftPastHorn(s, x, y, d, stack, rest) : x
      parcel(
        s,
        key,
        i === 1 ? 'box' : 'gift',
        drift,
        y,
        d,
        angle,
        1,
        i ? ease(fall) : drop,
        roll ? x : stack,
      )
    }
    // Allow the next box to seat on the lid, covering only the ribbon.
    base = rest - d * (i === 1 ? 0.325 : 0.263)
  }
  perform(s, mark, 0.18, 0.67, face, -8 * recoil + 3 * flinch, null, size, stack)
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
  [0.038, 2],
  [0.235, spring],
  [0.625, tuck],
  [0.976, extend],
  [1.095, crouch],
  [1.19, watchIce],
  [1.32, 2],
]
// The chest shifts by up to 21 source pixels between strokes. Keep
// it over the blade track. In flight, register the chest vertically
// as well, relative to the lowest blade in each drawing.
const skatingX = [14, 13, 0, 7, -3, -5, -6, -4, 7, -12]
const aboveBlade = { 2: 130, [crouch]: 125, [spring]: 164, [tuck]: 126, [extend]: 147 }
function skate(
  s,
  x,
  phase,
  { ground = s.floor, width = s.size, lean = 0, lift = 0, strokeWeight = 1, frame } = {},
) {
  const stroke = phase < 0.25 ? 2 : phase < 0.5 ? 0 : phase < 0.75 ? 1 : 3
  // Press into the push and open the chest on the long glide. Fade the
  // stroke out while the skater tracks a target or prepares to jump.
  const drive = 2.6 * Math.sin(turn * (phase - 0.05))
  const drawing = frame ?? stroke
  // Keep the trailing blade clear in the push pose. A steeper backward
  // lean would suddenly move the track almost half a skater behind him.
  const tap = s.tap?.('skater')
  let pitch = lean + drive * strokeWeight
  // Keep the blade on the ice during the deep bank of the overtake.
  if (tap) pitch -= 5.8 * tap.side * tap.swing * ease((10 - Math.abs(pitch)) / 7)
  pose(
    s,
    'skater',
    'penguin',
    drawing,
    x + (width * skatingX[drawing]) / 320,
    width,
    bladePitch(drawing, pitch),
    lift,
    ground,
    1,
    1,
    lift ? undefined : x,
    x,
  )
}

export function bells(s) {
  const { floor, size, w } = s
  const stop = Math.max(s.stop, bankInset(s) + 0.34 * size)
  const p = track(s)
  const x = mix(-size * 0.63, w + size * 0.63, p)
  // Keep the outside bell clear of pinned chat. The four markers still
  // alternate on the near and far lanes at the new spacing.
  const inside = w / 2 - (s.treeWidth ?? 0) * 0.39 - stop - 0.165 * size
  const spacing = Math.max(
    size * 0.32,
    Math.min(size * 0.63, inside, (s.dock ?? w) - w + stop - size * 0.24),
  )
  const markers =
    stop > size * 1.64
      ? [stop - spacing, stop + spacing, w - stop - spacing, w - stop + spacing]
      : [stop, w - stop]
  let weave = 0,
    watch = 0,
    from = -Infinity,
    to = Infinity,
    looking = false
  function bellsOnLane(front) {
    for (const [i, at] of markers.entries()) {
      const ahead = i % 2 === 0
      if (ahead !== front) continue
      const dx = (x - at) / size
      const ring = beat(dx, -0.07, 1.14)
      const bounce = 0.096 * size * arc(beat(ring, 0.15, 0.52))
      const d = 0.29 * size
      // The rear bell passes behind a wing, below the beak even while
      // the skater dips its head to read the next turn.
      const ground = floor - (front ? 0 : 0.21 * size)
      const key = 'bell' + i
      if (dx >= 0) s.sound?.('bell', at, 0.64, front ? 1 : 1.08, key)
      const swing = 36 * Math.sin(ring * turn * 2) * (1 - ring) ** 2
      const tap = s.tap?.(key)
      const angle = tap ? Math.max(-45, Math.min(45, swing - 22 * tap.side * tap.swing)) : swing
      // The slalom markers rock on their rims. Turn about the base of the
      // bell instead of the loop, sampling the same snow lane for both.
      const foot = bellFoot(angle, d)
      const base = tap ? bellFoot(swing, d) : foot
      const contact = at + base.x + d * 0.46 * Math.sin((swing * turn) / 360)
      const center = contact - foot.x
      s.ground?.(key, contact, ground, foot.width, bounce, fade(p), at)
      s.prop(key, 'bell', center, ground - foot.depth - bounce, d, angle, fade(p), at)
    }
  }
  for (const [i, at] of markers.entries()) {
    // Read the bell in front of the beak, then look through the turn.
    // The rear lane is higher, so it needs less downward pitch.
    const distance = (at - x) / size
    // Keep an entire stroke on each side of a glance. Without these
    // limits the last drawing could appear for less than a single frame.
    if (distance > 0.77) to = Math.min(to, at - 0.77 * size)
    else if (distance < 0.17) from = Math.max(from, at - 0.17 * size)
    else looking = true
    const glance = ease(beat(distance, 0.11, 0.36)) * ease(beat(distance, 0.86, 0.61))
    watch = Math.max(watch, glance * (i % 2 === 0 ? 1 : 0.72))
    weave += (i % 2 === 0 ? 1 : -1) * ease(1 - Math.abs(x - at) / (0.96 * size))
  }
  bellsOnLane(false)
  const stride = 1.46 * size
  const gap = to - from
  const reading = looking || gap < 0.07 * size
  let phase = 0
  if (!reading) {
    // One bank may be the first or the last mark. Anchor those two
    // runs directly to the nearest glance instead of the screen edge.
    if (!Number.isFinite(from)) phase = (x - to) / stride
    else if (!Number.isFinite(to)) phase = (x - from) / stride
    else {
      const poses = Math.max(1, Math.round((4 * gap) / stride))
      phase = ((x - from) * poses) / (4 * gap)
    }
  }
  skate(s, x, cycle(phase), {
    width: size * (0.92 - 0.075 * weave),
    ground: floor - 0.176 * size * (1 + weave),
    lean: weave * (7 - 5 * watch) + 4 * watch,
    strokeWeight: reading ? 0 : ease(Math.min(x - from, to - x) / (size * 0.16)),
    frame: reading ? watchIce : undefined,
  })
  bellsOnLane(true)
  if (x >= markers[0]) s.cue('bells', 0)
}

// On a narrow screen keep the landing visible, and cap the time
// airborne. Stretching a normal jump across the whole clearing would
// leave both animals floating for three seconds in portrait.
function finish(s, entry, span) {
  const size = Math.min(s.size, s.stop * 1.065)
  // Hold a little snow for the glance after the pass as well as for the
  // landing itself. Leave room on the other side for the low branches.
  const inner = s.w / 2 - (s.treeWidth ?? 0) * (bankInset(s) ? 0.41 : 0.35) - 0.24 * size
  const extra = Math.min(bankInset(s) * 0.8, Math.max(0, inner - 1.485 * size))
  const runout = 0.76 + extra / size
  // Give the landing its own stretch of level snow before the path
  // curves up behind the gramophone. Otherwise the ball climbs into
  // the descending skate on a right-hand entrance.
  const bank =
    s.side === 'right' && s.rail && s.gramophone && s.stop > s.gramophone.left
      ? Math.min(s.stop + 0.42 * size, s.gramophone.left + 0.87 * size)
      : 0
  const stop = Math.max(s.stop, size * (0.725 + runout), bank, bankInset(s) + 1.16 * size)
  const path = s.w + 2 * entry * size
  const at = (s.w - stop + entry * size) / path
  // The snowball rolls independently of the skater. If the edge is
  // close, jump higher than far so the landing remains in frame.
  const stride =
    s.id === 'penguin-avalanche' ? Math.max(0.44, ((stop - bankInset(s)) / size - 0.33) / 1.38) : span
  const half = (Math.min(span, stop / size - runout, stride) * size) / path
  // The quick stretch through the fir must finish before the pass.
  // Otherwise the rabbit can land before the skater is out of cover.
  const pace = Math.max(trackPace(s), Math.min(1, (1 - at + half) / 0.36))
  const t = track(s, pace)
  const air = Math.min(half, 0.069 * pace)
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
  const height = jumping ? 1.275 + 0.75 * bankRise(s, w - stop, size) : 0.44
  hop(s, runner, phase, height, size * 0.8, floor - 0.085 * size, 0, stride)
  // Hold the upward stroke while the rabbit clears the headphones.
  // Its lead changes faster than its distance along the track, so wait
  // for it to clear the shoulder before turning, even on a short leap.
  const spot = ease(beat(pass, 0.08, 0.37)) * ease(beat(pass, 0.603, 0.538))
  const distance = (x - (w - stop)) / size
  const lookEnd = Math.min(0.96, Math.max(0.31, (stop - bankInset(s)) / size - 0.97))
  const lookBack =
    ease(beat(-lead / size, 0.16, 0.45)) * ease(beat(distance, lookEnd, Math.min(lookEnd - 0.125, 0.39)))
  // Finish the last full stroke as the rabbit lifts and start the next
  // one only when the skater has finished looking over its shoulder.
  const approach = ((p - before - 0.08 * 2 * half) * path) / size
  const stroke = pass < 0.5 ? approach : distance - lookEnd
  skate(s, x - lead, cycle(stroke / 1.48), {
    width: size,
    lean: -12 * spot + 4 * lookBack,
    strokeWeight: (1 - spot) * (1 - lookBack),
    frame: lookBack > 0 ? behind : pass >= 0.08 && pass < 0.6 ? 1 : undefined,
  })
  if (p >= at) s.cue('frost', 0, 'whoosh', runner)
}

export function avalanche(s) {
  const { size, stop, path, at, half, p, x } = finish(s, 0.63, 1.03)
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
  // Stretch into takeoff without pinning a blade below the ice for the
  // first part of the jump. Offset the tucked blades to keep the body on its arc.
  const airborne = over > 0 && over < 1
  const bank = airborne ? bankRise(s, s.w - stop, size) : 0
  let rise = (1.04 + 0.32 * bank) * arc(over)
  if (airborne && s.slope) {
    // The projected snow track bends to clear the gramophone. In flight
    // the body follows a parabola between the launch and landing heights,
    // while shade and powder still measure clearance from the local snow.
    const snow = (u) => s.slope(s.side === 'right' ? s.w - u : u)
    const center = s.w - stop
    const reach = half * path
    const chord = mix(snow(center - reach), snow(center + reach), over)
    rise += (snow(x) - chord) / size
  }
  const lift = airborne
    ? size * Math.max(0, rise + (mix(aboveBlade[2], aboveBlade[crouch], over) - aboveBlade[frame]) / 320)
    : 0
  const lean =
    5 * arc(beat(t, -0.225, -0.055)) + arc(over) * (-14 + 31 * over) + 6 * arc(beat(t, 0.95, 1.095))
  const strokeWeight = 1 - ease(beat(t, -0.91, -0.74)) + ease(beat(t, 1.24, 1.42))
  const stroke = (t - (t < 0 ? jump[0][0] : jump.at(-1)[0])) * 2 * half * path
  skate(s, x, cycle(stroke / (1.44 * size)), {
    width: size,
    frame,
    lift,
    lean,
    strokeWeight,
  })
  packedSnow(s, 'drift', bx, d, 360 * turns)
  if (p >= at) s.cue('frost', 0, 'snowball', bx)
}
