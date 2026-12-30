import { ease, mix, arc, clamp } from './math.js'
import { porchWalk, porchPose } from './keeperDoor.js'
import { onPath } from './clearing.js'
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
const soleY = 0.426

// Both the live rig and the sheet give us the same projected boot centres.
// Undo the keeper camera's pitch and project onto the direction of travel
// (local Z, or X in Window). Sampling the bank under the full dx would also
// count the width of the stance and jerk the body up at each change of foot.
export function keeperFooting(anchor, width, x, stage, groundOffset) {
  if (!anchor?.contacts || !width) return 0
  const [left, right] = anchor.contacts
  const lift = Math.max(left[3], right[3])
  if (!lift) return 0
  const [dx, dy] = left[3] ? right : left
  const pitch = Math.sin(0.061)
  const heading = stage.clip === 'Window' ? Math.PI / 2 - 0.09 : 0.68
  const across = Math.sin(heading)
  const depth = Math.cos(heading)
  const stride = width * (dx * across + ((dy - soleY) * depth) / pitch)
  const centre = x + anchor.dx * width
  const bank = groundOffset(centre + stride * across) - groundOffset(centre)
  // A full swing clears ~0.030 of the canvas. By half-height the other
  // sole already bears his full weight. Waiting longer trails the bank
  // under the planted boot, especially in the long inspection stride.
  const weight = clamp(lift / 0.016)
  const limit = width * 0.02
  return weight * limit * Math.tanh((bank - stride * depth * pitch) / limit)
}

// All targets are in units of one actor canvas, before the stage mirrors
// the whole encounter. Follow the actual crown width as the tree grows.
export function garlandFocus(t, x, y, width, stage) {
  const { w, h, treeWidth = h * 0.77, plant, side, top = 0 } = stage
  const row = 0.36 - 0.2 * ease((t - 2.19) / 0.94) + 0.58 * ease((t - 5.79) / 1.53)
  const radius = 0.04 + 0.33 * row
  // Use the live crown for growth during the act, in snow coordinates.
  const field = stage.game?.fieldCamera
  const crown = field?.plant
  const target = crown
    ? onPath(
        {
          x: crown.left + crown.width * (side === 'right' ? 0.5 + radius : 0.5 - radius),
          y: crown.top + crown.height * row,
        },
        field,
        w,
        top,
        side,
      )
    : {
        x: w * 0.5 - treeWidth * radius,
        y: (plant?.top ?? 0) + (plant?.height ?? h) * row,
      }
  return {
    x: (target.x - x) / width,
    y: (target.y - y) / width,
    weight: ease((t - 2.08) / 0.79) * ease((8.85 - t) / 0.46),
  }
}

// The rig travels relative to a fixed mark. A full walk cycle spans two
// steps. Cut during swing, with the opposite shoe planted at the same
// projected position in both the GLB and the cropped fallback sheets.
// Units: Blender frames at 24 Hz, then screen distance in actor widths.
// Cut the greeting with the ferrule clear of the snow, too. The tea
// sheet has a different cadence, so its matching poses come a frame later.
const forward = { start: 49.5 / 24, cycle: 20 / 24, stride: 0.166463 }
const bringTea = { ...forward, start: 50.5 / 24 }
const back = { start: 258 / 24, cycle: 20 / 24, stride: -0.166463 }
const withTea = { ...back, start: 323.5 / 24 }
// The inspection accelerates out of the turn. Match each swing just
// after toe-off; at its peak only the supporting boot lines up.
const arrive = { start: 30.25 / 24, cycle: 22.125 / 24, stride: 0.347419 }
const leave = { start: 225.5 / 24, cycle: 21.875 / 24, stride: 0.32652 }
const widthFor = ({ size, stop }) => Math.min(256, size * 1.65, stop * 2.3)

// A sapling, leaning fir or gap between boughs can reveal a head or foot
// even when the actor's centre is hidden. Always finish beyond the clip.
// Window walks through the clearing. Tea and Greet turn back in the take.
export function visitorTrip(s) {
  if (s.actor !== 'keeper') return
  const inspect = s.clip === 'Window'
  const first = inspect ? arrive : s.clip === 'Tea' ? bringTea : forward
  const last = inspect ? leave : s.clip === 'Tea' ? withTea : back
  const width = widthFor(s)
  if (!(width > 0)) return s.trip
  const mark = s.stop / width - (inspect ? 0.05 : 0)
  // The lifted teapot reaches farther than the coat. Allow a full extra
  // frame on slow displays so it too is outside the opening at cut time.
  const margin = s.clip === 'Tea' ? 0.42 : 0.28
  const approach = mark + margin - (inspect ? 0.919 : 0.416)
  const retreat = inspect ? s.w / width - mark + margin - 1.039 : mark + 0.28 - 0.416
  const porch =
    s.door &&
    porchWalk(
      s,
      width,
      s.game.valleyDoors?.find((door) => door.name === s.door.name) ?? s.door,
      s.trip?.porch,
    )
  const before = porch?.before ?? Math.max(0, Math.ceil(approach / first.stride))
  const after = Math.max(0, Math.ceil(retreat / Math.abs(last.stride)))
  const extra = before * first.cycle + after * last.cycle
  const original = s.duration / 1000
  // Only walking changes pace. Keep time for the greeting, sip, gaze and
  // half turn even when resizing a portrait phone to a wide landscape.
  const enter = inspect ? ((2.37 - 0.73) * original) / 10.34 : 3.2
  const exit = inspect ? ((11.07 - 9.18) * original) / 10.34 : 2.06
  const rateIn = inspect ? 10.34 / original : 2.49 / 3.2
  const rateOut = inspect ? 10.34 / original : 3.81 / 4.45
  const lead = (before * first.cycle) / rateIn
  const tail = (after * last.cycle) / rateOut
  const walk = enter + exit + lead + tail
  const pace = 1 + Math.min(0.63, extra * 0.036)
  // Stay within the stage guard even on an ultrawide stream overlay.
  const added = Math.min(17.5, Math.max(0, walk / pace - enter - exit))
  const normalStart = ((enter + exit + added) * (enter + lead)) / walk
  const start = s.trip?.start ?? porch?.end ?? normalStart
  const duration = s.trip?.duration ?? Math.round(1000 * (original + added + start - normalStart))
  const finish = start + original - enter - exit
  return { first, last, before, after, duration, start, finish, enter, exit, lead, tail, porch }
}

// Unwrap periodic root motion into one continuous snow path. Offset the
// drawing and all three projected supports by exactly the same distance.
function travel(t, trip, width) {
  if (!trip) return { t, shift: 0 }
  const { first, last, before, after } = trip
  const left = Math.min(before, Math.max(0, Math.ceil((first.start - t) / first.cycle)))
  const right = Math.min(after, Math.max(0, Math.floor((t - last.start) / last.cycle)))
  return {
    t: t + left * first.cycle - right * last.cycle,
    shift: width * (right * last.stride - left * first.stride),
  }
}

function keeper(s) {
  const { id, time, duration, stop } = s
  let floor = s.floor
  const inspect = id === 'keeper-window'
  const tea = id === 'keeper-tea'
  let width = widthFor(s)
  const trip = s.trip
  const beat = (p) =>
    trip ? ((trip.start - trip.enter + (p * duration) / 1000) * 1000) / trip.duration : p
  if (inspect) s.cue('wave', beat(0.51), 'sparkle')
  else if (tea) s.cue('warm', beat(0.39), 'glass')
  else s.cue('bells', beat(0.357), 'bell')

  const end = duration / 1000
  // Sample the original gesture at its original speed, adding walking
  // distance only in the two intervals in which the rig faces the path.
  let clock = time
  if (trip) {
    const { duration, start, finish, enter, exit, lead, tail } = trip
    if (time < start) clock = mix(-lead, enter, time / start)
    else if (time > finish) {
      clock = mix(end - exit, end + tail, (time - finish) / (duration / 1000 - finish))
    } else clock = enter + time - start
  }
  let source,
    x = stop
  if (inspect) {
    // The Window clip already has the shuffle, the turn towards the lights
    // and a second walk. Centre the inspection, allowing for its root offset.
    source = mix(0.73, 11.07, clock / end)
    x -= 0.05 * width
  } else {
    // Keep the entire walk continuous. Even when two strides have
    // identical foot contacts, the hand, cane and teapot poses differ.
    const turn = tea ? 11.38 : 8.38
    const actionEnd = end - 4.45
    if (clock < 3.2) source = mix(1.33, 3.82, clock / 3.2)
    else if (clock < actionEnd) source = mix(3.82, turn, (clock - 3.2) / (actionEnd - 3.2))
    else source = turn + 3.81 * ((clock - actionEnd) / 4.45)
  }
  const porch = trip?.porch && time < trip.start ? porchPose(trip.porch, time) : null
  s.porch = porch
  if (porch) {
    source =
      1.33 -
      trip.first.cycle * trip.before +
      ((2.49 + trip.first.cycle * trip.before) * porch.phase) / trip.porch.count
    x = porch.x
    width = porch.width
    floor = porch.y
  }
  const { t, shift } = travel(source, trip, width)
  if (!porch) x += shift
  const alpha = porch?.alpha ?? 1
  const y = floor - width * soleY
  const tap = s.tap?.('model')
  const focus = inspect ? garlandFocus(source, x, y, width, s) : undefined
  const anchor = s.model(
    x,
    y,
    width,
    t,
    porch?.angle ?? 0,
    porch?.pitch ?? 0,
    0,
    alpha,
    0,
    porch ? { porch, greeting: tap } : tap ? { ...focus, greeting: tap } : focus,
  )
  if (porch && !porch.snow) return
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
      y + (anchor.landingY ?? 0) + dy * width,
      span * width,
      lift * width,
      alpha * (porch?.snow ?? 1),
      feet,
    )
  })
}

function georgy(s) {
  const { clip, time, floor, prop } = s
  const { x, y: path, width, altitude, opacity } = cloudFlight(s)
  // The cloud yields under the touch and springs back as one unit. Sample
  // the existing rider pose at the same time so the glass stays in hand.
  const tap = s.tap?.('model')
  const y = path + (tap ? width * 0.045 * tap.swing : 0)
  // The cloud starts fully offstage. Wait for its centre to enter the
  // opening, which happens at different times on phones and wide screens.
  if (s.p < 0.238 && x >= 0 && opacity > 0.6) s.sound?.('fly', x, 0.9)
  if (s.p >= 0.8) s.sound?.('whoosh', x, 0.45, 0.94)
  const { clipTime, yaw, pitch, roll, bank: lean } = georgyPoseAt(clip, time)
  const bank = lean - (tap ? tap.side * 0.062 * tap.swing : 0)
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
