import { DynamicDrawUsage, InstancedBufferAttribute, Matrix4, Quaternion, Vector3 } from 'three'

// The glass is rigid. Only the gold sleeves on the original GLB bend towards
// the midpoint between neighbouring centres. Both tips overlap by .044 on
// either side, exactly as they do on a straight two-unit Blender repeat.
function joints(mesh, capacity) {
  function attribute(name) {
    const attr = new InstancedBufferAttribute(new Float32Array(3 * capacity), 3)
    mesh.geometry.setAttribute(name, attr.setUsage(DynamicDrawUsage))
    return attr
  }
  const left = attribute('leftLink')
  const right = attribute('rightLink')
  mesh.material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute vec3 leftLink, rightLink;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 link = position.x < 0. ? leftLink : rightLink;
        transformed += smoothstep(.760, .989, abs(position.x)) * link;`,
      )
  }
  return { left, right }
}

export function beadChain(mesh, capacity, upload) {
  const { left, right } = joints(mesh, capacity)
  const centers = []
  const seam = new Uint8Array(capacity)
  const knot = new Vector3(),
    start = new Vector3(),
    end = new Vector3(),
    segment = new Vector3(),
    delta = new Vector3()
  const x = new Vector3(),
    y = new Vector3(),
    z = new Vector3()
  const matrix = new Matrix4()
  const tangent = new Vector3(),
    turn = new Quaternion()
  let count, pitch

  function append(p) {
    const center = (centers[count] ??= new Vector3())
    center.copy(p)
    seam[count++] = 0
  }

  // Along a sharp fold, a sphere alone can intersect the curve three
  // times and suddenly lose its first crossing. Blend chord and travelled
  // arc. More weight on arc prevents large shifts near a reversal.
  const bias = 1.8
  let reach
  function advance(p) {
    segment.subVectors(p, start)
    let length = segment.length()
    if (!length) return
    segment.multiplyScalar(1 / length)
    while (count < capacity) {
      const previous = centers[count - 1]
      const residual = reach - bias * length
      if (residual > 0 && previous.distanceToSquared(p) < residual * residual) {
        reach = residual
        break
      }
      // Solve |delta + t*segment| = reach - bias*t on this edge.
      delta.subVectors(start, previous)
      const b = bias * reach + delta.dot(segment)
      const c = Math.max(0, reach * reach - delta.lengthSq())
      const t = c / (b + Math.sqrt(Math.max(0, b * b - (bias * bias - 1) * c)))
      start.addScaledVector(segment, t)
      append(start)
      length -= t
      reach = pitch * (1 + bias)
    }
    start.copy(p)
  }

  // Take up the fractional step behind the trunk. Keep the rest of the
  // coil independent of both a distant pull and the history of pin edits.
  function joinBack(p, first) {
    const remaining = p.distanceTo(centers[count - 1]) / pitch
    const extra = remaining > 0.5
    const steps = Math.min(4, count - 1 - first)
    if (steps < 1 || count >= capacity) return
    if (extra) {
      for (let k = 0; k < steps; k++) {
        const i = count - 1 - k
        centers[i].lerp(centers[i - 1], ((1 - remaining) * (steps - k)) / (steps + 1))
      }
      append(p)
    } else {
      for (let k = steps - 1; k > 0; k--) {
        const i = count - 1 - k
        centers[i].lerp(centers[i + 1], remaining * (1 - k / steps))
      }
      centers[count - 1].copy(p)
    }
    seam[count - 1] = 1
    reach = pitch * (1 + bias)
  }

  function link(attr, i, neighbour, width, side) {
    if (neighbour < 0 || neighbour >= count) {
      // Slots in the instance buffer are reused. The former last pearl
      // may have had a neighbour when the cord was longer.
      attr.setXYZ(i, 0, 0, 0)
      return
    }
    attr.setXYZ(i, 0, 0, 0)
    delta.subVectors(centers[neighbour], centers[i]).multiplyScalar(0.5 / width)
    attr.setXYZ(i, delta.dot(x) - side, delta.dot(y), delta.dot(z))
  }

  return function wrap(points, width, _stops, phase = 0, seed = 0, bodies) {
    // Same 72 samples per turn and bearing as tinselPath. Split inside
    // an edge so even a fractional phase change moves the seam smoothly.
    const bearing = phase / 360 + (0.27 * Math.sin((seed >>> 0) % 51)) / (2 * Math.PI)
    let back = (Math.ceil(bearing) - bearing) * 72
    count = 0
    pitch = 1.96 * width
    reach = pitch * (1 + bias)
    let first = 0
    for (let i = 0; i < points.length; i++) {
      const p = points[i]
      end.copy(p)
      if (p.front) end.z += 0.22 * width
      if (!i) {
        append(end)
        start.copy(end)
        continue
      }
      if (i >= back && back < points.length - 1) {
        knot.copy(start).lerp(end, back - i + 1)
        if (back < 18) {
          // A short hidden lead has no room to take up slack. String it
          // backwards from the same seam so crossing phase zero doesn't
          // displace any of the pearls on the visible side of the tree.
          count = 0
          append(knot)
          start.copy(knot)
          reach = pitch * (1 + bias)
          for (let j = i - 1; j >= 0; j--) advance(points[j])
          for (let a = 0, b = count - 1; a < b; a++, b--) {
            const swap = centers[a]
            centers[a] = centers[b]
            centers[b] = swap
          }
          start.copy(knot)
          seam[count - 1] = 1
          reach = pitch * (1 + bias)
        } else {
          advance(knot)
          joinBack(knot, first)
        }
        first = count - 1
        back += 72
      }
      advance(end)
    }
    // At a hairpin, make room for the rigid spherical shells while the
    // adjacent gold links take up the small difference in spacing.
    for (let pass = 0; pass < 8; pass++) {
      let changed = false
      for (let j = 1; j < count; j++) {
        const i = pass % 2 ? count - j : j
        const a = centers[i - 1],
          b = centers[i]
        delta.subVectors(b, a)
        const d = delta.length()
        if (d > 1e-8 && (d < 1.86 * width || d > 2.04 * width)) {
          const target = d < 1.86 * width ? 1.86 * width : 2.04 * width
          const correction = 0.5 * (target / d - 1)
          a.addScaledVector(delta, -correction)
          b.addScaledVector(delta, correction)
          changed = true
        }
      }
      if (!changed) break
    }
    // A very sharp fold can push a newly separated bead sideways into
    // nearby glass. Project its whole sleeve outside the lifted body.
    if (bodies?.length) {
      for (const body of bodies) {
        const radius = body.r + 1.14 * width
        const cz = body.z + (body.lift ?? 0)
        for (let i = 0; i < count; i++) {
          const p = centers[i]
          if (Math.abs(p.x - body.x) >= radius || Math.abs(p.y - body.y) >= radius || p.z <= cz - radius)
            continue
          delta.set(p.x - body.x, p.y - body.y, p.z - cz)
          const d2 = delta.lengthSq()
          if (d2 === 0) p.z -= radius
          else if (d2 < radius * radius) p.addScaledVector(delta, radius / Math.sqrt(d2) - 1)
        }
      }
    }
    // Transport the transverse axis. A quaternion from +X alone rolls
    // abruptly as the path comes around the back of the tree towards -X.
    for (let i = 0; i < count; i++) {
      const p = centers[i]
      x.subVectors(centers[Math.min(i + 1, count - 1)], centers[Math.max(0, i - 1)])
      if (x.lengthSq() < 1e-8) x.set(1, 0, 0)
      x.normalize()
      if (!i || seam[i]) y.set(0, 1, 0)
      else y.applyQuaternion(turn.setFromUnitVectors(tangent, x))
      tangent.copy(x)
      z.crossVectors(x, y)
      if (z.lengthSq() < 1e-8) {
        if (Math.abs(x.y) < 0.9) y.set(0, 1, 0)
        else y.set(0, 0, 1)
        z.crossVectors(x, y)
      }
      z.normalize()
      y.crossVectors(z, x)
      link(left, i, i - 1, width, -1)
      link(right, i, i + 1, width, 1)
      matrix.makeBasis(x, y, z).multiplyScalar(width).setPosition(p)
      matrix.elements[15] = 1
      mesh.setMatrixAt(i, matrix)
    }
    mesh.count = count
    upload(mesh.instanceMatrix, count)
    upload(left, count)
    upload(right, count)
  }
}
