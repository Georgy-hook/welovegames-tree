import { BufferGeometry, BufferAttribute, Matrix3, Vector3 } from 'three'

function gloss(name) {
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
      vector
        .fromBufferAttribute(normal, i)
        .applyNormalMatrix(normalMatrix)
        .toArray(normals, n * 3)
      colours[n * 3] = Math.round(255 * r * (color?.getX(i) ?? 1))
      colours[n * 3 + 1] = Math.round(255 * g * (color?.getY(i) ?? 1))
      colours[n * 3 + 2] = Math.round(255 * b * (color?.getZ(i) ?? 1))
      finish[n * 2] = radiation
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
