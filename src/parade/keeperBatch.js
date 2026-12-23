import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Matrix4, Mesh, Scene, Vector4 } from 'three'
import { mergeAttributes, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Nine vertex uniform vectors per rigid piece plus projection, below
// WebGL 2's minimum of 256. The portrait alone has vertex colours.
const capacity = 24

export function mergeKeeperGeometry(geometries) {
  if (geometries.some((g) => !g.index)) return mergeGeometries(geometries)
  const geometry = new BufferGeometry()
  // Keep the original local vertices. Only rebase the triangle indices,
  // directly into their final typed array to avoid a large temporary JS array.
  for (const key of Object.keys(geometries[0].attributes)) {
    const attributes = geometries.map((p) => p.attributes[key])
    geometry.setAttribute(key, geometries.length === 1 ? attributes[0] : mergeAttributes(attributes))
  }

  const Index = geometry.attributes.position.count >= 65535 ? Uint32Array : Uint16Array
  const indices = new Index(geometries.reduce((n, p) => n + p.index.count, 0))

  let vertex = 0,
    offset = 0
  for (const g of geometries) {
    const ix = g.index.array
    for (let j = 0; j < ix.length; j++) indices[offset + j] = ix[j] + vertex
    vertex += g.attributes.position.count
    offset += ix.length
  }
  return geometry.setIndex(new BufferAttribute(indices, 1))
}

function batch(parts) {
  const geometry = mergeKeeperGeometry(parts.map((part) => part.geometry))
  const material = parts[0].material.clone()
  material.defines = { KEEPER_PARTS: capacity }
  material.uniforms = {
    cabin: { value: false },
    poses: { value: null },
    normals: { value: null },
    pigments: {
      value: new Float32Array(parts.flatMap(({ material: m }) => m.uniforms.pigment.value.toArray())),
    },
    finishes: {
      value: new Float32Array(
        parts.flatMap(({ material: m }) => [m.uniforms.gloss.value, m.uniforms.metal.value]),
      ),
    },
  }
  const slots = new Uint8Array(geometry.attributes.position.count)
  const indices = geometry.index.array
  const groups = []
  let vertex = 0,
    offset = 0
  for (const [i, part] of parts.entries()) {
    const g = part.geometry
    const count = g.index.count

    slots.fill(i, vertex, vertex + g.attributes.position.count)
    if (!i || parts[i - 1].material !== part.material) groups.push({ offset, list: [] })
    const list = groups.at(-1).list
    if (list.length || parts[i + 1]?.material === part.material) {
      if (!g.boundingSphere) g.computeBoundingSphere()
      list.push({
        i,
        center: g.boundingSphere.center,
        indices: indices.subarray(offset, offset + count),
      })
    }
    vertex += g.attributes.position.count
    offset += count
  }

  geometry.setAttribute('piece', new BufferAttribute(slots, 1))
  return { geometry, material, groups: groups.filter((g) => g.list.length) }
}

// Match Three's opaque sort: materials are cloned by the stage in traversal
// order. Never split one material across draws, even on mirrored poses.
function plan(meshes) {
  if (
    meshes.some(
      (m) =>
        !m.geometry.index || m.isSkinnedMesh || m.morphTargetInfluences || Array.isArray(m.material),
    )
  )
    return null
  const groups = new Map()
  meshes.forEach((mesh, i) => {
    if (!groups.has(mesh.material)) groups.set(mesh.material, [])
    groups.get(mesh.material).push(i)
  })
  const batches = []
  let ids = []
  for (const group of groups.values()) {
    const color = meshes[group[0]].geometry.attributes.color
    if (group.length > capacity || (color && group.length > 1)) return null
    if (
      ids.length &&
      (ids.length + group.length > capacity || color || meshes[ids[0]].geometry.attributes.color)
    ) {
      batches.push(ids)
      ids = []
    }
    ids.push(...group)
  }
  if (ids.length) batches.push(ids)
  return batches.map((ids) => ({ ids, ...batch(ids.map((i) => meshes[i])) }))
}

function byDepth(a, b) {
  return a.z - b.z || a.id - b.id
}

// On a depth tie at a joint the last triangle wins. Update just the
// index ranges whose front-to-back order changed since the previous pose.
function sort(group, parts, index, point, projection) {
  let { list, offset } = group
  for (const entry of list) {
    const part = parts[entry.i]
    entry.z = point.copy(entry.center).applyMatrix4(part.matrixWorld).applyMatrix4(projection).z
    entry.id = part.id
  }
  list.sort(byDepth)
  for (const entry of list) {
    const { indices } = entry

    if (entry.offset !== offset) {
      entry.offset = offset
      index.array.set(indices, offset)
      index.addUpdateRange(offset, indices.length)
      index.needsUpdate = true
    }
    offset += indices.length
  }
}

export function keeperDrawing(resource, rig) {
  const meshes = []
  rig.traverse((m) => {
    if (m.isMesh) meshes.push(m)
  })
  // The GLB, clip bindings and eye pivots yield the same traversal order
  // for every clone. Only the immutable draw data belongs to the template.
  const batches = (resource.batches ??= plan(meshes))
  if (!batches) return rig
  const drawing = new Scene()
  const point = new Vector4()
  const projection = new Matrix4()
  const updates = []
  for (const { geometry, material, groups, ids } of batches) {
    const mesh = new Mesh(geometry, material)
    const parts = ids.map((i) => meshes[i])
    const localGroups = groups.map(({ list, offset }) => ({
      offset,
      list: list.map((entry) => ({ ...entry, offset: -1, z: 0, id: 0 })),
    }))
    mesh.frustumCulled = false
    updates.push((camera) => {
      const { geometry: local, material: shader } = mesh
      const { poses, normals } = shader.uniforms
      poses.value ??= new Float32Array(parts.length * 16)
      normals.value ??= new Float32Array(parts.length * 9)
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i]
        part.modelViewMatrix
          .multiplyMatrices(camera.matrixWorldInverse, part.matrixWorld)
          .toArray(poses.value, i * 16)
        part.normalMatrix.getNormalMatrix(part.modelViewMatrix).toArray(normals.value, i * 9)
      }
      if (!groups.length) return
      // Each canvas has its own geometry view and upload history.
      if (local.index === geometry.index)
        local.setIndex(geometry.index.clone().setUsage(DynamicDrawUsage))
      for (const group of localGroups) sort(group, parts, local.index, point, projection)
    })
    drawing.add(mesh)
  }
  drawing.onBeforeRender = (_, scene, camera) => {
    rig.updateMatrixWorld()
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    for (const update of updates) update(camera)
  }
  return drawing
}
