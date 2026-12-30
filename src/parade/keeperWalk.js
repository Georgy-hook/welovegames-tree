import { Quaternion, Vector3 } from 'three'
import { clamp, ease } from './math.js'

// Positions on the snow are in the GLB's parent space, before actors.js
// factors the travelling part of Miro out into a screen-space offset.
const sole = 0.096
const up = new Vector3(0, 1, 0)
const right = new Vector3(1, 0, 0)
const plans = new WeakMap()

function plan(clip) {
  if (plans.has(clip)) return plans.get(clip)
  const tracks = new Map(clip.tracks.map((track) => [track.name, track]))
  const origin = tracks.get('Miro.position')
  const rotation = tracks.get('Miro.quaternion')
  const cane = tracks.get('Walking_stick.position')
  // Read the original take once. All of these tracks share the same 24 Hz
  // clock. Keep each footprint until the corresponding boot lifts again.
  const steps = []
  for (const side of ['L', 'R']) {
    const ankle = tracks.get('Ankle' + side + '.position')
    const angle = tracks.get('Ankle' + side + '.quaternion')
    function footprint(frame) {
      const root = new Quaternion().fromArray(rotation.values, frame * 4).normalize()
      const position = new Vector3()
        .fromArray(ankle.values, frame * 3)
        .applyQuaternion(root)
        .add(new Vector3().fromArray(origin.values, frame * 3))
      position.y = sole
      const yaw = root.multiply(new Quaternion().fromArray(angle.values, frame * 4))
      yaw.set(0, yaw.y, 0, yaw.w).normalize()
      return { position, yaw }
    }
    let from = footprint(0)
    for (let frame = 1; frame < ankle.times.length; frame++) {
      if (ankle.values[frame * 3 + 1] <= sole + 0.002) continue
      const start = ankle.times[frame - 1]
      while (frame < ankle.times.length - 1 && ankle.values[frame * 3 + 1] > sole + 0.002) frame++
      const to = footprint(frame)
      steps.push({ side, start, end: ankle.times[frame], from, to })
      from = to
    }
  }
  steps.sort((a, b) => a.start - b.start)
  const feet = { L: steps.find((s) => s.side === 'L').from, R: steps.find((s) => s.side === 'R').from }
  const center = () => new Vector3().lerpVectors(feet.L.position, feet.R.position, 0.5).setY(0)
  for (const [i, s] of steps.entries()) {
    const next = steps[i + 1]
    if (next && next.start - s.end < 0.16) s.end = next.start
    s.support = feet[s.side === 'L' ? 'R' : 'L']
    s.a = center()
    feet[s.side] = s.to
    s.b = center()
  }
  // The original root stopped at every heel strike. Match velocities
  // across successive steps and brake only at actual pauses.
  for (const [i, s] of steps.entries()) {
    const last = steps[i - 1],
      next = steps[i + 1]
    s.incoming = new Vector3()
    s.outgoing = new Vector3()
    if (last && last.end === s.start)
      s.incoming.subVectors(s.b, last.a).multiplyScalar((s.end - s.start) / (s.end - last.start))
    if (next && next.start === s.end) {
      s.outgoing.subVectors(next.b, s.a).multiplyScalar((s.end - s.start) / (next.end - s.start))
    }
  }
  const result = {
    steps,
    origin: origin.createInterpolant(),
    cane: cane?.createInterpolant(),
    heading: rotation.createInterpolant(),
    head: tracks.get('Head.quaternion').createInterpolant(),
  }
  plans.set(clip, result)
  return result
}

function leg(body, side) {
  const ankle = body.getObjectByName('Ankle' + side)
  const shin = body.getObjectByName('Shin' + side)
  const thigh = body.getObjectByName('Thigh' + side)
  const coat = body.getObjectByName('Coat')
  const hip = new Vector3()
  const axis = new Vector3()
  const pole = new Vector3()
  const tilt = new Quaternion()
  const sign = side === 'L' ? -1 : 1
  return (root, inverse, step, u, porch) => {
    const swing = side === step.side
    const a = swing ? step.from : step.support,
      b = swing ? step.to : step.support
    const air = swing ? clamp((u - 0.065) / 0.87) : 0
    const travel = ease(air)
    const rotation = ankle.quaternion.copy(a.yaw).slerp(b.yaw, travel)
    const position = ankle.position.lerpVectors(a.position, b.position, travel)
    if (porch?.blend) {
      // Project the stance back into the leg solver before bending the knee.
      // Keep motion along the camera ray, correcting only the projected ankle.
      const { phase, soles, width, x, y, blend } = porch
      const k = Math.min(soles.length - 2, Math.floor(phase))
      const landed = (k % 2 === 0) === sign < 0
      const prev = soles[landed ? k : Math.max(0, k - 1)]
      const next = soles[landed ? k : k + 1]
      const f = landed ? 0 : ease((phase - k - 0.07) / 0.86)
      const px = prev.x + (next.x - prev.x) * f
      const py = prev.y + (next.y - prev.y) * f
      const yaw = 0.68 + porch.angle,
        pitch = 0.061 + porch.pitch
      const cos = Math.cos(yaw),
        sin = Math.sin(yaw)
      const currentX = cos * position.x + sin * (position.z - root.position.z)
      const depth = -sin * position.x + cos * (position.z - root.position.z)
      const correction = (((px - x) * 2.07) / width - currentX) * blend
      const height = (((y - py) * 2.07) / width + Math.sin(pitch) * depth) * blend
      position.x += cos * correction
      position.z += sin * correction
      position.y += height
      if (sign < 0) porch.left = height
      else porch.right = height
    }
    if (air > 0 && air < 1) {
      // Push off the toe, clear the snow, then roll off the heel. Rotate
      // about the underside of the actual boot instead of its ankle joint.
      const lift = Math.sin(Math.PI * air)
      const pitch = 0.2 * Math.sin(2 * Math.PI * air)
      const contact = pitch >= 0 ? 0.203 : -0.107
      pole.set(0, -sole, contact)
      axis.copy(pole).applyQuaternion(tilt.setFromAxisAngle(right, pitch))
      position.add(pole.sub(axis).applyQuaternion(rotation))
      position.y += 0.059 * lift * lift
      rotation.multiply(tilt)
    }
    position.sub(root.position).applyQuaternion(inverse)
    rotation.premultiply(inverse)

    // The leg meshes run up from the ankle and knee. The coat is the
    // keyed pelvis; bisect the reach and project the knee towards the toe.
    hip
      .set(sign * 0.117, 0.141, -0.018)
      .applyQuaternion(coat.quaternion)
      .add(coat.position)
    axis.subVectors(hip, position)
    const half = axis.length() * 0.5
    axis.normalize()
    // Through the half-turn the two boots point in different directions.
    // Share that twist with the hip so the knees do not cross.
    pole.set(0, 0, 1).applyQuaternion(rotation).multiplyScalar(0.32)
    pole.x += sign * 0.15
    pole.z += 0.68
    pole.addScaledVector(axis, -pole.dot(axis)).normalize()
    const bend = Math.sqrt(Math.max(0.0012, 0.259 ** 2 - half ** 2))
    thigh.position.lerpVectors(position, hip, 0.5).addScaledVector(pole, bend)
    shin.position.copy(position)
    axis.subVectors(thigh.position, position)
    shin.scale.y = axis.length()
    shin.quaternion.setFromUnitVectors(up, axis.normalize())
    axis.subVectors(hip, thigh.position)
    thigh.scale.y = axis.length()
    thigh.quaternion.setFromUnitVectors(up, axis.normalize())
  }
}

export function keeperWalk(body, animations) {
  const root = body.getObjectByName('Miro')
  const cane = body.getObjectByName('Walking_stick')
  const head = body.getObjectByName('Head')
  const turn = new Quaternion()
  const glance = new Quaternion()
  const leftLeg = leg(body, 'L'),
    rightLeg = leg(body, 'R')
  const inverse = new Quaternion()
  const shift = new Vector3()
  const sway = new Vector3()
  const plansByName = new Map(animations.map((clip) => [clip.name, plan(clip)]))
  return (name, time, porch) => {
    const { steps, origin, cane: stick, heading, head: gaze } = plansByName.get(name)
    const step = steps.find((s) => s.end >= time) ?? steps.at(-1)
    const u = clamp((time - step.start) / (step.end - step.start))
    const moving =
      (step.incoming.lengthSq() ? 1 : ease(u)) * (step.outgoing.lengthSq() ? 1 : ease(1 - u))
    const weight = Math.sin(Math.PI * u) * moving
    const stance = step.side === 'L' ? 1 : -1
    root.position
      .lerpVectors(step.a, step.b, ease(u))
      .addScaledVector(step.incoming, u * (1 - u) ** 2)
      .addScaledVector(step.outgoing, -u * u * (1 - u))
    // At mid-stance the centre of mass passes over the supporting boot.
    // Let the shoulders settle over the cane while the other hand waves.
    const rest = name === 'Greet' ? ease((time - 3.85) / 0.95) * ease((8.34 - time) / 0.8) : 0
    sway.set(
      stance * 0.041 * weight - 0.018 * rest,
      -0.019 * moving + 0.011 * weight * weight - 0.008 * rest,
      0,
    )
    root.position.add(sway.applyQuaternion(root.quaternion))
    inverse.copy(root.quaternion).invert()
    // Eyes lead the shoulders into the bend. The Window take has only
    // horizontal head keys: look up along the garland, then check its base.
    turn.fromArray(heading.evaluate(time + 0.17)).premultiply(inverse)
    head.quaternion
      .identity()
      .slerp(turn, 0.62)
      .multiply(glance.fromArray(gaze.evaluate(time)))
    if (name === 'Window') {
      const high = ease((time - 2.45) / 0.85) * ease((4.64 - time) / 0.61)
      const inspect = ease((time - 5.22) / 0.96) * ease((7.83 - time) / 0.83)
      head.rotateX(-0.22 * high - 0.18 * inspect + 0.24 * inspect * ease((time - 6.38) / 0.74))
    } else if (name === 'Greet') {
      head.rotateY(-0.44 * rest)
      head.rotateX(0.13 * ease((time - 4.72) / 0.31) * ease((5.48 - time) / 0.45))
    }
    leftLeg(root, inverse, step, u, porch)
    rightLeg(root, inverse, step, u, porch)
    if (name !== 'Greet') return
    // Preserve the cane's keyed world contact as the hips move over it.
    // The same correction goes into the hand IK target in keeperPose.
    shift.fromArray(origin.evaluate(time)).sub(root.position).applyQuaternion(inverse)
    cane.position.fromArray(stick.evaluate(time))
    // The original second cane swing cuts across the planted left toe
    // during the half turn. Carry it around the outside while airborne.
    const pivot = ease((time - 8.32) / 0.5) * ease((9.75 - time) / 0.27)
    shift.x -= 1.65 * pivot * Math.max(0, cane.position.y - 0.006)
    cane.position.add(shift)
    return shift
  }
}
