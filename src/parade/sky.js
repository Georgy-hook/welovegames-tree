import { arc, clamp, ease, mix } from './math.js'

export const sky = {
  'wind-gust': [],
  'santa-gift': ['gift'],
  'santa-bells': ['bell'],
  'santa-star': ['top-gold'],
  'flamingo-glide': [],
  'flamingo-dive': ['heart-toy'],
  'flamingo-santa': ['santa'],
  'airmail-letter': ['mail'],
  'airmail-loop': [],
}

const tau = Math.PI * 2
const degrees = 360 / tau
// Fly faster through the occluded middle of the stage, lingering in each opening.
const pass = (p) => p + (0.26 * Math.sin(2 * tau * p)) / (2 * tau)
const hill = (t) => Math.exp(-t * t)

// Each line has the same stride: reach, fold, collect, push. Changing
// the rider's attention must never reset the animal's feet.
const forward = 6,
  below = 10,
  inspectGift = 14,
  salute = 18
const gallop = (seconds) => 1.92 * seconds + 0.075 * Math.sin(2.4 * seconds)
function greeting(s, at) {
  // Start and finish on the rein. Never cut to a mitten already in the air.
  return Math.floor(gallop(s.time)) === Math.floor(gallop((at * s.duration) / 1000))
}

function carriage(time, y, width, tilt) {
  const beat = gallop(time) % 1
  // The runner floats up a little after the deer extends its legs.
  const rise = Math.cos(tau * (beat - 0.19))
  return { step: Math.floor(beat * 4), y: y - width * 0.008 * rise, tilt: tilt - 0.74 * rise }
}

function sleigh(s, x, y, width, tilt, gaze) {
  const seat = carriage(s.time, y, width, tilt)
  const tap = s.tap?.('sleigh')
  if (tap?.pulse > 0.1) {
    // The delivery sheet has both stages of a nod but no raised mitten.
    // Always use the current hoof phase, including in the escort.
    if (s.id === 'santa-gift') gaze = tap.pulse > 0.6 ? inspectGift : below
    else gaze = salute
  }
  s.sprite('sleigh', 'santa', gaze + seat.step, x, seat.y, width, seat.tilt)
}

// Scale the entire flight, including banks, to the usable sky. The
// parcel still falls all the way to the snow at its original elevation.
function skyHeight(s, reach = 1) {
  const top = Math.min(s.gramophone?.top ?? Infinity, s.lamps?.top ?? Infinity)
  if (!Number.isFinite(top)) return s.h
  const room = Math.max(1, top - s.top - 4)
  return Math.min(s.h, room / reach)
}

// Decide before the entrance, never halfway down a drop. On portrait
// phones the lamps can fill the entire strip between the fir and the edge.
export function deliveryEntrance(id, side, layout) {
  if (side !== 'right' || !layout.lamps || (id !== 'santa-gift' && id !== 'airmail-letter')) return side
  const paper = id === 'airmail-letter'
  const limit = 0.5 * layout.w - 0.32 * layout.treeWidth
  const right = landing({ ...layout, side }, paper)
  if (right.stop + right.width * 0.5 <= limit) return side
  const left = landing({ ...layout, side: 'left' }, paper)
  return left.stop + left.width * 0.5 < right.stop + right.width * 0.5 ? 'left' : side
}

export function landing(s, paper) {
  const { w, h, sideControls, gramophone, lamps } = s
  const stop = sideControls ? s.stop : Math.min(s.stop, Math.max(0.073 * w, 0.5 * w - 0.43 * h))
  const width = Math.min((s.groundSize ?? s.size) * (paper ? 0.4 : 0.46), stop * 1.04)
  const right = s.side === 'right'
  const nearBank = right ? lamps : gramophone
  const farBank = right ? gramophone : lamps
  const limit = farBank ? (right ? w - farBank.right : farBank.left) : Infinity

  // Reserve the entire fall, not just the landing. The box leaves the
  // sleigh to the left of the mark; the letter rocks to both sides.
  const pad = 3
  const radius = 0.71 * width
  if (!nearBank) {
    const edge = limit - radius - pad
    const mark = Math.min(stop, edge)
    return { stop: mark, width, travel: edge - mark }
  }
  const start = right ? w - nearBank.right : (nearBank.left ?? 0)
  const end = right ? w - nearBank.left : nearBank.right
  const rail = s.rail || 0
  const outside = start - rail
  const inside = 0.5 * w - 0.32 * s.treeWidth - end
  const near = stop < end + radius + pad
  if (near && outside > width + 2 * pad && (outside > inside || stop < start)) {
    const d = Math.min(width, (outside - 2 * pad) * 0.6)
    return { stop: rail + outside / 2, width: d, travel: outside / 2 - 0.71 * d - pad }
  }
  // Prefer a slightly smaller parcel over moving it behind the tree
  // when the crown reaches the bell on a portrait screen.
  const d = Math.min(width, Math.max(0.7 * width, (inside - pad) * 0.6))
  const edge = end + 0.71 * d + pad
  const drift = Math.min(d * 0.18, Math.max(0, inside - 1.42 * d - pad) / 2)
  const far = limit - 0.71 * d - pad
  const mark = Math.max(edge, Math.min(far, Math.max(stop, edge + drift)))
  return { stop: mark, width: d, travel: Math.max(0, Math.min(mark - edge, far - mark)) }
}

// Support points measured at the visible corners, lid and bow. The
// letter uses the long side of its 284 x 227 image as object-fit scale.
// Its wax ribbons touch down before the corners of the envelope.
const parcels = {
  gift: [
    313,
    314,
    [
      [164, 306],
      [115, 295],
      [43, 270],
      [21, 180],
      [22, 133],
      [49, 70],
      [80, 39],
      [99, 34],
      [220, 32],
      [244, 40],
      [275, 88],
      [291, 128],
      [285, 170],
      [270, 255],
      [210, 291],
    ],
  ],
  box: [
    418,
    418,
    [
      [210, 390],
      [136, 369],
      [60, 335],
      [34, 194],
      [37, 147],
      [70, 64],
      [104, 23],
      [130, 14],
      [290, 13],
      [316, 26],
      [350, 69],
      [377, 144],
      [374, 194],
      [354, 333],
      [286, 367],
    ],
  ],
  mail: [
    284,
    227,
    [
      [160, 226],
      [194, 221],
      [274, 184],
      [284, 173],
      [260, 8],
      [248, 0],
      [15, 25],
      [1, 39],
      [20, 205],
      [30, 213],
      [106, 224],
    ],
  ],
}

// Object-fit normalisation is independent of the flight. Store the two
// coordinates consecutively so three tumbling gifts do not allocate dozens
// of short-lived arrays on every frame.
const corners = Object.fromEntries(
  Object.entries(parcels).map(([key, [w, h, points]]) => [
    key,
    points.flatMap(([u, v]) => [(u - w / 2) / Math.max(w, h), (v - h / 2) / Math.max(w, h)]),
  ]),
)

export function parcel(s, key, art, x, y, width, angle, opacity = 1, pressure = opacity, origin = x) {
  const points = corners[art]
  // stage.prop keeps the middle box upright on a right-hand entrance.
  // Invert its angle, then map its load back to the performer's coordinates
  // before stage.ground mirrors the lane.
  const face = art === 'box' && s.side === 'right' ? -1 : 1
  const rad = (angle * face) / degrees
  const sin = Math.sin(rad)
  const cos = Math.cos(rad)
  let bottom = 0
  for (let i = 0; i < points.length; i += 2)
    bottom = Math.max(bottom, points[i] * sin + points[i + 1] * cos)
  // Transfer the load continuously between corners as the parcel tumbles.
  let mass = 0,
    center = 0,
    spread = 0
  for (let i = 0; i < points.length; i += 2) {
    const dy = points[i] * sin + points[i + 1] * cos
    if (bottom - dy >= 0.05) continue
    const dx = points[i] * cos - points[i + 1] * sin
    const load = ease(1 - (bottom - dy) / 0.05)
    mass += load
    center += load * dx
    spread += load * dx * dx
  }
  center = (face * center) / mass
  const patch = 2.2 * Math.sqrt(Math.max(0, spread / mass - center * center))
  const span = (art === 'mail' ? 0.12 : 0.19) + patch
  // Keep the flight centre intact. During the last half-width of travel
  // match the nominal ground clearance to the currently lowest corner.
  const base = art === 'mail' ? 0.4 : art === 'box' ? 0.43 : 0.47
  const gap = Math.max(0, s.floor - y - width * base)
  const lift = gap + width * (base - bottom) * ease(gap / (0.5 * width))
  // A corner in mid-air casts a diffuse shadow at least as wide as the
  // resting patch. Taper it to the actual edge on landing. A fluctuating
  // subpixel footprint can otherwise reset the snow track mid-flight.
  const airborne = 0.33 * ease(gap / (0.18 * width))
  s.ground?.(key, x + width * center, s.floor, width * Math.max(airborne, span), lift, pressure, origin)
  s.prop(key, art, x, s.floor - width * bottom - lift, width, angle, opacity, origin)
}

const giftFall = 0.165
function delivery(s, release, x, y, paper, zone) {
  const { p, size, floor } = s
  const { stop, width, travel } = zone
  const drop = paper ? 0.385 : giftFall
  const t = clamp((p - release) / drop)
  const after = p - release - drop
  const opacity = ease((p - release) / 0.018) * ease((0.97 - p) / 0.11)
  const key = paper ? 'envelope' : 'box'
  if (p >= release) s.sound?.(paper ? 'rustle' : 'whoosh', x, 0.61, paper ? 1 : 1.09)
  let angle, lift, center
  if (paper) {
    // Air drag bends the flight into two decreasing swings. The bottom
    // corner touches first, then the paper settles flat on the snow.
    const sway = Math.min(0.38 * size, 0.32 * stop, travel - Math.abs(x - stop))
    center = mix(x, stop, ease(t)) + sway * Math.sin(2 * tau * t) * (1 - t * t)
    angle = 6 + 33 * Math.cos(2 * tau * t) * (1 - ease((t - 0.75) / 0.25))
    lift = (floor - y - 0.4 * width) * (1 - t + 0.36 * t * (1 - t))
  } else {
    // One tumble, then carry residual horizontal speed through two impacts.
    // A rebound of duration d has height g*d²/8 at its apex.
    const first = 0.089
    const second = 0.037
    // A soft landing compresses the powder briefly before take-off.
    // 86 ms still shows the contact on a 12 Hz device, regardless of
    // sampling phase. Keep both impact times and the skid unchanged.
    const contact = 0.01
    const rebound = (d, u) => ((0.5 * (d - contact)) / drop) ** 2 * arc((u - contact) / (d - contact))
    const bounce = rebound(first, after) + rebound(second, after - first)
    const slide = first + second
    const skid = ((stop - x) * slide) / (2 * drop + slide)
    center = mix(x, stop - skid, t) + skid * (1 - (1 - clamp(after / slide)) ** 2)
    if (after >= first) s.sound?.('bounce', center, 0.46, 0.93)
    lift = (floor - y - 0.47 * width) * (1 - t * t + bounce)
    angle = -360 * (1 - t) + bounce * 170
  }
  // A portrait canopy can close the vertical chute at snow level. Once
  // below the cabinet (including the first rebound), skid out from the
  // branches into the open foreground. Stay within the reserved snow lane.
  const bank = s.side === 'right' ? s.lamps : s.gramophone
  if (bank && after > 0) {
    const gap = s.top + floor - bank.bottom
    const rebound = paper ? 0 : (floor - y) * (0.0445 / drop) ** 2
    const hidden = stop + 0.5 * width - (0.5 * s.w - 0.32 * s.treeWidth)
    if (gap > 3 + 1.24 * width + rebound && hidden > 0) {
      const lane = 0.66 * (s.groundSize ?? size) - 0.71 * width
      const drift = Math.min(hidden, width * 1.2, lane, stop - (s.rail || 0) - width * 0.71 - 3)
      center -= Math.max(0, drift) * ease(after / (paper ? 0.076 : 0.126))
    }
  }
  parcel(
    s,
    key,
    paper ? 'mail' : 'gift',
    center,
    floor - width * (paper ? 0.4 : 0.47) - lift,
    width,
    angle,
    opacity,
  )
  s.cue('warm', release + drop, 'land', center)
  return center
}

function flight(s) {
  const { p, id, prop, cue, w, h, size, time } = s
  const room = skyHeight(s)
  const width = Math.min(size * 2.08, w * 0.34, h * 0.44, room / 0.64)
  const run = w + width * 1.1
  const at = (t) => run * t - width * 0.55
  const bells = id === 'santa-bells'
  const stars = id === 'santa-star'
  const path = (t) => {
    const u = at(t) / w
    if (bells) return h * (0.26 + Math.min(0.093, (0.066 * w) / h) * Math.sin(1.65 * tau * u - 0.7))
    if (stars) return h * (0.18 + (0.128 * (1 - Math.cos(tau * (u - 0.5)))) / 2)
    return h * (0.21 + 0.135 * hill((u - 0.22) / 0.17) + 0.058 * hill((u - 0.85) / 0.14))
  }
  // The gramophone can reach into the flight path in a short portrait
  // view. Compress the vertical excursion, keeping room for the antlers.
  // The runner dips below the centreline during the bank after a crest.
  const margin = Math.min(0.35 * width, room / 2)
  const fit = clamp((room - 2 * margin) / (0.355 * h - margin))
  const height = (t) => mix(margin, path(t), fit)
  const bank = (u) => {
    const slope = (height(u + 0.001) - height(u - 0.001)) / (0.002 * run)
    return -2 + 13 * Math.tanh(2.6 * slope)
  }
  let t = pass(p)
  let gaze = forward
  let recoil = 0
  if (!bells && !stars) {
    // Drop beneath the mittens. Slow down over the opening so the package
    // is still in view while Santa bends forward to check its descent.
    const zone = landing(s, false)
    // On a narrow phone the snow line may start only 28 px from the
    // edge. Let the present come from the sack, keeping Santa in frame.
    const start = zone.stop - Math.min(0.82 * size, zone.stop * 0.32, zone.travel)
    const seat = Math.max(start + 0.16 * width, 0.45 * width)
    const release = (seat + 0.55 * width) / run
    const delta = p - release
    const elapsed = (delta * s.duration) / 1000
    const brake = ease(1 + delta / Math.min(release, 0.18)) * ease(1 - delta / 0.29)
    t = p - 0.69 * delta * brake
    // Sample the runner at the exact release time, even if a slow frame
    // skips past it. Its contact line sits 138.5px below centre in the 585px
    // drawing. Keep the bow tucked behind the rail as the box emerges.
    const rider = carriage((release * s.duration) / 1000, height(release), width, bank(release))
    const angle = rider.tilt / degrees
    const rail = rider.y + ((138.5 / 585) * width + (start - seat) * Math.sin(angle)) / Math.cos(angle)
    const box = delivery(s, release, start, rail - 0.44 * zone.width, false, zone)
    // A small rise as the weight leaves the rear of the sleigh, then
    // settle back onto the normal gait without resetting the gallop.
    recoil = arc(elapsed / 0.62) ** 2
    // On wide screens the box can pass behind the sack well before
    // impact. Raise the head through the intermediate pose as it leaves.
    const behind = (at(t) - box) / width - 0.16
    if (elapsed >= -0.6 && delta < giftFall && behind < 0.56) gaze = below
    if (elapsed >= -0.13 && delta < giftFall * 0.83 && behind < 0.38) gaze = inspectGift
  } else {
    // A glance into the clearing precedes the dive, then a short wave
    // up at the tree's crown while the rider is still visible beside it.
    const ahead = t + (0.4 * width) / run
    if (height(ahead) - height(t) > 0.042 * width) gaze = below
    if (greeting(s, bells ? 0.34 : 0.32)) gaze = salute
    // Sample the wake by distance. The last ornament clears the frame
    // continuously even when a short screen cannot fit the full train.
    const count = bells ? 3 : 6
    for (let i = 0; i < count; i++) {
      const lag = (0.57 + i * (bells ? 0.206 : 0.167)) * width
      const u = t - lag / run
      const beat = time * (bells ? 7 : 4) - i * 1.24
      const ring = Math.sin(beat)
      const length = width * (0.116 + 0.018 * i)
      const swing = 0.56 * ring
      const fade = ease((1 - p) / 0.094)
      if (bells) {
        prop(
          'chime' + i,
          'bell',
          at(u) - length * Math.sin(swing) * 0.44,
          height(u) + length * Math.cos(swing),
          width * 0.155,
          degrees * swing,
          fade,
        )
      } else {
        const k = 1 - i * 0.126
        prop(
          'star' + i,
          'top-gold',
          at(u),
          height(u) + width * (0.046 * ring + (0.088 * i) / count),
          width * 0.167 * k,
          32 * i - 58 * time,
          k * fade * (0.88 + 0.12 * Math.cos(beat)),
        )
      }
    }
    cue(bells ? 'bells' : 'star', bells ? 0.48 : 0.5, bells ? 'bell' : 'sparkle', at(t))
  }
  if (at(t) >= 0) s.sound?.('bell', at(t), 0.5, 1.05, 'sleigh')
  sleigh(s, at(t), height(t) - 0.014 * width * recoil, width, bank(t) + 1.7 * recoil, gaze)
}

// Use scene time for follow-through so a dropped frame or a seek cannot
// change the pose. The feet lag the body by just over a tenth of a second.
const legDelayMs = 115

function flyBy(s, x) {
  if (x < 0) return
  const plane = s.actor === 'airmail'
  s.sound?.('fly', x, plane ? 0.68 : 0.47, plane ? 0.87 : 1.12)
}

function dive(s, width, h, tap) {
  const { p, w, time, size } = s
  const run = w + 1.12 * width
  const reach = 0.437 * width
  const hook = Math.max(s.stop, 0.22 * w)
  const catchAt = (hook - reach + 0.56 * width) / run
  const delta = p - catchAt
  const depth = Math.min(0.315 * h, 0.21 * w)
  const dip = depth * hill(delta / 0.128)
  const bottom = 0.213 * h + depth
  const x = p * run - 0.56 * width
  flyBy(s, x)
  const y = 0.213 * h + dip
  const bank = (u, height) => 0.68 * Math.tanh((2 * u * height) / (0.128 ** 2 * run))
  const roll = bank(delta, dip)
  const behind = delta - legDelayMs / s.duration
  const trail = bank(behind, depth * hill(behind / 0.128)) - roll
  const heart = Math.min(size * 0.31, width * 0.34)
  const elapsed = (delta * s.duration) / 1000
  const fallingX = (t) => hook - 0.32 * size * t
  const fallingY = (t) => bottom + 0.056 * width + 0.18 * h * t
  // Lead the falling eyelet by 120 ms. After interception look down at
  // the dangling heart, then gradually pick up the climb ahead again.
  const lock = ease(1 + elapsed / 0.14)
  const heartTap = s.tap?.('heart')
  const swing =
    (heartTap ? -0.26 * heartTap.side * heartTap.swing : 0) +
    0.76 * Math.sin(9 * elapsed) * Math.exp(-1.6 * Math.abs(elapsed)) * lock +
    0.11 * Math.sin(7 * time)
  const predict = Math.min(elapsed + 0.12, 0)
  const inspect = ease((elapsed + 0.045) / 0.22)
  const watch = ease((elapsed + 1.67) / 0.63) * ease((1.12 - elapsed) / 0.82)
  const ahead = depth * hill((delta + (0.92 * width) / run) / 0.128)
  const focus = {
    dive: 1,
    trail,
    x: mix(
      0.92,
      mix((fallingX(predict) - x) / width, 0.43 - (0.41 * heart * Math.sin(swing)) / width, inspect),
      watch,
    ),
    y: mix(
      (ahead - dip) / width,
      mix(fallingY(predict) - y, 0.08 * width + 0.41 * heart * Math.cos(swing), inspect) / width,
      watch,
    ),
    weight: 1,
  }
  if (tap) {
    // Kick the trailing legs. Finish the nod before the grab so the
    // eyelet stays on its original path in both the rig and the sheet.
    focus.trail += 0.32 * tap.swing
    focus.y += 0.35 * tap.swing * ease((-elapsed - 0.14) / 0.28)
    if (tap.swing) focus.lift = 0.075 * tap.swing * lock
  }
  const bill = s.model(x, y, width, time, 0.12 * Math.sin(p * 9), 0, roll, 1, 0, focus)
  // The live rig and the fallback sheet each measure their own bill tip.
  const tipX = x + (bill ? width * bill.x : reach)
  const tipY = y + width * (bill?.y ?? 0.056)
  // Catch a falling ornament by its eye, then let its weight swing below the bill.
  const eyeX = mix(fallingX(elapsed), tipX, lock)
  const eyeY = mix(fallingY(elapsed), tipY, lock)
  s.prop(
    'heart',
    'heart-toy',
    eyeX - 0.41 * heart * Math.sin(swing),
    eyeY + 0.41 * heart * Math.cos(swing),
    heart,
    swing * degrees,
    ease(1 + elapsed / 1.53),
  )
  s.cue('warm', catchAt, 'glass', eyeX)
}

function bird(s) {
  const { p, w, time, id, size } = s
  const h = id === 'flamingo-santa' ? s.h : skyHeight(s, id === 'flamingo-dive' ? 0.701 : 0.53)
  const width = Math.min(size * 1.34, w * 0.246, h * 0.345)
  const tap = s.tap?.('model')
  if (id === 'flamingo-dive') return dive(s, width, h, tap)
  const nod = tap?.swing ?? 0
  const dip = tap ? 0.11 * tap.side * tap.swing : 0
  if (id === 'flamingo-santa') {
    // On a very short screen fly side by side, with the scout further
    // ahead. Keep both the low runner and the wing tips in clear sky.
    const room = Math.min(s.skyRoom ?? h, skyHeight(s))
    const train = Math.min(size * 2.1, w * 0.335, h * 0.45, room)
    const tight = ease((1.3 - room / train) / 0.3)
    const scout = train * 0.44
    const gap = train * mix(0.43, 0.83, tight)
    const lift = train * mix(0.26, 0.14, tight)
    const run = w + gap + 0.56 * (scout + train)
    const x = pass(p) * run - 0.56 * scout
    flyBy(s, x)
    const wave = (u) => tau * ((1.29 * u) / w - 0.1)
    const turn = wave(x)
    const follow = turn - 0.32
    const waveHeight = Math.min(0.055 * h, 0.21 * train, (room - 0.51 * train) / 2 - lift)
    const wing = lift + 0.22 * train + waveHeight
    const runner = lift + 0.29 * train + waveHeight
    const band = Math.max(wing, Math.min(0.27 * h, room - runner))
    const height = (u) => band - lift + waveHeight * Math.sin(wave(u))
    const y = height(x)
    const seat = band + lift + waveHeight * Math.sin(follow)
    // A wide formation brings the rider onstage late. Give the bird
    // time to turn after the face appears rather than snapping at entry.
    const arrival = (0.56 * scout + gap + 0.16 * train) / run
    const departure = (w + 0.2 * scout) / run
    const hello = p < 0.49 ? Math.max(0.28, arrival + 0.1) : Math.min(0.7, departure - 0.078)
    const riderX = x - gap - 0.16 * train
    const glance = ease(1 - Math.abs(p - hello - 0.012) / 0.112)
    const bank = (phase) => -Math.atan((tau * 1.29 * waveHeight * Math.cos(phase)) / w)
    const roll = bank(turn)
    // The scout answers the driver, then leads again. Both coordinates
    // are in unmirrored stage space, measured from the bird in wingspans.
    const focus = {
      lookBack: glance,
      trail: bank(wave(pass(p - legDelayMs / s.duration) * run - 0.56 * scout)) - roll,
      x: mix(0.92, (riderX - x) / scout, glance),
      y: (mix(height(x + 0.92 * scout), seat - 0.11 * train, glance) - y) / scout + 0.35 * nod,
      weight: 1,
    }
    sleigh(s, x - gap, seat, train, 8 * Math.cos(follow) - 2, greeting(s, hello) ? salute : forward)
    s.model(x, y, scout, time, 0.24 * Math.sin(turn), 0.18 * Math.sin(turn), roll + dip, 1, 0, focus)
    s.cue('wave', 0.44, 'bell', riderX)
    return
  }
  const u = pass(p)
  const x = mix(-0.56 * width, w + 0.56 * width, u)
  flyBy(s, x)
  const turn = tau * (1.48 * u - 0.16)
  const bank = Math.sin(turn)
  const span = width * (0.76 + 0.24 * arc(p))
  // Flatten the wave before reducing the wingspan.
  const amplitude = Math.min(0.11 * h, 0.093 * w, skyHeight(s) - 0.27 * h - width / 2)
  // Match the projected slope even when a short screen flattens the wave.
  const frequency = (tau * 1.48) / (w + 1.12 * width)
  const ahead = turn + frequency * 0.92 * span
  const incline = (phase) => -Math.atan(amplitude * frequency * Math.cos(phase))
  const roll = incline(turn)
  const trail = incline(tau * (1.48 * pass(p - legDelayMs / s.duration) - 0.16)) - roll
  s.model(
    x,
    0.27 * h + amplitude * bank,
    span,
    time,
    0.42 * bank,
    0.25 * Math.cos(turn),
    roll + dip,
    1,
    0,
    {
      x: 0.92,
      y: (amplitude * (Math.sin(ahead) - bank)) / span + 0.35 * nod,
      trail,
      weight: 1,
    },
  )
  s.cue('wave', 0.46, 'whoosh', x)
}

function plane(s) {
  const { id, w, p, time, size, model } = s
  // Rock the wings about the fuselage and give the nose a smaller
  // answering dip, also visible on the pre-rendered plane.
  const tap = s.tap?.('model')
  const rock = tap ? tap.side * tap.swing : 0
  const h = skyHeight(s, id === 'airmail-letter' ? 0.49 : 0.734)
  const width = Math.min(size * 1.54, w * 0.274, h * 0.37)
  if (id === 'airmail-letter') {
    const run = w + 1.12 * width
    const zone = landing(s, true)
    const launch = Math.max(0.14 * w, s.stop - 0.08 * width)
    const drift = zone.travel / 2
    const hatch = Math.min(zone.stop + drift, Math.max(zone.stop - drift, launch))
    const release = (hatch + 0.56 * width) / run
    const phase = (t) => tau * (t - release)
    // Keep the fuselage at full size and use a shallower descent in a
    // narrow opening. Release from the hatch on this same fitted wave.
    const room = skyHeight(s)
    const level = Math.min(0.256 * h, room / 2)
    const amplitude = Math.min(0.086 * h, room - level - width / 2, level - width / 2)
    const y = (t) => level + amplitude * Math.cos(phase(t))
    const x = p * run - 0.56 * width
    flyBy(s, x)
    delivery(s, release, hatch, y(release) + 0.104 * width, true, zone)
    model(
      x,
      y(p),
      width,
      time * 0.76,
      0,
      0.2 * Math.sin(11 * p) + 0.29 * rock,
      Math.atan2(amplitude * tau * Math.sin(phase(p)), run) +
        0.13 * rock * ease(Math.abs(p - release) / 0.024),
    )
    return
  }
  // On low landscape phones a shared sky used to shrink the fuselage
  // twice. Spend a little of the loop diameter on keeping it readable.
  const tight = ease((105 - h) / 48)
  const span = Math.min(
    Math.max(width, (s.airSize ?? size) * 1.54),
    0.207 * w,
    h * mix(0.37, 0.44, tight),
  )
  const radius = Math.min(0.115 * w, 0.19 * h, (0.73 * h - span) / 2)
  const cx = Math.max(0.206 * w, s.stop, radius + 0.51 * span)
  // Reserve at least two seconds for the turn on a widescreen phone.
  // Match the straight legs to the speed at each end of the arc.
  const straight = w + 1.2 * span
  const turn = Math.max(tau * radius, 0.245 * straight)
  const length = straight + turn
  const dist = p * length - 0.6 * span - cx
  const phase = clamp(dist / turn) * tau
  const theta = phase + 0.145 * Math.sin(phase) * (1 - Math.cos(phase))
  const line = Math.min(dist, 0) + Math.max(dist - turn, 0)
  const leg = (line < 0 ? cx : w - cx) + 0.6 * span
  const pace = 1 - (1 - (tau * radius) / turn) * (1 - Math.abs(line) / leg) ** 2
  const runway = 0.5 * w - cx
  const exit = clamp((line * pace) / runway)
  const base = Math.min(0.73 * h - span / 2, Math.max(h * 0.205, span / 2) + radius * 2)
  const climb = base - Math.max(h * 0.211, span / 2)
  const x = cx + line * pace + radius * Math.sin(theta)
  flyBy(s, x)
  const climbAt = exit ** 3 * (10 + exit * (6 * exit - 15))
  const y = base + radius * (Math.cos(theta) - 1) - climb * climbAt
  const pitch = Math.atan2(30 * climb * (exit * (1 - exit)) ** 2, runway)
  model(
    x,
    y,
    span * (0.86 + 0.14 * arc(p)),
    time * 0.73,
    0.18 * Math.sin(theta),
    0.15 * Math.sin(theta) + 0.29 * rock,
    theta + pitch + 0.13 * rock,
  )
  s.cue('frost', (cx + 0.6 * span + turn / 2) / length, 'whoosh', x)
}

export function playSky(s) {
  if (s.actor === 'wind') {
    // Movement is sampled by the snow and tree layers on the shared wind
    // clock. The two quieter swishes follow each successive crest.
    if (s.p >= 0.16) s.sound?.('whoosh', 0.28 * s.w, 0.68, 0.73, 'wind')
    if (s.p >= 0.54) s.sound?.('whoosh', 0.73 * s.w, 0.44, 0.86, 'echo')
  } else if (s.actor === 'santa') flight(s)
  else if (s.actor === 'flamingo') bird(s)
  else plane(s)
}
