import { Box3, FrontSide, Matrix4, Ray, Raycaster, Vector3 } from 'three'

// In the Blender library, neighbouring triangles are close in space. A
// handful of inexpensive box tests replaces a full scan for every pointer
// sample. Keep the original triangle order, sidedness and precision, even
// at the notches, the seam and the boundary with the metal fittings.
const stride = 24 * 3

function bounds(mesh) {
  const { index, attributes, drawRange } = mesh.geometry
  const p = attributes.position
  const batches = []
  const v = new Vector3()
  const limit = Math.min(index.count, drawRange.start + drawRange.count)
  for (let start = drawRange.start; start < limit; start += stride) {
    const end = Math.min(start + stride, limit)
    const box = new Box3()
    for (let i = start; i < end; i++) box.expandByPoint(v.fromBufferAttribute(p, index.getX(i)))
    batches.push({ start, end, box: box.expandByScalar(1e-8) })
  }
  return { mesh, index, p, batches }
}

export function glassPicker(parts, holder, camera) {
  const caster = new Raycaster()
  const local = new Ray()
  const inverse = new Matrix4()
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3()
  const hit = new Vector3(),
    point = new Vector3()
  // Future unindexed or deformable models can use the native mesh path.
  const groups = parts.every(
    (mesh) =>
      mesh.geometry.index &&
      mesh.material.side === FrontSide &&
      !mesh.isSkinnedMesh &&
      !mesh.morphTargetInfluences,
  )
    ? parts.map(bounds)
    : null

  return (x, y) => {
    caster.setFromCamera({ x: x * 2 - 1, y: 1 - y * 2 }, camera)
    if (!groups) {
      const first = caster.intersectObjects(parts, false)[0]
      if (first?.object.material.name.startsWith('Glass')) return holder.worldToLocal(first.point)
      return
    }
    let distance = Infinity,
      painted = false
    for (const { mesh, p, index, batches } of groups) {
      local.copy(caster.ray).applyMatrix4(inverse.copy(mesh.matrixWorld).invert())
      for (const { start, end, box } of batches) {
        if (!local.intersectsBox(box)) continue
        for (let i = start; i < end; i += 3) {
          a.fromBufferAttribute(p, index.getX(i))
          b.fromBufferAttribute(p, index.getX(i + 1))
          c.fromBufferAttribute(p, index.getX(i + 2))
          if (!local.intersectTriangle(a, b, c, true, hit)) continue
          hit.applyMatrix4(mesh.matrixWorld)
          const d = caster.ray.origin.distanceTo(hit)
          if (d >= distance) continue
          distance = d
          painted = mesh.material.name.startsWith('Glass')
          point.copy(hit)
        }
      }
    }
    // The brush owns each returned point until the next sample.
    if (painted) return holder.worldToLocal(point.clone())
  }
}
