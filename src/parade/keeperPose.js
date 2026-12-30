import { AnimationClip, Group, Matrix4, Quaternion, Vector3 } from 'three'
import { arc, ease } from './math.js'
import { keeperWalk } from './keeperWalk.js'
import { limitTurn, pivot, sightLine } from './gaze.js'

// The GLB keys all three segments independently in Miro space. The sleeve
// meshes run along +Y, and the palm centre sits 32 mm beyond the cuff.
const up = new Vector3(0, 1, 0)
const palmOffset = 0.032

function sleeve(part, end, axis, outward, rest, inset = 0) {
  axis.subVectors(end, part.position)
  part.scale.y = axis.length() - inset
  // A sleeve hanging straight down is antiparallel to its local +Y.
  // Start at the outward T-pose so the shortest arc cannot flip the
  // braid around the forearm as the hand swings through vertical.
  part.quaternion.setFromUnitVectors(outward, axis.normalize()).multiply(rest)
}

function armFor(body, side) {
  const name = side > 0 ? 'R' : 'L'
  const outward = new Vector3(side, 0, 0)
  const rest = new Quaternion().setFromUnitVectors(up, outward)
  const foot = body.getObjectByName('Ankle' + name)
  const upper = body.getObjectByName('Bicep' + name)
  const lower = body.getObjectByName('Forearm' + name)
  const hand = body.getObjectByName('Hand' + name)
  // Keep the clean hand target for the mixer. Writing back to a keyed
  // position would accumulate corrections whenever Three skips a static key.
  const target = hand.clone(false)
  hand.name += 'Pose'
  hand.parent.add(target)
  const fingers = Array.from({ length: 4 }, (_, i) => ({
    base: body.getObjectByName('Knuckle' + name + i),
    tip: body.getObjectByName('Curl' + name + i),
  }))
  const reach = new Vector3()
  const pole = new Vector3()
  const axis = new Vector3()
  const cross = new Vector3()
  const rotation = new Matrix4()
  const wrist = new Quaternion()

  function free(lift) {
    // Follow the authored counter-swing and the beat of the greeting.
    // Share the wave between elbow and wrist instead of stretching the arm.
    // As the trailing foot leaves the snow its arm is still coming forward.
    // Blend in that lag from the take rather than forcing identical arcs.
    const swing = ((target.position.z - 0.131) * 1.06 - foot.position.z * 1.03) * (1 - lift)
    const wave = (target.position.x - 0.56) * 8 * lift
    const bend = arc(lift)
    axis.set(side * (0.405 + 0.51 * lift), -0.91 + 1.18 * lift, swing - 0.13 + 0.42 * lift)
    lower.position.copy(upper.position).addScaledVector(axis.normalize(), 0.248)
    axis.set(side * 0.1 + lift * 0.27 + wave * 0.39, -0.95 + 1.91 * lift, swing + 0.31 + 0.81 * bend)
    hand.position.copy(lower.position).addScaledVector(axis.normalize(), 0.246)

    // Thumb forward on the backswing, palm out on the wave. Build a
    // continuous basis around the forearm, with a small follow-through.
    axis.x += 0.16 * wave
    axis.y -= 0.13 * (1 - lift)
    axis.normalize()
    pole.set(0.26 + 0.74 * lift, 0, -side * (1 - lift))
    cross.crossVectors(pole, axis).normalize()
    pole.crossVectors(axis, cross)
    hand.quaternion.setFromRotationMatrix(rotation.makeBasis(pole, axis, cross))
    fingers.forEach(({ base, tip }, i) => {
      const spread = (1.5 - i) * (0.045 + 0.094 * lift)
      base.rotation.set((0.27 + 0.04 * i) * (1 - lift), 0, spread)
      tip.rotation.set(0.56 * (1 - lift) + 0.055, 0, 0)
    })
  }

  function grip(cane, shift) {
    // The target follows the actual handle, including kettle tilt and the
    // stick's roll through the pivot. Solve the elbow on the outward side
    // of the shoulder-to-grip line, keeping it low while he drinks.
    hand.position.copy(target.position)
    if (shift) hand.position.add(shift)
    reach.subVectors(hand.position, upper.position)
    const distance = reach.length()
    reach.normalize()
    pole.set(side * (cane ? 0.52 : 0.8), -1, cane ? -0.57 : -0.16)
    pole.addScaledVector(reach, -pole.dot(reach)).normalize()
    const length = cane ? 0.246 : 0.263
    const half = distance * 0.5
    const height = Math.sqrt(Math.max(0, length * length - half * half) + 0.0036)
    lower.position.copy(upper.position).addScaledVector(reach, half).addScaledVector(pole, height)
    // Keep the fingers on their handles. Ease the back of the hand towards
    // the cuff without changing the rotation around the handle.
    axis.subVectors(hand.position, lower.position).normalize()
    pole.copy(up).applyQuaternion(target.quaternion)
    wrist.setFromUnitVectors(pole, axis)
    hand.quaternion.identity().slerp(wrist, 0.36).multiply(target.quaternion)
    fingers.forEach(({ base, tip }, i) => {
      base.rotation.set(0.54, 0, (1.5 - i) * 0.038)
      tip.rotation.set(1.27, 0, 0)
    })
  }

  return (clip, lift, shift) => {
    if (clip === 'Tea' || (clip === 'Greet' && side < 0)) grip(clip === 'Greet', shift)
    else free(lift)
    sleeve(upper, lower.position, axis, outward, rest)
    sleeve(lower, hand.position, axis, outward, rest, palmOffset)
  }
}

// The walk planner reads the original take. Only skip mixer writes that
// the walk and both arms replace in full before the rig is displayed.
export function keeperMixerClip(body, clip) {
  const tracks = clip.tracks.filter((track) => {
    const [joint, key] = track.name.split('.')
    if (key === 'position') return !/^(Miro|(Ankle|Thigh|Shin|Forearm)[LR])$/.test(joint)
    if (key === 'quaternion')
      return !/^(Head|(Ankle|Thigh|Shin|Bicep|Forearm)[LR]|(Knuckle|Curl)[LR][0-3])$/.test(joint)
    // IK sets length (Y) only. Keep any future keys that change thickness.
    if (key !== 'scale' || !/^(Thigh|Shin|Bicep|Forearm)[LR]$/.test(joint)) return true
    const scale = body.getObjectByName(joint)?.scale
    if (!scale || track.getValueSize() !== 3) return true
    const { values } = track
    for (let i = 0; i < values.length; i += 3)
      if (values[i] !== scale.x || values[i + 2] !== scale.z) return true
    return false
  })
  return new AnimationClip(clip.name, clip.duration, tracks, clip.blendMode)
}

export function createKeeperPose(body, animations) {
  const walk = animations && keeperWalk(body, animations)
  const left = armFor(body, -1)
  const right = armFor(body, 1)
  return (clip, time, porch) => {
    const lift = clip === 'Greet' ? ease((time - 3.91) / 0.98) * ease((8.36 - time) / 0.92) : 0
    left(clip, 0, walk?.(clip, time, porch))
    right(clip, lift)
  }
}

function pupil(body, right) {
  const eyes = body.getObjectByName('Eyes')
  const upper = body.getObjectByName(right ? 'UpperR' : 'UpperL')
  const lid = pivot(upper)
  // The GLB bakes both irises into a single coordinate system. Rotate
  // each one, its pupil, rim and two highlights around its own 80 mm
  // sclera. The authored lids already pivot on those sphere centres.
  const gaze = new Group()
  eyes.add(gaze)
  gaze.position.subVectors(upper.position, eyes.position)
  const suffix = right ? '001' : ''
  for (const name of [
    'Iris' + suffix,
    'Iris_rim' + suffix,
    'Pupil' + suffix,
    right ? 'Starlight002' : 'Starlight',
    right ? 'Starlight003' : 'Starlight001',
  ]) {
    const part = eyes.getObjectByName(name)
    gaze.add(part)
    part.position.sub(gaze.position)
  }
  const rotation = new Quaternion()
  const across = new Vector3(1, 0, 0)
  return (yaw, pitch) => {
    // Keep the irises centred in the actual eyelid openings, which sit
    // slightly outside the mathematical centres of the two spheres.
    gaze.rotation.set(pitch + 0.04, yaw + (right ? -0.03 : 0.03), 0, 'YXZ')
    // Keep his original blinks closed, including the sip of tea.
    const open = ease(-upper.rotation.x / 0.49)
    lid(rotation.setFromAxisAngle(across, open * 0.44 * pitch))
  }
}

// Run after keeperWalk has restored the keyed head and the camera has
// turned. The two eyes acquire a target before his shoulders settle.
export function createKeeperGaze(body, side) {
  const head = body.getObjectByName('Head')
  const anchor = head.position.clone()
  const forward = new Vector3()
  const kettle = body.getObjectByName('Red_kettle')
  const spout = kettle.getObjectByName('Spout')
  const cup = body.getObjectByName('Porcelain')
  const left = pupil(body, false)
  const right = pupil(body, true)
  const line = sightLine(head, side, 0.022)
  const other = new Vector3()
  return (clip, t, dx, focus) => {
    // Start from the unkeyed neck joint, even when seeking a previous frame.
    head.position.copy(anchor)
    const greet = clip === 'Greet'
    const tea = clip === 'Tea'
    let weight
    if (greet) {
      // Establish eye contact before the palm comes up. Leave the little
      // bow in the underlying take, and release before his half-turn.
      weight = ease((t - 3.32) / 0.96) * ease((8.34 - t) / 0.83)
      line.ray.set(0, 0, 1)
    } else if (tea) {
      // Start on the rising kettle, follow the pour into the cup, then
      // leave the mouth and rim aligned by the original drinking pose.
      weight = ease((t - 3.05) / 0.94) * ease((9.22 - t) / 0.72)
      kettle.getWorldPosition(line.ray)
      // Pick up the tip as the kettle tilts, then follow the stream down.
      line.ray.lerp(spout.getWorldPosition(other), ease((t - 3.62) / 1.02))
      line.ray.lerp(cup.getWorldPosition(other), ease((t - 4.45) / 0.9))
      line.ray.sub(head.getWorldPosition(other))
    } else if (focus?.weight != null) {
      weight = focus.weight
      line.screen(focus, 0.63, dx)
      // Transfer the gaze directly from the lowest light to the path.
      // Otherwise the authored turn briefly faces the viewer mid-stride.
      const resume = ease((t - 7.42) / 0.76)
      if (resume > 0) {
        line.ray.normalize().lerp(other.set(1, -0.07, 0.15), resume)
      }
    } else weight = 0
    let yaw = 0
    let pitch = 0
    if (weight > 0) {
      line.angles()
      const follow = weight * weight
      head.rotateY(limitTurn(line.yaw, tea ? 0.38 : 0.98) * follow)
      head.rotateX(limitTurn(line.pitch, greet ? 0.06 : 0.3) * follow)
    }

    // Give the visitor a short nod, leaving both boots, hands and cane
    // on their tracks. Fade the nod out before the cup touches his lips.
    if (focus?.porch?.watch) {
      // Check the step below him, then look back up towards the player.
      head.rotateX(0.13 * focus.porch.watch)
      pitch = 0.11 * focus.porch.watch
    }
    const greeting = focus?.greeting
    const free = tea ? 1 - ease((t - 8.32) / 0.38) * ease((11.62 - t) / 0.58) : 1
    if (greeting && free) {
      head.rotateY(0.13 * greeting.side * greeting.pulse * free)
      head.rotateX(0.134 * greeting.swing * free)
    }

    // The head pivots at skull height. Roll the neck forward on a bow
    // so the curls skim the scarf. The first 0.04 rad belong to the
    // drinking pose, where his lips are already on the rim.
    forward.set(0, 0, 1).applyQuaternion(head.quaternion)
    const dip = Math.max(0, -forward.y - 0.04)
    const bow = dip * ease(dip / 0.055)
    head.position.addScaledVector(forward, 0.26 * bow)
    head.position.y = anchor.y + 0.04 * bow

    if (weight > 0) {
      // The cup and spout are close enough for parallax to matter.
      if (tea && bow > 0) line.ray.add(other).sub(head.getWorldPosition(other))
      line.angles()
      const lead = ease(weight * 1.8)
      yaw = limitTurn(line.yaw, 0.21) * lead
      pitch = limitTurn(line.pitch, tea ? 0.195 : 0.18) * lead
    }
    left(yaw, pitch)
    right(yaw, pitch)
  }
}
