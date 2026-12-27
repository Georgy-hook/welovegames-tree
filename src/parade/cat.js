import { currentAngle } from '../tree/sway.js'
import { bankRise, packedSnow } from './forestMotion.js'
import { findToy } from './treeEffects.js'
import { ease, mix, arc, clamp } from './math.js'

export const cat = { 'cat-paw': ['toy1'], 'cat-chase': ['toy1'], 'cat-ambush': ['snowball'] }
const low = [12, 13, 14, 15, 16, 17, 18, 19]
const high = [28, 29, 30, 31, 32, 33, 34, 35]
const forward = [40, 41, 42, 43, 44, 45, 46, 47]
const turn = [36, 37, 38, 54]
export const looseBallFrames = [...forward, ...turn, 20, 22, 23, 48, 49, 50, 51]
export const catFrames = {
  'cat-paw': [...looseBallFrames, ...high, 4, 6, 7, 8, 9, 10, 27, 53, 56, 57, 58, 59],
  'cat-chase': [...forward, ...low],
  'cat-ambush': [...forward, ...turn, 60, 24, 25, 26, 27, 48, 49, 52, 53, 55],
}

const pawEdge = 0.235

// Scene.jsx mounts toys as percentages of the tree. Rotation changes its
// pixel size but keeps the same upper and inner branches out of reach.
// Never infer this from temporary occlusion, a failed image or a tiny jump.
const hungToys = '.hanging[data-ornament]:not(.preview)'
function outsideReach(view, root, side) {
  if (
    view.dataset?.view !== 'my' ||
    view.matches('[data-detail],[data-placing],[inert]') ||
    root.hasAttribute('data-panning') ||
    !root.querySelector('.winter-fir') ||
    view.getAnimations?.().length !== 0 ||
    root.getAnimations?.().length !== 0
  )
    return false
  const box = root.getBoundingClientRect()
  if (!(box.width > 0 && box.height > 0)) return false
  for (const toy of root.querySelectorAll(hungToys)) {
    if (toy.getAnimations?.().length !== 0) return false
    const { left, top, width } = toy.style
    if (![left, top, width].every((value) => value.endsWith('%'))) return false
    const rect = toy.getBoundingClientRect()
    if (!(rect.width > 0 && rect.height > 0)) return false
    // Keep a margin around visibleToys' 60% cutoff and aim's edge.
    if (rect.bottom < box.top + box.height * 0.58) continue
    const margin = box.width * (pawEdge + 0.02)
    if (rect.left <= box.left + margin) return false
    // A dock can redirect a right entrance to the left. During playlist
    // warm-up the director has not drawn a side yet. Preserve both options.
    if (side !== 'left' && rect.right >= box.right - margin) return false
  }
  return true
}

export function pawVariant(scene, view, side) {
  if (scene.id !== 'cat-paw') return scene
  const root = view?.querySelector(':scope > .plant')
  if (!root || root.querySelector('.winter-fir[data-waiting]')) return scene
  if (root.querySelector(hungToys)) {
    try {
      if (!outsideReach(view, root, side)) return scene
    } catch {
      // Measuring the projection is optional. Losing it cannot skip the act.
      return scene
    }
  }
  return { ...scene, target: null }
}

export const pawEntrance = 0.062

// Contact points on the existing 320px poses, measured from the frame centre.
const feet = 139 / 320
const reach = 115 / 320
const height = feet + 97 / 320

// Measured loading points [x, width, optional second x, width, clearance] on the
// 320px poses. The three views share the same loaded paw through each
// beat, so changing the line of sight cannot slide a planted foot.
const running = [
  [80, 52],
  [48, 37],
  [242, 40],
  [212, 48],
  [178, 42],
  [158, 42, 121, 37],
  [119, 46],
  [68, 34],
]
const paws = {
  4: [186, 36, 118, 42, 1],
  6: [178, 52, 110, 30, 1],
  7: [179, 44, 83, 36, 1],
  8: [170, 47],
  9: [160, 45],
  10: [160, 32, 190, 24, 2],
  20: [173, 47, 86, 41],
  22: [185, 60, 92, 41, 2],
  23: [169, 34, 273, 39, 0],
  24: [79, 45],
  25: [143, 42],
  26: [183, 37],
  27: [195, 53, 246, 33, 3],
  36: [185, 44, 93, 42],
  37: [178, 38, 94, 38],
  38: [176, 32, 211, 27, 1],
  48: [189, 51, 114, 43, 0],
  49: [172, 44, 86, 43, 0],
  50: [185, 60, 92, 41, 2],
  51: [169, 34, 273, 42, 0],
  52: [76, 46],
  53: [192, 52, 246, 24, 3],
  54: [167, 41],
  55: [187, 61, 93, 45],
  56: [151, 34],
  57: [156, 33],
  58: [141, 35],
  59: [182, 38],
}
paws[60] = paws[22]
for (const [i, stance] of running.entries()) paws[low[i]] = paws[high[i]] = paws[forward[i]] = stance

// Pivot about the loaded paw rather than the centre of the image. When a
// footprint is supplied, even a change of pose cannot move that paw in X.
function kitten(s, x, pose, lift = 0, facing = 1, angle = 0, footprint, lane = footprint ?? x) {
  const { floor, size } = s
  const [paw, span, rear, rearSpan, clearance = 1] = paws[pose]
  const tap = s.tap?.('kitten')
  if (tap) {
    // Let the toe complete its swipe through the exact contact frames.
    // With both feet down, dip over the loaded pad and lift the other
    // one. In flight the body can twist either way about its centre.
    const distance =
      s.id === 'cat-chase'
        ? Math.min(Math.abs(s.p - 0.24), Math.abs(s.p - 0.76))
        : s.id === 'cat-paw'
          ? Math.abs(s.p - 0.52)
          : 1
    const free = ease((distance - 0.012) / 0.021)
    const rock =
      rear && !lift
        ? Math.sign(paw - rear) * facing * (4.1 * tap.pulse - tap.side * facing * tap.swing)
        : -5.3 * tap.side * tap.swing
    angle += rock * free
  }
  // The wide pads and low tail limit how far a loaded pose can rock.
  // On the hand-off stride the back toes already touch the snow.
  if (!lift) {
    const back = pose === low[5] || pose === high[5] || pose === forward[5] ? 2.5 : 4
    angle = facing * Math.max(-back, Math.min(rear ? 4 : 5, angle * facing))
  }
  const scale = size / 320
  const rad = (angle * Math.PI) / 180
  const bottom = pose === 23 || pose === 26 || pose === 27 ? 140 : 139
  const dx = (paw - 160) * facing
  const offset = scale * (dx * Math.cos(rad) - bottom * Math.sin(rad))
  const footX = footprint ?? x + offset
  const cx = footX - offset
  const footY = scale * (dx * Math.sin(rad) + bottom * Math.cos(rad))
  // The extended paw rests lower than the inner pad during the swipe.
  const padLift = pose === 23 ? 4 : pose === 51 ? 3 : 0
  s.ground?.('kitten', footX, floor, span * scale, lift + padLift * scale, 1, lane)
  if (rear) {
    const gap = (rear - paw) * facing * scale
    s.ground?.(
      'kitten-other',
      footX + gap * Math.cos(rad),
      floor,
      rearSpan * scale,
      lift + Math.max(0, scale * clearance - gap * Math.sin(rad)),
      1,
      lane,
    )
  }
  s.sprite('kitten', 'cat', pose, cx, floor - footY - lift, size, angle, 1, facing, lane)
}

// Distances in sprite pixels since front paw touchdown. The forepaw stays
// at +52 through impact, compression and gathering. The hind paw then
// takes over at +36. Only the flight stretches as the stride gets longer.
const beats = [
  [21, 3, 52],
  [47, 4, 52],
  [69, 5, 52],
  [98, 6, 36],
  [128, 0, 36],
]
// Work in the same near-to-far coordinates as the paws and the prop.
// A short running stride is not a jump over an obstacle. Keep looking
// ahead unless a paw is about to meet the glass or a branch is in reach.
function runningGaze(s, x, lift, lane, goal) {
  if (!goal) return { frames: forward, pitch: 0 }
  const ahead = (goal.x - x) / s.size - 0.3
  const screen = (value) => (s.side === 'right' ? s.w - value : value)
  const bank = goal.lane != null && s.slope ? s.slope(screen(lane)) - s.slope(screen(goal.lane)) : 0
  const above = (s.floor - goal.y + bank - lift) / s.size - 0.34
  const bearing = Math.atan2(above, Math.max(0.13, ahead))
  const lookingUp = goal.hanging && ahead < 1.1 && bearing > 0.38
  const lookingDown = goal.reaching && ahead < 0.4 && bearing < -0.29
  const frames = lookingUp ? high : lookingDown ? low : forward
  const base = lookingUp ? 0.45 : lookingDown ? -0.45 : 0
  const pitch = Math.max(-3, Math.min(3, (base - bearing) * 7))
  return { frames, pitch }
}

function gallop(s, x, mark, goal, facing = 1, stride = 268) {
  const scale = s.size / 320
  const distance = ((x - mark) * facing) / scale
  const d = distance - stride * Math.floor(distance / stride + 1e-8)
  const origin = x - d * scale * facing
  const flight = clamp((d - 128) / (stride - 128))
  const lift = s.size * 0.19 * arc(flight)
  // Sample the trail under the supporting paw, including the transfer
  // from the front pad at +52 to the hind pad at +36 on a steep bank.
  const support = d < 69 ? 52 : 36
  const lane = origin + mix(support, stride + 52, flight) * scale * facing
  const { frames, pitch } = runningGaze(s, x, lift, lane, goal)
  for (const [until, frame, contact] of beats) {
    if (d >= until) continue
    const pose = frames[frame]
    const roll = d - contact + paws[pose][0] - 160
    const lean = Math.max(-4, Math.min(4, roll * 0.36 + pitch))
    return kitten(s, x, pose, 0, facing, lean * facing, origin + contact * scale * facing, lane)
  }
  const frame = flight < 0.28 ? 7 : flight < 0.65 ? 1 : 2
  kitten(s, x, frames[frame], lift, facing, (pitch + 7 * (flight - 0.5)) * facing, undefined, lane)
}

// Turn through the viewer with one paw on the snow. The tail sits well to
// the left of the front-facing drawing, so centre its feet, not the canvas.
function pivot(s, x, progress) {
  const i = Math.min(4, Math.floor(clamp(progress) * 5))
  const pose = [36, 37, 38, 37, 54][i]
  if (pose === 38) s.sound?.('meow', x, 0.85, s.id === 'cat-ambush' ? 1.05 : 1)
  kitten(s, x, pose, 0, i < 3 ? 1 : -1, 0, x)
}

function enter(s, x, t, goal) {
  // Bleed off the remaining speed over the last stance, then load the
  // same paw as in the crouch. No motion is carried into the hold.
  const brake = 0.22
  const pace = t < 1 - brake ? t : 1 - brake / 2 - (1 - t) ** 2 / (2 * brake)
  const travel = mix(-s.size * 0.65, x, pace / (1 - brake / 2))
  gallop(s, travel, x - (32 / 320) * s.size, goal)
}

function leave(s, x, t) {
  const launch = 0.17
  const pace = t < launch ? (t * t) / (2 * launch) : t - launch / 2
  const travel = mix(x, -s.size * 0.65, pace / (1 - launch / 2))
  // Load the forepaw under the shoulder (45) before folding it up (46).
  // The stride's +52 contact now shares the pivot's footprint and slope.
  gallop(s, travel, x + (52 / 320) * s.size, null, -1)
}

// The glass is centred 25 px below the centre of the 314px artwork.
// Rotate around the glass, accounting for the loop only at contact.
function bauble(s, x, lift, travel, lane) {
  const width = s.size * 0.31
  const radius = (width * 117) / 314
  const offset = (width * 25) / 314
  const angle = travel / radius
  const cx = x + offset * Math.sin(angle)
  // When the hanging loop rolls under the glass it is the first point
  // to touch the snow. Let the ball rock over it instead of clipping it.
  const loop = (width * 152) / 314
  const rise = Math.max(0, -loop * Math.cos(angle) + (width * 17) / 314 - radius)
  const weight = ease(rise / (0.04 * width))
  const clearance = lift - rise * ease(lift / (0.4 * width))
  s.ground?.(
    'ball',
    x + loop * Math.sin(angle) * weight,
    s.floor,
    width * mix(0.32, 0.11, weight),
    clearance,
    1,
    lane,
  )
  s.prop(
    'ball',
    'toy1',
    cx,
    s.floor - radius - rise - clearance - offset * Math.cos(angle),
    width,
    (angle * 180) / Math.PI,
    1,
    lane,
  )
  return { x, y: s.floor - radius - rise - clearance, lane }
}

// Lower contour at 17% of a diameter from the centre, measured on both
// resolutions of the glass meshes. Aim just inside the rim, not at the
// bottom of the transparent square around a heart, star or drop.
const rims = {
  round: 0.94,
  classic: 0.94,
  drop: 0.808,
  facet: 0.96,
  star: 0.956,
  heart: 0.835,
  violet: 0.92,
}

function glassPoint(element, box, side) {
  if (!box.width || !box.height) return
  const rim = rims[element.dataset?.shape] ?? 0.795
  const tilt = element.querySelector ? currentAngle(element) : 0
  const dx = side === 'left' ? -0.17 : 0.17
  const c = Math.cos(tilt),
    t = Math.sin(tilt)
  return {
    x: box.left + box.width * (0.5 + dx * c - rim * t),
    y: box.bottom - box.height * (1 - rim * c - dx * t),
  }
}

function aim(s) {
  if (s.target === null) return
  // Recoil belongs to the kitten. Never follow the swinging toy back
  // down or apply another impulse when the camera or tree moves.
  if (s.struck || s.hit?.spare) return s.hit
  const root = s.game?.querySelector?.(':scope > .view > .plant')
  if (!root) return
  const box = root.getBoundingClientRect()
  const near = s.side === 'left' ? box.left : box.right
  const far = s.side === 'left' ? box.right : box.left
  const edge = s.local({ x: mix(near, far, pawEdge), y: box.top }).x
  // Plant the feet on the unzoomed snow line. The fir can pan far enough
  // for its trunk to go offscreen. A foot must never follow it there.
  const snow = s.plant
    ? s.plant.bottom - 0.025 * s.plant.height
    : s.local({ x: near, y: box.bottom - 0.025 * box.height }).y
  const prior = s.layout === s.local ? s.hit : null
  function contact(element) {
    const rect = element.getBoundingClientRect()
    const glass = glassPoint(element, rect, s.side)
    if (!glass) return
    const point = s.local(glass)
    // Choose a mark only once. A very low branch still takes priority
    // over a foreground figure, even after the player pans the tree.
    const limit = s.pawFloor?.(point.x) ?? Infinity
    const floor = prior?.floor ?? Math.min(snow, Math.max(limit, point.y + 0.6 * s.size * height))
    const clearance = floor - point.y
    // A compact sapling can put the rim at the limit of a standing
    // stretch. Fit the kitten once and use the inside of the rim for
    // the last fraction of a pixel, just as on a swaying branch.
    const minimum = 0.6 * s.size
    const size = prior?.size ?? Math.min(s.size, Math.max(minimum, clearance / height), point.x / 0.96)
    const x = point.x - reach * size
    const rise = clearance - height * size
    // A pendant can bob down a pixel during a standing stretch. The toe
    // then meets the glass slightly above the rim, without sinking a foot
    // into the snow or switching to the loose prop for a subpixel change.
    const inset = -rise * (s.game?.fieldCamera?.scale ?? 1)
    if (
      // Keep a small margin on a selected branch as the camera eases.
      point.x > edge + (prior ? size * 0.06 : 0) ||
      point.x <= 0 ||
      size < minimum ||
      inset > rect.height * 0.075 ||
      clearance > (prior ? 1.68 : 1.52) * size ||
      floor > s.h ||
      (prior && Math.abs(x - prior.rest) > 0.64 * size)
    )
      return
    if (inset > 0) glass.y -= inset
    const step = rise > 0.02 * size ? 0.12 * size * ease(rise / (0.18 * size)) : 0
    return { floor, size, x, rise: Math.max(0, rise), rest: prior?.rest ?? x - step, glass }
  }
  if (s.target === undefined)
    s.target = findToy(s.game, s.side, ({ element }) => contact(element))?.element ?? null
  if (!s.target) return
  const next = root.contains(s.target) && contact(s.target)
  // Recheck the selected branch at impact. It may now be under a dock,
  // beyond the camera frame, or gone from the shared tree altogether.
  if (next && (s.p < 0.52 || !s.touch || s.touch(s.target, next.glass))) {
    s.layout = s.local
    return (s.hit = next)
  }
  // A target taken away during the approach leaves the same footprints.
  // Once airborne, complete the same arc with the loose prop at the paw.
  // Commit to one variant so rapid camera moves cannot toggle the poses.
  if (prior) {
    if (s.p >= 0.44) {
      prior.spare = true
      return prior
    }
    s.roll = prior
  }
  s.target = null
}

// Even at 12 Hz the closest sample should catch the instant of contact.
// Ease both bodies back onto the real clock, without replaying a skipped hit.
function impactTime(p, tap, duration) {
  const delta = p - tap
  const exposure = 0.5 / (12 * duration)
  return tap + delta * ease((Math.abs(delta) - exposure) / 0.025)
}

const firstBounce = 0.45
function rebound(t) {
  // A low skim across packed snow. The paw sends the ball forwards,
  // and each subsequent hop loses both height and air time.
  return (
    0.24 * arc(t / firstBounce) + 0.095 * arc((t - firstBounce) / 0.29) + 0.035 * arc((t - 0.74) / 0.18)
  )
}

function swat(stage) {
  const { p } = stage
  // Pick a branch as the kitten reaches the clearing.
  if (p < pawEntrance) return
  const hit = aim(stage)
  const mark = hit ?? stage.roll
  stage.foreground?.(!!mark)
  const s = mark ? { ...stage, size: mark.size, floor: mark.floor } : stage
  const { size, stop } = s
  // Step towards a high branch only when the paws can actually leave
  // the ground. A low pendant can be reached from a standing stretch.
  const leap = hit && hit.rise > 0.02 * size ? ease(hit.rise / (0.18 * size)) : 0
  const rest = mark?.rest ?? (hit ? hit.x - size * 0.12 * leap : stop - size * 0.18)
  const land = hit ? hit.x : mark ? rest : rest + (20 / 320) * size
  let goal
  if (hit) {
    goal = { x: hit.x + reach * size, y: s.floor - height * size - hit.rise, hanging: true }
    if (hit.spare) {
      // The glass lands on the paw, then bounces back towards the snow.
      const flight = (impactTime(p, 0.52, 8.1) - 0.52) / 0.18
      const lift = s.floor - goal.y - 0.04 * size
      const travel = (s.w + size * 0.25 - goal.x) * clamp((flight * 0.18) / 0.46)
      const up = flight < 0 ? 1 - flight : 1 + flight * (0.6 - 1.6 * flight)
      const bounce = flight > 1 ? rebound(flight - 1) * size : 0
      const x = goal.x + 0.035 * size + travel
      const lane = s.pawFloor ? mix(land, x, ease(travel / size)) : land
      bauble(s, x, Math.max(0, up * lift) + bounce, travel, lane)
    }
    // A late sample still rings the pendant once. Never rewind the body
    // to the apex just because this is the first sample after contact.
    if (!s.struck && p >= 0.52) {
      stage.struck = true
      s.sound?.('glass', goal.x)
      if (!hit.spare) s.layer.dataset.touched = 'true'
    }
  } else {
    // Roll right up to the paw. The glass only springs away after the tap.
    // The leading toe at (292,281) on pose 23 reaches the lower-left
    // quadrant of the rolling glass from a fixed supporting paw.
    const strike = land + (0.546 - 20 / 320) * size
    const time = impactTime(p, 0.52, 8.1)
    const distance = s.w + size * 0.25 - strike
    const travel =
      distance *
      ((1 - clamp((time - pawEntrance) / 0.398)) ** 1.55 + 1 - (1 - clamp((time - 0.52) / 0.46)) ** 1.4)
    const lane = mix(land, strike + travel, ease(travel / size))
    const hop = (time - 0.52) / 0.18
    goal = bauble(s, strike + travel, size * rebound(hop), travel, lane)
    if (p < 0.46 && goal.x < s.w - size * 0.2) s.sound?.('roll', goal.x, 0.7)
    s.cue('wave', 0.52, 'glass', goal.x)
    if (!s.struck && hop >= firstBounce) s.sound?.('bounce', goal.x, 0.5, 1.11)
  }

  if (p < 0.29) return enter(s, rest - (mark ? (20 / 320) * size : 0), (p - pawEntrance) / 0.228, goal)
  if (p > 0.72) return leave(s, land, (p - 0.72) / 0.28)
  if (p >= 0.658) return pivot(s, land, (p - 0.658) / 0.062)

  if (!hit) {
    // The paw finishes the swipe *after* the eyes have picked up the
    // receding ball. Rise out of the crouch in stages, without bobbing
    // the whole head up and down for every little bounce.
    const gap = (goal.x - rest) / size
    let pose
    if (p < 0.505) pose = gap > 1.35 ? 48 : gap > 0.88 ? 49 : p < 0.455 ? 20 : 22
    else if (p < 0.526) pose = 23
    else if (p < 0.546) pose = 51
    else if (p < 0.573) pose = 50
    else if (p < 0.61) pose = 49
    else pose = 48
    const gaze = Math.atan2((goal.y - s.floor) / size + 0.34, Math.max(0.24, gap - 0.3))
    const lean = pose === 23 || pose === 51 || pose === 22 || pose === 20 ? 0 : Math.min(3, gaze * 10)
    return kitten(s, rest, pose, 0, 1, lean, land)
  }

  // Keep the paw on the pendant for one exposure even at 12 Hz.
  const jump = p < 0.514 ? arc((p - 0.465) / 0.098) : p > 0.526 ? arc((0.575 - p) / 0.098) : 1
  const stride = ease((p - 0.465) / 0.049)
  const x = mix(rest, land, stride)
  // When the branch moves sideways during a low reach, take a small
  // step. Touch down by the first contact frame, never skate across it.
  const hop = Math.abs(land - rest) * 0.23 * arc(stride) * (1 - leap)
  let pose = 4
  if (p >= 0.51 && p < 0.53) pose = 10
  else if (p >= 0.617) pose = 4
  else if (p >= 0.598 && leap) pose = 53
  else if (p >= 0.575) pose = leap ? 27 : 7
  // The head leads the landing. The body is still upright as the raised
  // paw retracts, then the hind legs tuck and the forepaws reach down.
  else if (p >= 0.563 && leap) pose = 59
  else if (p >= 0.552 && leap) pose = 58
  else if (p >= 0.541 && leap) pose = 57
  else if (p >= 0.53 && leap) pose = 56
  else if (p >= 0.465) pose = 9
  else if (p >= 0.44) pose = 8
  else if (p >= 0.4) pose = 7
  else if (p >= 0.342) pose = 6
  // On a very short jump the tucked paws must stay below the apex.
  const tuck = pose === 58 ? Math.min(0.075 * size, hit.rise * 0.28) : 0
  // Share the last footprint of the approach and the first one of the
  // turn. The airborne tuck has no planted foot to pivot about.
  kitten(s, x, pose, hit.rise * jump + tuck + hop, 1, 0, pose >= 56 ? undefined : x)
}

function chase(s) {
  const { size, w, stop } = s
  const tap = s.p < 0.5 ? 0.24 : 0.76
  const p = impactTime(s.p, tap, 6.4)
  // Both taps use the extended leading paw just before touchdown. The
  // next pose tucks it under the chin and would bump the ball with the nose.
  const start = stop - size * 0.24
  const end = w - stop - size * 0.24
  const leg = p < 0.24 ? -1 : p < 0.76 ? 0 : 1
  const t = leg < 0 ? p / 0.24 : leg === 0 ? (p - 0.24) / 0.52 : (p - 0.76) / 0.24
  const from = leg < 0 ? -size * 1.11 : leg === 0 ? start : end
  const to = leg < 0 ? start : leg === 0 ? end : w + size * 0.55
  // Cross the hidden middle of the canopy a little faster so the visible
  // paws spend more time on the two open stretches of snow.
  const pace = leg === 0 ? mix(t, ease((t - 0.28) / 0.44), Math.min(0.3, (size * 2.1) / w)) : t
  const x = mix(from, to, pace)
  const gap = leg < 0 ? 0.5 * (1 - t * t) : leg === 0 ? 0.55 * arc(t) : 0.74 * (1 - (1 - t) ** 2)
  const contact = 0.496 * size
  const ball = x + contact + size * gap
  const after = (p - (leg ? 0.76 : 0.24)) / 0.22
  const hop = leg < 0 ? 0 : rebound(after)
  const distance = (320 * (end - start)) / size
  const stride = distance / Math.max(1, Math.min(10, Math.round(distance / 268)))
  const toLand = 0.07
  const mark = start + (size * (stride - 128) * toLand) / 320
  // At contact both objects occupy one ground plane. Otherwise a ball on
  // a bend can climb the bank before the kitten has even touched it.
  const lane = mix(x + size * ((52 - (128 + 52 - 36) * toLand) / 320), ball, ease(gap / 0.42))
  // Roll without slip on the snow. During the first airborne bounce the
  // glass can spin freely, landing with its loop clear of the second tap.
  const cycle = 2 * Math.PI * size * 0.31 * (117 / 314)
  const extra = Math.round((end - start) / cycle) * cycle - (end - start)
  const rotation = ball - start - contact + extra * ease((p - 0.24) / (0.22 * firstBounce))
  const goal = bauble(s, ball, size * hop, rotation, lane)
  if (leg < 0 && ball > size * 0.3) s.sound?.('roll', ball, 0.74, 1.08)
  if (s.p >= tap) s.sound?.('glass', ball, 0.78, leg ? 1.08 : 1, tap)
  if (leg === 0 && after >= 0.92 && ball > w / 2 + s.treeWidth * 0.26)
    s.sound?.('roll', ball, 0.62, 1.12, 'far')
  const untilTap = tap - s.p
  goal.reaching = untilTap < 0.028 && untilTap >= -0.007
  gallop(s, x, mark, goal, 1, stride)
  s.cue('wave', 0.24)
}

function ambush(stage) {
  const { p, w, stop, treeWidth = 0, rail = 0 } = stage
  // Keep the entire landing, including the nose, outside the lower boughs.
  // Narrow banks shorten the jump and scale the snowball with its hunter.
  // On a tall phone the snowball crosses higher, beside the narrower
  // middle boughs. Reserve the tail on the approach as well as the nose.
  const portrait = !rail && w * 1.5 <= stage.mapHeight
  const edge = rail + (portrait ? w * 0.074 : 0.04 * stage.size)
  const bank = w / 2 - treeWidth * (portrait ? 0.29 : 0.39)
  const room = Math.max(stage.size * 0.92, bank - edge - 0.04 * stage.size)
  const size = Math.min(stage.size, room / 1.28)
  const span = Math.min(0.28 * size, room / 2 - size * 0.45)
  const inset = span + size * 0.45
  const crossing = Math.max(edge + inset, Math.min(edge + room - inset, stop + size * 0.08))
  const s = size === stage.size ? stage : { ...stage, size }
  const radius = size * 0.215
  const bx = mix(w + size * 0.3, crossing, p / 0.57)
  const roll = bx / radius
  packedSnow(s, 'snow', bx, radius * 2, (roll * 180) / Math.PI)
  const rest = crossing - span
  const launchPaw = rest + size * (20 / 320)
  const land = crossing + span
  const speed = (w + size * 0.3 - crossing) / 0.57
  const half = Math.max(0.046, Math.min(0.067, (0.665 * size) / speed))
  const launch = 0.57 - half
  const touchdown = 0.57 + half
  if (p < 0.29) {
    enter(s, rest, p / 0.29, { x: bx, y: s.floor - radius })
  } else if (p < launch) {
    // A fast ball can still be a whole body away at push-off. Start
    // gathering by time to launch so the low pose always reads at 30 Hz.
    const gap = (bx - rest) / size
    const left = launch - p
    // Lift the muzzle through 55 once more before the back legs
    // straighten. The head would otherwise jump from 60 directly to 52.
    const crouch = left > 0.009 && left <= 0.033
    const pose = crouch ? 60 : left <= 0.059 ? 55 : gap > 2.2 && left > 0.1 ? 48 : 49
    // The rear pad sits only one to two source pixels above the trail.
    // Keep the anticipation in the change of pose, with a small toe roll.
    const load = -1.2 * arc((0.059 - left) / 0.059)
    kitten(s, rest, pose, 0, 1, load, launchPaw)
  } else if (p < touchdown) {
    const t = clamp((p - launch) / (2 * half))
    const leap = arc(t)
    // Follow the ball under the nose, then reach for the landing.
    // Register the torso 117px above the animated paws: without the
    // offset, tucking the hind legs into 25 drops the body by 34px.
    const pose = t < 0.18 ? 52 : t < 0.39 ? 47 : t < 0.48 ? 24 : t < 0.595 ? 25 : 26
    const tuck = pose === 52 ? -16 : pose === 47 ? 9 : pose === 24 ? -9 : pose === 25 ? 25 : 0
    const height = 0.71 + 0.15 * bankRise(s, crossing, size)
    const lift = size * (height * leap + (tuck / 320) * ease(t / 0.18))
    // The extended forepaw on 26 is 23 pixels ahead of centre. Aim
    // that paw at the mark and keep it there through the turn.
    const x = mix(rest, land - (23 / 320) * size, t)
    kitten(s, x, pose, lift, 1, leap * (t - 0.38) * 21, undefined, mix(launchPaw, land, t))
  } else if (p < 0.685) {
    const age = p - touchdown
    const settle = 3.5 * arc(age / 0.022) - 1.8 * arc((age - 0.022) / 0.025)
    kitten(s, land, age < 0.022 ? 27 : 53, 0, 1, settle, land)
  } else if (p < 0.745) {
    pivot(s, land, (p - 0.685) / 0.06)
  } else {
    leave(s, land, (p - 0.745) / 0.255)
  }
  s.cue('frost', 0.57, 'snowball', bx)
}

export function playCat(s) {
  if (s.id === 'cat-paw') return swat(s)
  if (s.id === 'cat-chase') return chase(s)
  return ambush(s)
}
