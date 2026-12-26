import { Box3, BufferGeometry, Float32BufferAttribute, Matrix3, Matrix4, Vector3 } from 'three'

// One cylindrical cut at the back. Split the angle locally, so filtering
// uses the nearest copy of each corner even at the U=0/1 boundary.
function closeSeam(a, b) {
  return Math.abs(a - b) <= 0.5 ? b : b + (a > b ? 1 : -1)
}

// The violet bulb already has 16 or 32 narrow strips per polar ring.
const fine = [1 / 16384]
const coarse = [0.25, ...fine]

function between(a, b, t) {
  return { p: a.p.clone().lerp(b.p, t), n: a.n.clone().lerp(b.n, t).normalize() }
}

function unwrap(part, matrix, shape) {
  const { position, normal } = part.geometry.attributes
  const transform = new Matrix3().getNormalMatrix(matrix)
  const vertices = []
  const box = new Box3()
  let front
  for (let i = 0; i < position.count; i++) {
    const p = new Vector3().fromBufferAttribute(position, i).applyMatrix4(matrix)
    const n = new Vector3().fromBufferAttribute(normal, i).applyNormalMatrix(transform)
    if (!front || p.z > front.z) front = p
    box.expandByPoint(p)
    vertices.push({ p, n })
  }
  const radius = box.getSize(new Vector3()).multiplyScalar(0.5)
  // Use the glass centre, not the midpoint of the silhouette. In particular
  // the radial poles of the heart and star are in their notches, so the two
  // lobes or lower points stay on distinct meridians. Normalize the axes
  // independently for flat glass and elongated pendants.
  const equator = front.y
  function map(vertex, pole = false) {
    const { x, y, z } = vertex.p
    const horizontal = Math.hypot(x / radius.x, z / radius.z)
    if (pole || horizontal < 1e-5) {
      vertex.u = NaN
      vertex.v = y > equator ? 1 : 0
    } else {
      vertex.u = 0.5 + Math.atan2(x / radius.x, z / radius.z) / (2 * Math.PI)
      vertex.v = 0.5 + Math.atan2((y - equator) / radius.y, horizontal) / Math.PI
    }
    return vertex
  }
  for (const vertex of vertices) map(vertex)
  const positions = [],
    normals = [],
    uvs = []
  function emit({ p, n, v }, u) {
    positions.push(p.x, p.y, p.z)
    normals.push(n.x, n.y, n.z)
    // A neighbouring face may use u ± 1. Quantize once at the precision
    // of Float32 just above 1 so both copies line up after wrapping.
    uvs.push(Math.round(u * 2 ** 23) / 2 ** 23, v)
  }

  // A single averaged U at a pole leaves a fan of missing wedges. Make
  // tapering strips on the very same triangle up to a fraction of a texel.
  // The final cap has physical area and a finite UV gradient. No extra
  // texels, duplicate pixels or changes to the Blender mesh are needed.
  function cap(pole, a, b) {
    const u = a.u
    const w = closeSeam(u, b.u)
    let left = a,
      right = b
    for (const t of shape === 'violet' ? fine : coarse) {
      const x = between(pole, a, t),
        y = between(pole, b, t)
      x.v = pole.v + (a.v - pole.v) * t
      y.v = pole.v + (b.v - pole.v) * t
      emit(left, u)
      emit(right, w)
      emit(y, w)
      emit(y, w)
      emit(x, u)
      emit(left, u)
      left = x
      right = y
    }
    emit(left, u)
    emit(right, w)
    emit(pole, (u + w) / 2)
  }

  // Split broad meridians identically on both sides of their shared
  // edge. This limits distortion between the detailed and distant mesh.
  // Longitude is undefined at the pole, so only compare its opposite edge.
  function span(a, b) {
    return Math.abs(closeSeam(a.u, b.u) - a.u) || 0
  }
  function triangle(a, b, c, depth = 0) {
    const ab = span(a, b),
      bc = span(b, c),
      ca = span(c, a)
    const max = Math.max(ab, bc, ca)
    if (max > 0.125 && depth < 6) {
      if (max === bc) return split(b, c, a, depth + 1)
      if (max === ca) return split(c, a, b, depth + 1)
      return split(a, b, c, depth + 1)
    }
    if (!Number.isFinite(a.u)) return cap(a, b, c)
    if (!Number.isFinite(b.u)) return cap(b, c, a)
    if (!Number.isFinite(c.u)) return cap(c, a, b)
    emit(a, a.u)
    emit(b, closeSeam(a.u, b.u))
    emit(c, closeSeam(a.u, c.u))
  }
  function split(a, b, c, depth) {
    const m = map(between(a, b, 0.5))
    triangle(a, m, c, depth)
    triangle(m, b, c, depth)
  }
  function face(a, b, c) {
    // The emerald has a bevel across the axis rather than a vertex at
    // either pole. Divide the shared edge at x=0 on both adjacent faces.
    if (shape === 'facet') {
      for (let edge = 0; edge < 3; edge++) {
        const p = a.p,
          q = b.p
        if (
          p.x * q.x < 0 &&
          Math.max(Math.abs(p.z), Math.abs(q.z)) < 0.001 &&
          Math.abs(p.y - q.y) < 0.001 &&
          Math.abs(p.y - equator) > 0.96 * radius.y
        ) {
          // Use the same endpoint order on both sides. A one-ULP mismatch
          // here could move a sample to the other side of the wrap.
          const pole = map(
            p.x < 0 ? between(a, b, p.x / (p.x - q.x)) : between(b, a, q.x / (q.x - p.x)),
            true,
          )
          triangle(pole, b, c)
          triangle(pole, c, a)
          return
        }
        const next = a
        a = b
        b = c
        c = next
      }
    }
    triangle(a, b, c)
  }
  const index = part.geometry.index?.array
  const get = (i) => vertices[index ? index[i] : i]
  for (let i = 0; i < (index?.length ?? position.count); i += 3) face(get(i), get(i + 1), get(i + 2))
  return new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(positions, 3))
    .setAttribute('normal', new Float32BufferAttribute(normals, 3))
    .setAttribute('uv', new Float32BufferAttribute(uvs, 2))
}

export function surfaceGeometry(template, shape) {
  template.updateWorldMatrix(true, true)
  const local = template.matrixWorld.clone().invert()
  const pieces = []
  template.traverse((part) => {
    if (!part.isMesh || !part.material?.name?.startsWith('Glass') || !part.geometry?.attributes.position)
      return
    const matrix = new Matrix4().multiplyMatrices(local, part.matrixWorld)
    pieces.push(unwrap(part, matrix, shape))
  })
  return pieces
}
