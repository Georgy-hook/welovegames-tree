// Check each connected hand after GLB export, in the same local coordinates as Blender.
// This tests seams, folds and grip contact. It cannot judge a silhouette or a pose.
// Inspect the five pieces under the cabinet lights as well, especially in profile.
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { readFileSync } from 'node:fs'
import { Vector3 as V, Box3, Ray, Color, Triangle } from 'three'
const bytes = readFileSync(process.argv[2] ?? 'public/parade/porcelain.glb')
const { scene } = await new GLTFLoader()
  .setMeshoptDecoder(MeshoptDecoder)
  .parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '')
scene.updateMatrixWorld(true)
// Match the join tolerance and tint of the current porcelain master.
// Angles refer to adjacent face normals, not the bend of a finger.
const maxFold = 60
const contactTolerance = 0.004
const maxPenetration = 0.005
const fmt = (v) =>
  v
    .toArray()
    .map((n) => n.toFixed(3))
    .join(',')
function shells(doll) {
  const triangles = [],
    points = new Map(),
    parents = []
  function root(i) {
    while (parents[i] != null) {
      const p = parents[i]
      parents[i] = parents[p] ?? p
      i = p
    }
    return i
  }
  function union(a, b) {
    a = root(a.id)
    b = root(b.id)
    if (a !== b) parents[Math.max(a, b)] = Math.min(a, b)
  }
  doll.traverse((m) => {
    if (!m.isMesh) return
    const {
      attributes: { position, color },
      index,
    } = m.geometry
    const vertices = Array.from({ length: position.count }, (_, i) => {
      const v = doll.worldToLocal(new V().fromBufferAttribute(position, i).applyMatrix4(m.matrixWorld))
      // Convert from the glTF Y-up convention, with the layout of the master scene removed.
      v.set(v.x, -v.z, v.y)
      const key = v
        .toArray()
        .map((n) => Math.round(n * 1e6))
        .join(',')
      if (!points.has(key)) {
        v.id = points.size
        points.set(key, v)
      }
      return points.get(key)
    })
    const id = (i) => (index ? index.getX(i) : i)
    for (let i = 0; i < (index?.count ?? position.count); i += 3) {
      const a = vertices[id(i)],
        b = vertices[id(i + 1)],
        c = vertices[id(i + 2)]
      union(a, b)
      union(a, c)
      const t = new Triangle(a, b, c)
      t.rgb = color ? new Color().fromBufferAttribute(color, id(i)).getHexString() : 'none'
      triangles.push(t)
    }
  })
  const groups = new Map()
  for (const t of triangles) {
    const k = root(t.a.id)
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(t)
  }
  return [...groups.values()].map((faces) => {
    const box = new Box3(),
      colors = new Map()
    for (const t of faces) {
      box.expandByPoint(t.a).expandByPoint(t.b).expandByPoint(t.c)
      colors.set(t.rgb, 1 + (colors.get(t.rgb) ?? 0))
    }
    return {
      faces,
      box,
      center: box.getCenter(new V()),
      rgb: [...colors].sort((a, b) => b[1] - a[1])[0][0],
    }
  })
}

// Approximate hand centres in doll-local Blender coordinates, negative X first.
// Additional matching shells in the same region are included, even tiny pieces.
const locations = {
  juice: [
    [-0.265, -0.652, 0.757],
    [0.265, -0.652, 0.757],
  ],
  tabula: [
    [-0.087, -0.525, 0.708],
    [0.155, -0.506, 0.912],
  ],
  welovegames: [
    [-0.409, -0.519, 1.103],
    [0.313, -0.26, 0.693],
  ],
  bigrussianmum: [
    [-0.294, -0.468, 0.899],
    [0.363, -0.367, 0.679],
  ],
  dmitry_bale: [
    [-0.299, -0.205, 0.717],
    [0.319, -0.202, 0.658],
  ],
}
// The elbow is sculpted into the sleeve except for the short-sleeved jersey.
// Select these parts independently of the mirrored hand grips and cuff stripes.
const sleeves = {
  juice: '809557',
  tabula: 'bb1928',
  welovegames: 'fff5e3',
  bigrussianmum: 'da2023',
  dmitry_bale: '315dad',
}
const ray = new Ray(),
  hit = new V()
function pierces(a, b) {
  for (let i = 0; i < 3; i++) {
    const v = a.v[i],
      w = a.v[(i + 1) % 3]
    ray.origin.copy(v)
    ray.direction.subVectors(w, v).normalize()
    if (
      ray.intersectTriangle(b.a, b.b, b.c, false, hit) &&
      hit.distanceToSquared(v) < v.distanceToSquared(w) - 1e-14 &&
      hit.distanceToSquared(v) > 1e-14
    )
      return true
  }
  return false
}
// Sweep the AABBs for transversal intersections. Skip neighbouring and coplanar faces.
function crossings(faces) {
  let count = 0
  faces.sort((a, b) => a.box.min.x - b.box.min.x)
  for (let i = 0; i < faces.length; i++) {
    const a = faces[i]
    for (let j = i + 1; j < faces.length; j++) {
      const b = faces[j]
      if (b.box.min.x > a.box.max.x) break
      if (!a.box.intersectsBox(b.box) || a.v.some((v) => b.v.includes(v))) continue
      if (pierces(a, b) || pierces(b, a)) count++
    }
  }
  return count
}
function analyze(name, parts) {
  if (!parts.length) {
    console.log(name, 'MISSING')
    process.exitCode = 1
    return
  }
  const faces = parts.flatMap((p) => p.faces),
    edges = new Map(),
    vertices = new Map()
  let zero = 0,
    open = 0,
    multi = 0,
    flip = 0,
    pinch = 0,
    inverted = 0
  for (const part of parts) {
    let volume = 0
    for (const f of part.faces) {
      f.v = [f.a, f.b, f.c]
      f.box = new Box3().setFromPoints(f.v)
      f.n = f.getNormal(new V())
      volume += new V().crossVectors(f.a, f.b).dot(f.c)
      if (f.getArea() < 1e-12) zero++
      for (let i = 0; i < 3; i++) {
        const a = f.v[i],
          b = f.v[(i + 1) % 3],
          c = f.v[(i + 2) % 3]
        const key = a.id < b.id ? a.id + ':' + b.id : b.id + ':' + a.id
        if (!edges.has(key)) edges.set(key, [])
        edges.get(key).push({ a, b, f })
        if (!vertices.has(a)) vertices.set(a, new Map())
        vertices.get(a).set(b, c)
      }
    }
    if (volume <= 0) inverted++
  }
  let worst = 0,
    pos
  let sharp = 0
  for (const e of edges.values()) {
    if (e.length === 1) {
      open++
      continue
    }
    if (e.length > 2) {
      multi++
      continue
    }
    const [x, y] = e
    if (x.a === y.a) flip++
    const angle = (x.f.n.angleTo(y.f.n) * 180) / Math.PI
    if (angle > maxFold) sharp++
    if (angle > worst) {
      worst = angle
      pos = fmt(x.a.clone().lerp(x.b, 0.5))
    }
  }
  // On an oriented closed surface each vertex must have exactly one cyclic fan.
  if (!open && !multi && !flip)
    for (const link of vertices.values()) {
      let start = link.keys().next().value,
        current = start
      const visited = new Set()
      while (link.has(current) && !visited.has(current)) {
        visited.add(current)
        current = link.get(current)
      }
      if (current !== start || visited.size !== link.size) pinch++
    }
  const genus =
    open || multi || flip || pinch || zero
      ? '?'
      : parts.length - (vertices.size - edges.size + faces.length) / 2
  const cross = crossings(faces)
  const defects = { open, multi, pinch, flip, zero, inverted, genus, cross, sharp }
  if (parts.length !== 1 || Object.values(defects).some((n) => n !== 0)) {
    console.error(name, { shells: parts.length, ...defects, peak: worst, at: pos })
    process.exitCode = 1
  } else console.log(name, faces.length + ' triangles, max bend ' + worst.toFixed(1) + '°')
}

// A ray exactly on a shared edge can count both triangles, especially after
// meshopt quantization. Break ties with a third, unrelated direction.
const directions = [new V(0.87, 0.31, 0.51), new V(-0.49, 0.81, -0.29), new V(0.33, -0.57, 0.91)].map(
  (v) => v.normalize(),
)
function insideProp(point, faces) {
  let votes = 0
  for (const direction of directions) {
    ray.set(point, direction)
    let hits = 0
    for (const f of faces)
      if (ray.intersectsBox(f.box) && ray.intersectTriangle(f.a, f.b, f.c, false, hit)) hits++
    votes += hits % 2 ? 1 : -1
    if (Math.abs(votes) === 2) break
  }
  return votes > 0
}

// Test the hand vertices against the actual prop triangles.
// The opposed pads should meet both sides of the shaft. With the larger fruit
// the two contact zones are the thumb and the underside of the mandarin.
function grip(name, part, prop, fruit) {
  if (!part || !prop) {
    console.error(name, 'Missing grip or prop')
    process.exitCode = 1
    return
  }
  const vertices = new Set(part.faces.flatMap((f) => [f.a, f.b, f.c]))
  const pad = new V()
  const contacts = [0, 0]
  for (const f of prop.faces) f.box ??= new Box3().setFromPoints([f.a, f.b, f.c])
  let deepest = 0,
    at
  function probe(v, vertex) {
    if (prop.box.distanceToPoint(v) > (vertex ? contactTolerance : 0)) return
    let distance = Infinity
    for (const f of prop.faces) {
      if (f.box.distanceToPoint(v) >= distance) continue
      distance = Math.min(distance, f.closestPointToPoint(v, pad).distanceTo(v))
    }
    if (vertex && distance < contactTolerance) {
      const cut = fruit ? v.z - prop.center.z : v.y - prop.center.y
      if (Math.abs(cut) >= (fruit ? 0.026 : 0.007)) contacts[cut < 0 ? 0 : 1]++
    }
    if (distance > deepest && prop.box.containsPoint(v) && insideProp(v, prop.faces)) {
      deepest = distance
      at = fmt(v)
    }
  }
  for (const v of vertices) probe(v, true)
  // Sample between vertices too, without inflating the original contact counts.
  const middle = new V()
  for (const f of part.faces) {
    if (!prop.box.intersectsBox(f.box)) continue
    probe(f.getMidpoint(middle), false)
    for (let i = 0; i < 3; i++) {
      const a = f.v[i],
        b = f.v[(i + 1) % 3]
      if (a.id < b.id) probe(middle.lerpVectors(a, b, 0.5), false)
    }
  }
  const target = fruit ? 'mandarin' : 'wand'
  if (deepest > maxPenetration) {
    console.error(name, target, 'penetration', deepest.toFixed(6), 'at', at, 'limit', maxPenetration)
    process.exitCode = 1
  } else console.log(name, target, 'penetration', deepest.toFixed(6))
  if (contacts.some((count) => count < 3)) {
    console.error(name, 'Lost contact with ' + target, contacts)
    process.exitCode = 1
  }
}

for (const [name, anchors] of Object.entries(locations)) {
  const doll = scene.getObjectByName('doll_' + name)
  if (!doll) {
    console.log(name, 'MISSING')
    process.exitCode = 1
    continue
  }
  const hands = [[], []]
  const pieces = shells(doll)
  for (const part of pieces) {
    if (!['ffdcb7', 'ffe2bf'].includes(part.rgb)) continue
    const d = anchors.map((a) => part.center.distanceTo(new V(...a)))
    const k = d[0] <= d[1] ? 0 : 1
    if (d[k] > 0.205) continue
    hands[k].push(part)
  }
  const fruit = name === 'juice'
  const prop =
    name !== 'juice' && name !== 'tabula'
      ? null
      : fruit
        ? pieces.find((p) => p.rgb === 'ff7813' && p.box.min.y < -0.86)
        : pieces.find(
            (p) =>
              p.rgb === 'f6b534' &&
              p.box.min.z < 0.66 &&
              p.box.max.z > 1.22 &&
              p.box.min.y < -0.5 &&
              p.box.min.x < 0 &&
              p.box.max.x > 0,
          )
  hands.forEach((parts, i) => {
    const label = name + (i ? ' left' : ' right')
    analyze(label, parts)
    const side = i ? 1 : -1
    const arm = pieces.filter(
      ({ center, box }) =>
        center.x * side > 0.29 && center.z > 0.7 && center.z < 1.24 && box.max.z - box.min.z > 0.22,
    )
    analyze(
      label + ' sleeve',
      arm.filter((p) => p.rgb === sleeves[name] && p.box.max.z > 1.18),
    )
    if (name === 'dmitry_bale')
      analyze(
        label + ' forearm',
        arm.filter((p) => p.rgb === 'ffdcb7' && p.center.x * side > 0.41),
      )
    if (fruit || name === 'tabula') grip(label, parts[0], prop, fruit)
  })
}
