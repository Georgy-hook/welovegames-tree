import { Group, Quaternion, Vector3 } from 'three'

// Keep authored tracks intact. The mixer may skip a constant key, or the
// director may ask for the same pose twice after resizing or seeking.
export function pivot(node) {
  const offset = new Group()
  node.parent.add(offset)
  offset.add(node)
  return (rotation, lift = 0, center = node.position) => {
    offset.quaternion.copy(rotation)
    offset.position.copy(center).applyQuaternion(rotation).negate().add(center)
    offset.position.y += lift
  }
}

export const limitTurn = (angle, limit) => limit * Math.tanh(angle / limit)

// Camera coordinates before the scene is reflected. An orthographic sprite
// has no Z, so assign it a comfortable fixation depth in canvas widths.
// Real objects held by the actor supply their own 3D direction instead.
export function sightLine(head, side, eyeHeight) {
  const origin = new Vector3()
  const direction = new Vector3()
  const inverse = new Quaternion()
  const ray = new Vector3()
  return {
    ray,
    screen(focus, depth, dx = 0) {
      head.getWorldPosition(origin)
      ray.set(side * (focus.x - dx) - origin.x, -side * focus.y - origin.y - eyeHeight, side * depth)
    },
    angles() {
      head.getWorldQuaternion(inverse).invert()
      direction.copy(ray).applyQuaternion(inverse)
      this.yaw = Math.atan2(direction.x, direction.z)
      this.pitch = -Math.atan2(direction.y, Math.hypot(direction.x, direction.z))
    },
  }
}

// The glasses, bill and feathers all belong to Aviator. Turn the head and
// the base of its neck about their own joints, sharing the correction even
// during a steep bank. The existing wing beat still supplies the bob.
export function createFlamingoGaze(body, side) {
  const neck = body.getObjectByName('Neck')
  const head = body.getObjectByName('Aviator')
  const atNeck = pivot(neck)
  const atHead = pivot(head)
  const nearLeg = pivot(body.getObjectByName('Runner1'))
  const farLeg = pivot(body.getObjectByName('Runner-1'))
  const axis = new Vector3()
  const forward = new Vector3()
  const origin = new Vector3()
  const rotation = new Quaternion()
  const nod = new Quaternion()
  function bend(joint, apply, angle, yaw) {
    joint.parent.parent.getWorldQuaternion(rotation).invert()
    axis.set(0, 0, 1).applyQuaternion(rotation)
    nod.setFromAxisAngle(axis, angle)
    axis.set(0, 1, 0).applyQuaternion(rotation)
    apply(rotation.setFromAxisAngle(axis, yaw).multiply(nod))
  }
  return (focus) => {
    // Both feet follow the previous incline about their own hip joints.
    // Keep the separation and independent swings keyed into Cruise.
    rotation.setFromAxisAngle(axis.set(0, 0, 1), focus?.trail ?? 0)
    nearLeg(rotation)
    farLeg(rotation)
    atNeck(rotation.identity())
    atHead(rotation)
    if (!focus?.weight) return
    head.getWorldPosition(origin)
    forward.set(1, 0, 0).applyQuaternion(head.getWorldQuaternion(rotation))
    // A passing target can cross right through the projected eye. Keep
    // depth in that transfer so the beak never flips from down to up.
    const dx = Math.hypot(0.52, Math.max(0, focus.x - origin.x / side))
    const dy = -focus.y - origin.y / side
    const bearing = Math.atan2(forward.y, Math.max(0.1, forward.x))
    const glance = focus.lookBack ?? 0
    const turn = limitTurn(Math.atan2(dy, dx) - bearing, 0.49) * focus.weight * (1 - 0.24 * glance)
    // Only the escort looks over its shoulder. Turn through the near
    // side so both mirrored flights keep the bill in front of the neck.
    const bearingZ = Math.atan2(forward.z, forward.x)
    const cruise = limitTurn(bearingZ - 0.12, 0.55)
    const yaw = (cruise + (bearingZ - 2.46 - cruise) * glance) * focus.weight
    bend(neck, atNeck, turn * 0.21, yaw * 0.21)
    bend(head, atHead, turn * 0.79, yaw * 0.79)
  }
}
