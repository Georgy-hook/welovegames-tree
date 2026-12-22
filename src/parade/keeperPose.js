import { Matrix4, Quaternion, Vector3 } from 'three'
import { arc, ease } from './math.js'
import { keeperWalk } from './keeperWalk.js'

// The GLB keys all three segments independently in Miro space. The sleeve
// meshes run along +Y, and the palm centre sits 32 mm beyond the cuff.
const up = new Vector3(0, 1, 0)
const palmOffset = 0.032

function sleeve(part, end, axis, inset = 0) {
  axis.subVectors(end, part.position)
  part.scale.y = axis.length() - inset
  part.quaternion.setFromUnitVectors(up, axis.normalize())
}

function armFor(body, side) {
  const name = side > 0 ? 'R' : 'L'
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
    sleeve(upper, lower.position, axis)
    sleeve(lower, hand.position, axis, palmOffset)
  }
}

export function createKeeperPose(body, animations) {
  const walk = animations && keeperWalk(body, animations)
  const left = armFor(body, -1)
  const right = armFor(body, 1)
  return (clip, time) => {
    const lift = clip === 'Greet' ? ease((time - 3.91) / 0.98) * ease((8.36 - time) / 0.92) : 0
    left(clip, 0, walk?.(clip, time))
    right(clip, lift)
  }
}
