import { BufferGeometry, BufferAttribute, Matrix3, Vector3 } from 'three'
import { room } from './hearth.js'

// Keep the room address in the existing finish byte. The hamlet's Blender
// materials are shared by many meshes (including lanterns and fairy lights).
// Use the local bounds of each pane, including the arch over the inn glass.
const panelParts = new Set([
  'Glaze Sea',
  'Glaze Willow',
  'Glaze Chestnut',
  'Wood',
  'Spruce',
  'Metal Malt',
  'MetalGold',
  'MetalIron',
  'GlowLight',
])
function address(house, material, { x, y, z }, emission) {
  if (house === 'Bakery') {
    if (material === 'Oak' && x > -1.61 && x < -0.5 && y < 2 && z > 1.59) return room.door + 2
    // Panel, handle, muntins, glass and applied trim travel as one leaf.
    if (x > -1.55 && x < -0.55 && y < 1.96 && z > 1.6 && z < 2 && panelParts.has(material))
      return room.door + (emission ? 1 : 0)
    if (material === 'GlowPane' && z > 1.7) return room.bakery
    if (material === 'GlowLight' && y > 3 && z > 1.6) return room.bakeryLoft
  }
  if (house === 'Chalet') {
    if (material === 'GlowPane' && x > 0 && z > 1.7) return room.chalet
    if (material === 'GlowLight' && y > 2.8 && Math.abs(x) < 0.5 && z < 2) return room.chaletLoft
  }
  if (house === 'Workshop' && material === 'GlowLight' && x < 1 && z > 1.65 && z < 1.8 && y < 1.85)
    return room.workshop
  if (
    house === 'Inn' &&
    (material === 'GlowLight' || material === 'GlowCream') &&
    Math.abs(x) > 1.1 &&
    z > 2 &&
    z < 2.1 &&
    y < 2.13
  )
    return x < 0 ? room.innLeft : room.innRight
  return emission
}

const glass = new Set([
  'GlowPane',
  'GlowLight',
  'GlowCream',
  'Glow Opal',
  'Glow Wicker',
  'Glow Cathedral',
])

function gloss(name) {
  if (glass.has(name)) return 128
  if (name.startsWith('Metal')) return 255
  if (name.startsWith('Berry')) return 170
  if (name.startsWith('Glaze') || name.startsWith('Ice')) return 65
  return 0
}

// One immutable vertex buffer for each Blender prototype, including the
// mouldings, timbers and glass. The instance matrix places the entire kit.
export function joinPrototype(root) {
  root.updateWorldMatrix(true, true)
  const parts = []
  let count = 0,
    length = 0
  root.traverse((node) => {
    if (!node.isMesh) return
    const {
      index,
      attributes: { position },
    } = node.geometry
    count += position.count
    length += index?.count ?? position.count
    parts.push(node)
  })
  const pos = new Float32Array(count * 3),
    normals = new Float32Array(count * 3)
  const colours = new Uint8Array(count * 3),
    finish = new Uint8Array(count * 2)
  const index = new (count > 65535 ? Uint32Array : Uint16Array)(length)
  const vector = new Vector3()
  const normalMatrix = new Matrix3()
  let offset = 0,
    cursor = 0
  for (const node of parts) {
    const { material, geometry, matrixWorld } = node
    const { position, normal, color } = geometry.attributes
    normalMatrix.getNormalMatrix(matrixWorld)
    const { r, g, b } = material.color
    const radiation = material.name.startsWith('Glow') ? 255 : 0
    const specular = gloss(material.name)
    for (let i = 0; i < position.count; i++) {
      const n = offset + i
      vector
        .fromBufferAttribute(position, i)
        .applyMatrix4(matrixWorld)
        .toArray(pos, n * 3)
      finish[n * 2] =
        radiation || root.name === 'Bakery' ? address(root.name, material.name, vector, radiation) : 0
      // The stationary panel in the original house extends into the top
      // stair. Free that edge and its trim before swinging the door open.
      if (finish[n * 2] === room.door) pos[n * 3 + 1] = Math.max(0.292, vector.y)
      vector
        .fromBufferAttribute(normal, i)
        .applyNormalMatrix(normalMatrix)
        .toArray(normals, n * 3)
      colours[n * 3] = Math.round(255 * r * (color?.getX(i) ?? 1))
      colours[n * 3 + 1] = Math.round(255 * g * (color?.getY(i) ?? 1))
      colours[n * 3 + 2] = Math.round(255 * b * (color?.getZ(i) ?? 1))
      finish[n * 2 + 1] = specular
    }
    const ids = geometry.index
    for (let i = 0, l = ids?.count ?? position.count; i < l; i++)
      index[cursor++] = offset + (ids ? ids.getX(i) : i)
    offset += position.count
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(pos, 3))
  geo.setAttribute('normal', new BufferAttribute(normals, 3))
  geo.setAttribute('color', new BufferAttribute(colours, 3, true))
  geo.setAttribute('finish', new BufferAttribute(finish, 2, true))
  geo.setIndex(new BufferAttribute(index, 1))
  geo.computeBoundingSphere()
  return geo
}
