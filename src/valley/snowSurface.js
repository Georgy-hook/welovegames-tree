import { Box3, Matrix3, Matrix4, Ray, Triangle, Vector3 } from 'three'

// Snowfield is exported one strip at a time, so contiguous faces already form
// small patches. Cache their bounds in model space across all viewport layouts.
// Reordering the triangles can reduce locality but never changes the hit.
const patches = new WeakMap()

function bounds(geometry) {
  const prior = patches.get(geometry)
  if (prior) return prior
  const p = geometry.attributes.position
  const ids = geometry.index?.array
  const vertex = new Vector3()
  function split(first, end) {
    if (end - first <= 24 * 3) {
      const box = new Box3()
      for (let i = first; i < end; i++)
        box.expandByPoint(vertex.fromBufferAttribute(p, ids ? ids[i] : i))
      return { box: box.expandByScalar(1e-8), first, end }
    }
    const mid = first + Math.floor((end - first) / 6) * 3
    const left = split(first, mid)
    const right = split(mid, end)
    return { box: left.box.clone().union(right.box), left, right }
  }
  const tree = split(0, ids?.length ?? p.count)
  patches.set(geometry, tree)
  return tree
}

// Rebind after layout. Both endpoints of the frustum ray are transformed to
// local space, including the ultrawide instance stretch and the camera tilt.
// u,v refer to the unzoomed viewport. Keep sampling just outside it for actors
// entering or leaving the clearing. A miss leaves the caller's vector intact.
export function snowSurface(mesh, camera) {
  if (!mesh?.count) return () => null
  const p = mesh.geometry.attributes.position
  const ids = mesh.geometry.index?.array
  const world = new Matrix4()
  mesh.updateWorldMatrix(true, false)
  mesh.getMatrixAt(0, world)
  world.premultiply(mesh.matrixWorld)
  if (!world.determinant()) return () => null
  const normalMatrix = new Matrix3().getNormalMatrix(world)
  camera.updateWorldMatrix(true, false)
  const unproject = world
    .clone()
    .invert()
    .multiply(camera.matrixWorld)
    .multiply(camera.projectionMatrixInverse)
  const root = bounds(mesh.geometry)
  const ray = new Ray()
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3()
  const hit = new Vector3()
  let nearest

  function visit(node, target, normal) {
    if (!ray.intersectsBox(node.box)) return false
    if (node.left) {
      const found = visit(node.left, target, normal)
      return visit(node.right, target, normal) || found
    }
    let found = false
    for (let i = node.first; i < node.end; i += 3) {
      a.fromBufferAttribute(p, ids ? ids[i] : i)
      b.fromBufferAttribute(p, ids ? ids[i + 1] : i + 1)
      c.fromBufferAttribute(p, ids ? ids[i + 2] : i + 2)
      if (!ray.intersectTriangle(a, b, c, true, hit)) continue
      // A low ray can cross both a snowdrift and the slope behind it.
      const distance = hit.distanceToSquared(ray.origin)
      if (distance > nearest) continue
      nearest = distance
      target.copy(hit)
      if (normal) Triangle.getNormal(a, b, c, normal)
      found = true
    }
    return found
  }

  return function sample(u, v, target, normal) {
    if (!Number.isFinite(u) || !Number.isFinite(v)) return null
    const x = 2 * u - 1,
      y = 1 - 2 * v
    ray.origin.set(x, y, -1).applyMatrix4(unproject)
    ray.direction.set(x, y, 1).applyMatrix4(unproject).sub(ray.origin)
    nearest = ray.direction.lengthSq()
    if (!Number.isFinite(nearest) || !nearest) return null
    ray.direction.normalize()
    if (!visit(root, target, normal)) return null
    if (normal) normal.applyNormalMatrix(normalMatrix)
    return target.applyMatrix4(world)
  }
}
