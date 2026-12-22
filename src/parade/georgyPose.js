import { Euler, Group, Quaternion, Vector3 } from 'three'
import { flightDuration } from './cloudFlight.js'
import { ease } from './math.js'
import { limitTurn, pivot, sightLine } from './gaze.js'

export function createGeorgyPose(body, side) {
  const find = (name) => body.getObjectByName(name)
  const hip = find('Hip')
  const chest = find('ChestBone')
  const shoulder = find('Shoulder')
  const elbow = find('Elbow')
  const grip = find('Grip')

  // The GLB keys the glass as an independent root, exactly aligned at
  // bind time. Preserve that grip even between 25 fps samples.
  const glass = find('Glass')
  grip.attach(glass)

  const upper = pivot(shoulder)
  const forearm = pivot(elbow)
  const hand = pivot(grip)
  const free = pivot(find('Relax'))
  const skull = find('Headwear').parent
  // When mounted, the upper body and head share the waist pivot. Sample
  // this frame's bank before measuring the rim, even when seeking backwards.
  const waist = skull.parent === body ? null : skull.parent.parent
  const head = pivot(skull)
  const line = sightLine(skull, side, 3.95)
  const origin = new Vector3()
  const neck = new Vector3()
  const tassel = pivot(find('Pom').parent)
  const eyes = [pivot(find('Eye______L')), pivot(find('Eye______R'))]
  // Lift just the ribcage and the separate head. Keep the belt on the
  // stationary pelvis, including in the full extension of the toast.
  const ribs = new Group()
  hip.add(ribs)
  ribs.add(chest)
  const rotation = new Quaternion()
  const euler = new Euler()
  const turn = (x, y, z) => rotation.setFromEuler(euler.set(x, y, z, 'ZXY'))

  // The armature's local Z is vertical. Express each joint's correction
  // in upright body space, undoing the previous joint's correction while
  // keeping its moving endpoint. No translation or stretching of bones.
  const basis = new Quaternion()
  const previous = new Quaternion()
  const local = new Quaternion()
  function joint(apply, parent, x, y, z) {
    basis.multiply(parent.quaternion).normalize()
    local
      .copy(basis)
      .invert()
      .multiply(previous)
      .multiply(turn(x, y, z))
      .multiply(basis)
    apply(local)
    previous.copy(rotation).invert()
  }

  return (clip, t, seconds = t, pitch = 0, yaw = 0, roll = 0, focus) => {
    waist?.rotation.set(pitch, yaw, roll, 'ZXY')
    const toast = clip === 'Toast'
    const look = clip === 'Look'
    const nod = clip === 'Nod'
    const raise = toast ? ease((t - 0.35) / 1.16) * ease((3.86 - t) / 1.27) : 0
    const reach = toast ? ease((t - 0.54) / 1.16) * ease((3.95 - t) / 1.21) : 0
    const bow = nod ? ease((t - 0.14) / 0.28) * ease((0.8 - t) / 0.38) : 0
    const turnBack = look ? ease((t - 0.7) / 0.89) * ease((2.12 - t) / 0.37) : 0
    const inhale = Math.sin(seconds * 1.82 - 0.32)
    const float = Math.sin(seconds * 2.35 + 0.63)
    // On the second reply, follow the heart a little further and
    // accompany the smaller nod with a short lift of the glass.
    const reply = nod
      ? ease((seconds - 3) / 0.55) * ease((t - 0.025) / 0.425) * ease((1.18 - t) / 0.51)
      : 0
    // The elbow starts the salute. The forearm opens a fraction later
    // and the fingers keep their hold as the elbow comes back down.
    const salute = nod
      ? ease((seconds - 3) / 0.55) * ease((t - 0.11) / 0.41) * ease((1.2 - t) / 0.46)
      : 0
    ribs.position.z = 0.62 * inhale + 0.72 * raise - 0.36 * bow

    // Open the elbow away from the ribs, leading the forearm on the
    // lift. At extension soften the elbow and bring the wrist up last.
    basis.copy(hip.quaternion)
    previous.identity()
    joint(
      free,
      chest,
      -0.052 * float + 0.42 * pitch - 0.085 * raise + 0.091 * reply,
      -0.08 * yaw,
      0.072 + 0.053 * raise - 0.56 * roll + 0.107 * reply + 0.23 * Math.abs(yaw),
    )
    basis.copy(hip.quaternion)
    previous.identity()
    joint(
      upper,
      chest,
      0.065 * raise - 0.643 * reply + 0.033 * float - 0.38 * pitch,
      -0.127 - 0.06 * raise - 0.25 * yaw - 0.293 * reply,
      -0.16 + 0.12 * raise - 0.22 * roll,
    )
    joint(
      forearm,
      shoulder,
      -0.07 * reach - 0.045 * reply + 0.042 * bow + 0.029 * inhale - 0.55 * pitch,
      -0.025 - 0.056 * turnBack - 0.32 * yaw - 0.204 * salute,
      -0.089 + 0.106 * reach - 0.5 * roll + 0.15 * salute,
    )
    joint(
      hand,
      elbow,
      -0.89 * pitch + 0.056 * (raise - reach) + 0.012 * float,
      -0.22 * yaw - 0.217 * salute,
      // The waist is already counter-rolling against the bank. Let the wrist
      // complete that correction and keep the rim level on both turns.
      0.21 * roll + 0.012 * inhale,
    )

    // Let the passenger balance the bank first. Aim in that moving frame
    // so the cloud's bob never drags the gaze away from a rising heart.
    basis.copy(turn(-0.44 * pitch + 0.024 * float, 0, -0.62 * roll - 0.047 * raise + 0.018 * inhale))
    // Pivot inside the collar. The animated GLB node is near the ears,
    // so using that origin would send the base of the neck through the hood.
    neck.set(0, -12.5, -1.3).applyQuaternion(skull.quaternion).add(skull.position)
    head(basis, ribs.position.z, neck)
    // The collar pivot shifts the eye origin as the head turns. Keep
    // the same target in world space for the residual pupil adjustment.
    const tracking = toast || focus
    if (tracking) skull.getWorldPosition(origin)
    let weight = focus?.weight ?? 0
    if (toast) {
      // Check the rim just before lifting the glass, then toast the viewer.
      // The glass is in hand space, so follow its actual tilt and reach.
      weight = ease((seconds - 0.77) / 0.57) * ease((1.27 - t) / 0.58)
      glass.localToWorld(line.ray.set(0, 16.41, 0))
      line.ray.sub(origin)
      line.ray.y -= 3.95
    } else if (focus) line.screen(focus, look ? 0.53 : 0.43)
    // The eyes move first and continue to hold the target as the neck
    // starts to release. Limit the correction relative to the keyed nod.
    line.angles()
    const follow = weight * weight
    // Fly in towards the tree and climb back out on the same side.
    // The cloud coasts during the greeting. Let a visible target take
    // priority over the course, including during the final bank.
    const progress = seconds / flightDuration(clip)
    const incoming = ease((0.225 - progress) / 0.115)
    const outgoing = ease((progress - 0.736) / 0.132)
    const course = (0.72 * incoming - 0.47 * outgoing) * (1 - weight)
    const tilt = limitTurn(line.pitch, 0.34) * follow - 0.105 * Math.abs(course)
    const swivel = limitTurn(line.yaw, nod ? 0.69 : 0.38) * follow + course
    basis.multiply(skull.quaternion).multiply(turn(tilt, swivel, 0))
    basis.multiply(previous.copy(skull.quaternion).invert())
    head(basis, ribs.position.z, neck)
    const lead = ease(1.48 * weight)
    const toChat = 1 - lead
    if (tracking) line.ray.add(origin).sub(skull.getWorldPosition(origin))
    line.angles()
    const eyePitch = limitTurn(line.pitch, 0.24) * lead + 0.05 * bow * toChat
    const eyeYaw = limitTurn(line.yaw, 0.29) * lead + (0.062 * reach + 0.24 * course) * toChat
    for (const eye of eyes) eye(turn(eyePitch, eyeYaw, 0))
    tassel(
      turn(-0.12 * float - 0.2 * pitch, 0, 0.13 * Math.sin(seconds * 2.35) - 0.42 * roll + 0.15 * bow),
    )
  }
}
