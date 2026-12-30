import { Matrix4, Vector3 } from 'three'

// Read after render, when the world matrices describe the displayed pose.
// The snow plane belongs to Miro's parent, before recentering and camera tilt.
// Project the entire sole, including the upturned toe, but measure clearance
// from its lowest vertex. Otherwise toe roll can leave a track in midair.
export function createKeeperContacts(body, side) {
  const root = body.getObjectByName('Miro')
  const soles = ['L', 'R'].map((side) =>
    root.getObjectByName('Ankle' + side).children.find((child) => child.name.startsWith('Lug_sole')),
  )
  const tip = root.getObjectByName('Non_slip_foot')
  const local = new Matrix4()
  const point = new Vector3()
  function measure(mesh, facing, step = 0) {
    const vertices = mesh.geometry.attributes.position
    const model = local.multiplyMatrices(root.matrix, mesh.parent.matrix).multiply(mesh.matrix).elements
    let left = Infinity,
      right = -Infinity,
      bottom = Infinity,
      clearance = Infinity
    for (let i = 0; i < vertices.count; i++) {
      point.fromBufferAttribute(vertices, i)
      clearance = Math.min(
        clearance,
        model[1] * point.x + model[5] * point.y + model[9] * point.z + model[13],
      )
      point.applyMatrix4(mesh.matrixWorld)
      left = Math.min(left, point.x)
      right = Math.max(right, point.x)
      bottom = Math.min(bottom, point.y)
    }
    // Ignore sub-millimetre keyframe noise. Return unmirrored stage units
    // [centre x, snow y, footprint width, lift], relative to the canvas side.
    const lift = clearance - step < 0.0001 ? 0 : clearance - step
    return [
      ((left + right) * facing) / (2 * side),
      (lift - bottom) / side,
      (right - left) / side,
      lift / side,
    ]
  }
  return (clip, facing, porch) => {
    const contacts = soles.map((mesh, i) => measure(mesh, facing, i ? porch?.right : porch?.left))
    if (clip === 'Greet') contacts.push(measure(tip, facing))
    return contacts
  }
}
