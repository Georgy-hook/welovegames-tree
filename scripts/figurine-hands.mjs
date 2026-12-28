// Check each connected hand after GLB export, in the same local coordinates as Blender.
// Check seams, folds, grips and fitted accessories. This cannot judge silhouettes or poses.
// Inspect all six pieces under the cabinet lights as well, especially in profile.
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

// Every seam on a closed piece has one edge in each direction. Work on
// coincident positions so GLB vertex splits at material boundaries are harmless.
function closedSeams(name, parts) {
  const edges = new Set()
  for (const { faces } of parts) {
    edges.clear()
    for (const { a, b, c } of faces)
      for (const [u, v] of [
        [a, b],
        [b, c],
        [c, a],
      ]) {
        const key = u.id + ':' + v.id
        if (u === v || edges.has(key)) return check(name, false, 'Overlapping edge at ' + fmt(u))
        edges.add(key)
      }
    for (const { a, b, c } of faces)
      if (
        !edges.has(b.id + ':' + a.id) ||
        !edges.has(c.id + ':' + b.id) ||
        !edges.has(a.id + ':' + c.id)
      )
        return check(name, false, 'Open seam at ' + fmt(a))
  }
  check(name, parts.length > 0, parts.length + ' closed parts')
}

// Approximate hand centres in doll-local Blender coordinates, negative X first.
// Additional matching shells in the same region are included, even tiny pieces.
const locations = {
  juice: [
    [-0.265, -0.652, 0.757],
    [0.265, -0.652, 0.757],
  ],
  tabula: [
    [-0.025, -0.525, 0.739],
    [0.193, -0.521, 0.948],
  ],
  welovegames: [
    [-0.409, -0.519, 1.103],
    [0.313, -0.26, 0.693],
  ],
  bigrussianmum: [
    [-0.317, -0.43, 0.771],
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

// Measure cross-sections of the exported pieces, independent of vertex order
// and of the material batches used to store them in the GLB.
function section(part, origin, direction) {
  ray.set(origin, direction)
  let near = Infinity,
    far = -Infinity
  for (const f of part.faces)
    if (ray.intersectTriangle(f.a, f.b, f.c, false, hit)) {
      const d = hit.distanceTo(origin)
      near = Math.min(near, d)
      far = Math.max(far, d)
    }
  return { near, far }
}
function check(label, pass, details) {
  if (pass) console.log(label, details)
  else {
    console.error(label, 'FAILED', details)
    process.exitCode = 1
  }
}
function badge(parts) {
  const target = new V(0.14, -0.28, 1.055)
  const layers = ['315dad', 'f6b534', '192f62', 'fff5e3'].map((rgb) =>
    parts.find((p) => p.rgb === rgb && p.box.distanceToPoint(target) < 0.05),
  )
  if (layers.includes(undefined)) return check('Bale badge', false, 'Missing layer')
  const origin = new V(),
    front = new V(0, 1, 0)
  const min = [Infinity, Infinity, Infinity],
    counts = [0, 0, 0],
    overlaps = [0, 0, 0]
  // From the front, each layer must stand proud of the one underneath,
  // and the backs should be set into it rather than floating off the jersey.
  for (let i = -16; i <= 16; i++)
    for (let j = -22; j <= 22; j++) {
      origin.set(0.14 + i * 0.005, -1, 1.05 + j * 0.005)
      const samples = layers.map((layer) => section(layer, origin, front))
      for (let k = 0; k < 3; k++) {
        const a = samples[k],
          b = samples[k + 1]
        if (!Number.isFinite(b.near)) continue
        counts[k]++
        min[k] = Math.min(min[k], Number.isFinite(a.near) ? a.near - b.near : -Infinity)
        if (a.near < b.far) overlaps[k]++
      }
    }
  const labels = ['rim', 'shield', 'star']
  labels.forEach((label, i) =>
    check(
      'Bale ' + label,
      counts[i] >= [800, 450, 130][i] && min[i] >= 0.001 && overlaps[i] >= 0.8 * counts[i],
      `relief ${min[i].toFixed(4)}, embedded ${overlaps[i]}/${counts[i]}`,
    ),
  )
}

function joined(a, b) {
  if (!a.box.intersectsBox(b.box)) return false
  for (const p of [a, b])
    for (const f of p.faces) {
      f.v ??= [f.a, f.b, f.c]
      f.box ??= new Box3().setFromPoints(f.v)
    }
  return a.faces.some(
    (f) =>
      b.box.intersectsBox(f.box) &&
      b.faces.some((g) => f.box.intersectsBox(g.box) && (pierces(f, g) || pierces(g, f))),
  )
}
// Silhouette distances in the five resting poses. The thumb side lies
// above the index finger in this projection, measured from the cuff.
const resting = {
  welovegames: [null, [0.423, 0.797, 34]],
  bigrussianmum: [
    [-0.433, 0.85, 41],
    [0.481, 0.775, 48],
  ],
  dmitry_bale: [
    [-0.435, 0.787, 31],
    [0.439, 0.751, 45],
  ],
}
function thumbReach(name, label, hand, side) {
  const pose = resting[name]?.[side]
  if (!pose || !hand) return
  const [x, z, degrees] = pose
  const angle = (degrees * Math.PI) / 180
  const cos = Math.cos(angle),
    sin = Math.sin(angle)
  let longest = 0,
    thumb = 0
  for (const f of hand.faces)
    for (const v of f.v) {
      const dx = (v.x - x) * (side ? -1 : 1),
        dz = v.z - z
      const along = dx * cos - dz * sin
      longest = Math.max(longest, along)
      if (dx * sin + dz * cos > 0.11) thumb = Math.max(thumb, along)
    }
  const ratio = thumb / longest
  check(label + ' thumb', ratio > 0.53 && ratio < 0.75, 'projected reach ' + ratio.toFixed(3))
}

// Cuffs must capture the wrist. The rest of the garment, including
// the pocket trim and coat buttons, must stay clear of the fingertips.
function fit(name, label, hand, pieces, arm) {
  if (!hand) return
  const joint = name === 'dmitry_bale' ? 'ffdcb7' : sleeves[name]
  const attached = arm.find((p) => p !== hand && p.rgb === joint && joined(hand, p))
  if (!attached) return check(label, false, 'Detached wrist')
  cuffFit(name, label + ' cuff', hand, pieces, attached)
  if (name === 'juice' || name === 'tabula') return
  const clothing = pieces.filter((p) => {
    if (name === 'bigrussianmum') return (p.rgb === 'da2023' && p.center.y > 0) || p.rgb === 'f6b534'
    if (name === 'dmitry_bale') return p.rgb === '315dad' && Math.abs(p.center.x) < 0.02
    return p.rgb === 'ebd3b7' || p.rgb === 'fff6dd'
  })
  const hit = clothing.find((p) => joined(hand, p))
  check(
    label,
    clothing.length > 0 && !hit,
    hit ? 'Clips ' + hit.rgb + ' at ' + fmt(hit.center) : 'clothing clearance',
  )
}

// Skin can exit through the opening, including a recessed cap. Check the
// side wall independently of the join with the arm and decorative piping.
const cuffs = {
  juice: ['698142'],
  tabula: ['8c1123'],
  welovegames: ['efd3b2', 'e5c6a0'],
  bigrussianmum: ['fffaf1'],
  dmitry_bale: ['21438c'],
}
function cuffFit(name, label, hand, pieces, arm) {
  const cuff = pieces.find(
    (p) => cuffs[name].includes(p.rgb) && arm.center.x * p.center.x > 0 && hand.box.intersectsBox(p.box),
  )
  if (!cuff || !joined(hand, cuff) || !joined(arm, cuff))
    return check(label, false, 'Missing cuff or wrist contact')
  // The broad flat cap facing the elbow gives the axis even if the opening is flared.
  const forward = hand.center.clone().sub(cuff.center)
  const rear = cuff.faces
    .filter((f) => f.getNormal(new V()).dot(forward) < 0)
    .sort((a, b) => b.getArea() - a.getArea())[0]
  if (!rear) return check(label, false, 'Missing rear cap')
  const axis = rear.getNormal(new V()).negate()
  const depths = cuff.faces.flatMap((f) => f.v.map((v) => v.dot(axis)))
  const back = Math.min(...depths) + contactTolerance
  const front = Math.max(...depths) - contactTolerance
  const radial = new V(),
    cut = new V()
  let worst = 0,
    at,
    probes = 0
  function probe(v) {
    // At every azimuth, a ray from the skin outward must hit the fabric.
    radial.subVectors(v, cuff.center)
    radial.addScaledVector(axis, -radial.dot(axis))
    if (radial.lengthSq() < 1e-12) return
    probes++
    ray.set(v, radial.normalize())
    if (cuff.faces.some((f) => ray.intersectTriangle(f.a, f.b, f.c, false, hit))) return
    const depth = front + contactTolerance - v.dot(axis)
    if (depth > worst) {
      worst = depth
      at = fmt(v)
    }
  }
  // Also clip edges at the rim so that long triangles cannot straddle the test.
  const vertices = new Set()
  for (const f of hand.faces) {
    for (let i = 0; i < 3; i++) {
      const a = f.v[i],
        b = f.v[(i + 1) % 3]
      vertices.add(a)
      if (a.id > b.id) continue
      const start = a.dot(axis),
        end = b.dot(axis)
      for (const d of [back, front])
        if ((start - d) * (end - d) < 0) probe(cut.lerpVectors(a, b, (d - start) / (end - start)))
    }
  }
  for (const v of vertices) if (v.dot(axis) >= back && v.dot(axis) <= front) probe(v)
  check(
    label,
    probes > 0 && !at,
    at ? 'Skin exposed at ' + at + ', depth ' + worst.toFixed(5) : probes + ' samples',
  )
}

function mandarin(parts, fruit) {
  const [stem, leaf, vein] = ['77421b', '437932', 'b2cb5b'].map((rgb) =>
    parts.find((p) => p.rgb === rgb && p.box.distanceToPoint(new V(0.04, -0.65, 1.16)) < 0.1),
  )
  if (!fruit || !stem || !leaf || !vein)
    return check('Mandarin', false, 'Missing fruit, stem, leaf or vein')
  const size = leaf.box.getSize(new V())
  // Cut across the rolled blade at its widest point.
  const normal = new V(0, 0.8, -0.6)
  const start = new V(0.1065, -0.6655, 1.1825).addScaledVector(normal, -0.15)
  const { near, far } = section(leaf, start, normal)
  const thickness = far - near
  check(
    'Mandarin leaf',
    size.x > 0.16 && size.y < 0.08 && size.z < 0.105 && thickness > 0.006 && thickness < 0.024,
    `size ${fmt(size)}, thickness ${thickness.toFixed(4)}`,
  )
  const contacts = {
    fruit: joined(stem, fruit),
    leaf: joined(stem, leaf),
    leafInFruit: joined(leaf, fruit),
  }
  const rib = { leaf: joined(vein, leaf), fruit: joined(vein, fruit), stem: joined(vein, stem) }
  check('Mandarin stem', contacts.fruit && contacts.leaf && !contacts.leafInFruit, contacts)
  check('Mandarin vein', rib.leaf && !rib.fruit && !rib.stem, rib)
}

function embroidery(parts) {
  const stitches = parts.filter(
    (p) => p.rgb === 'fff5e3' && Math.abs(p.center.x) > 0.27 && p.center.z > 1 && p.center.z < 1.13,
  )
  const front = new V(0, 1, 0)
  let peak = 0
  for (const stitch of stitches) {
    const sleeve = parts.find(
      (p) =>
        p.rgb === sleeves.tabula &&
        p.center.x * stitch.center.x > 0 &&
        p.box.containsPoint(stitch.center),
    )
    if (!sleeve || !joined(stitch, sleeve))
      return check('Tabula stitching', false, 'Detached embroidery')
    for (const v of new Set(stitch.faces.flatMap((f) => f.v))) {
      const { near } = section(sleeve, new V(v.x, -1, v.z), front)
      peak = Math.max(peak, Math.abs(near - 1 - v.y))
    }
  }
  check(
    'Tabula stitching',
    stitches.length === 4 && peak < 0.023,
    stitches.length + ' stitches, relief ' + peak.toFixed(4),
  )
}
function wand(parts, shaft) {
  embroidery(parts)
  const gold = parts.filter((p) => p.rgb === 'f6b534' && p.center.y < -0.4)
  const star = gold.find((p) => p.box.min.z > 1.15 && p.box.max.z > 1.5)
  const socket = gold.filter((p) => p.box.min.z > 1.05 && p.box.max.z < 1.3 && p.center.z > 1.14)
  if (!shaft || !star || socket.length !== 2)
    return check('Tabula wand', false, 'Missing shaft, star or socket')
  check(
    'Tabula socket',
    joined(shaft, star) && socket.every((p) => joined(p, shaft) && joined(p, star)),
    'shaft and star contact at both fittings',
  )
  // The socket narrows around the shaft, then flares to meet the lower ray.
  // A shaft that runs straight into the star is not by itself a sound joint.
  const tip = new V(0.33697, -0.53562, 1.372)
  const axis = tip
    .clone()
    .sub(new V(-0.057, -0.542, 0.54686))
    .normalize()
  const side = new V(axis.z, 0, -axis.x).normalize()
  for (const [offset, width] of [
    [0.231, 0.061],
    [0.2, 0.075],
    [0.16, 0.105],
  ]) {
    const start = tip.clone().addScaledVector(axis, -offset).addScaledVector(side, -0.2)
    const cuts = socket.map((p) => section(p, start, side))
    const left = Math.min(...cuts.map((c) => c.near)),
      right = Math.max(...cuts.map((c) => c.far))
    const rod = section(shaft, start, side)
    const diameter = right - left,
      shift = (right + left - rod.near - rod.far) / 2
    check(
      'Tabula socket -' + offset,
      Math.abs(diameter - width) < 0.009 && Math.abs(shift) < 0.012,
      `width ${diameter.toFixed(4)}, shift ${shift.toFixed(4)}`,
    )
  }
}

function lamb(doll) {
  if (!doll) return check('Lamb', false, 'Missing doll')
  const parts = shells(doll)
  closedSeams('Lamb', parts)
  const chains = parts.filter(
    (p) => p.rgb === 'f6b534' && p.box.min.x < -0.5 && p.box.max.x > 0.3 && p.center.y < -0.35,
  )
  const watch = new V(0.521, -0.55, 0.715)
  const [rim, dial] = ['f6b534', 'fff5e3'].map((rgb) =>
    parts.find(
      (p) => p.rgb === rgb && p.center.distanceTo(watch) < 0.04 && p.box.max.x - p.box.min.x > 0.31,
    ),
  )
  if (chains.length !== 2 || !rim || !dial) check('Lamb watch', false, 'Missing chain, rim or dial')
  else {
    const seated = chains.every((p) => joined(p, rim) && !joined(p, dial))
    check('Lamb watch', seated, seated ? 'both chains on rim' : 'Chain misses rim or crosses dial')
  }
  const shaft = parts.find((p) => p.rgb === '7e421f' && p.center.x < -0.5 && p.center.y < -0.3)
  const hoof = parts.find(
    (p) =>
      p.rgb === 'f6b534' &&
      p.center.x < -0.52 &&
      p.center.z > 1.12 &&
      p.center.z < 1.22 &&
      p.box.max.x - p.box.min.x > 0.17,
  )
  if (!shaft || !hoof) return check('Lamb', false, 'Missing shaft or hoof')
  // Sample both toes and the heel, between the bevels. A little interference
  // is intended: a single tangency can disappear after quantization.
  let worst = 0
  for (const z of [1.145, 1.175]) {
    const center = shaft.center.clone().setZ(z)
    for (const angle of [-35, 0, 45, 90, 135, 180, 215]) {
      const a = (angle * Math.PI) / 180
      const direction = new V(Math.cos(a), Math.sin(a), 0)
      const gap = section(hoof, center, direction).near - section(shaft, center, direction).near
      worst = Math.max(worst, Math.abs(gap))
    }
  }
  check(
    'Lamb grip',
    worst < contactTolerance && shaft.box.min.z < hoof.box.min.z && shaft.box.max.z > hoof.box.max.z,
    Number.isFinite(worst) ? 'max offset ' + worst.toFixed(5) : 'missing contact',
  )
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
  closedSeams(name, pieces)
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
  if (fruit) mandarin(pieces, prop)
  if (name === 'tabula') wand(pieces, prop)
  if (name === 'dmitry_bale') badge(pieces)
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
    fit(name, label, parts[0], pieces, arm)
    thumbReach(name, label, parts[0], i)
    if (fruit || name === 'tabula') grip(label, parts[0], prop, fruit)
  })
}
lamb(scene.getObjectByName('doll_lamb'))
