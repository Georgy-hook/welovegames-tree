import { Euler, Group, Quaternion } from 'three'
import { ease } from './math.js'

// The mixer may skip a track when sampling the same time twice. Keep all
// corrections on separate pivots, leaving the authored local pose intact.
function pivot(node) {
  const offset = new Group()
  node.parent.add(offset)
  offset.add(node)
  return (rotation, lift = 0) => {
    offset.quaternion.copy(rotation)
    offset.position.copy(node.position).applyQuaternion(rotation).negate().add(node.position)
    offset.position.y += lift
  }
}

export function createGeorgyPose(body) {
  const find = (name) => body.getObjectByName(name)
  const hip = find('Hip')
  const chest = find('ChestBone')
  const shoulder = find('Shoulder')
  const elbow = find('Elbow')
  const grip = find('Grip')

  // The GLB keys the glass as an independent root, exactly aligned at
  // bind time. Preserve that grip even between 25 fps samples.
  grip.attach(find('Glass'))

  const upper = pivot(shoulder)
  const forearm = pivot(elbow)
  const hand = pivot(grip)
  const free = pivot(find('Relax'))
  const head = pivot(find('Headwear').parent)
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

  return (clip, t, seconds = t, pitch = 0, yaw = 0, roll = 0) => {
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
      -0.92 * roll + 0.016 * inhale,
    )

    // The eyes acquire the comet ahead of the neck. As the cloud banks,
    // the head and hanging pompom each settle toward vertical.
    const seek = look ? -ease(t / 0.18) + 2 * ease((t - 0.39) / 0.97) - ease((t - 1.67) / 0.35) : 0
    const glance = toast ? ease(t / 0.22) * ease((1.12 - t) / 0.6) : 0
    head(
      turn(
        -0.44 * pitch + 0.024 * float + 0.082 * glance - 0.089 * reply,
        -0.086 * glance + 0.05 * seek + 0.096 * reply,
        -0.62 * roll - 0.047 * raise + 0.018 * inhale,
      ),
      ribs.position.z,
    )
    for (const eye of eyes)
      eye(
        turn(
          0.12 * glance - 0.08 * turnBack + 0.05 * bow,
          0.17 * seek - 0.14 * glance + 0.062 * reach + 0.073 * reply,
          0,
        ),
      )
    tassel(
      turn(-0.12 * float - 0.2 * pitch, 0, 0.13 * Math.sin(seconds * 2.35) - 0.42 * roll + 0.15 * bow),
    )
  }
}
