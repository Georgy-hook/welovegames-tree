import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { BufferGeometry, Group, Mesh, MeshBasicMaterial, Matrix4 } from 'three'
import { toppers } from '../src/toppers.js'
import { shapes } from '../shared/baubles.mjs'
import { createPrints } from '../src/tree/prints.js'
import {
  createPendantMotion,
  mounting,
  insertion,
  motif,
  seatY,
  topperHeight,
  detailLibrary,
  followMount,
} from '../src/tree/mounts.js'

async function glb(name, withBuffers = false) {
  const b = await readFile(new URL('../public/tree/' + name + '.glb', import.meta.url))
  assert.equal(b.toString('ascii', 0, 4), 'glTF')
  assert.equal(b.readUInt32LE(4), 2)
  assert.equal(b.readUInt32LE(8), b.length)
  const data = JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12)))
  if (withBuffers) {
    const start = 28 + b.readUInt32LE(12)
    for (const view of data.bufferViews) {
      const offset = start + (view.byteOffset || 0)
      view.bytes = b.subarray(offset, offset + view.byteLength)
    }
  }
  return data
}

// Blender renumbers all references for a single-object export. Resolve them
// before comparing the real vertex, index, image and material data.
function topperContents(data, root) {
  const bytes = ({ bufferView, ...props }) => ({ ...props, data: data.bufferViews[bufferView].bytes })
  const accessor = (i) => bytes(data.accessors[i])
  function resolve({ mesh, children, ...node }) {
    if (children) node.children = children.map((i) => resolve(data.nodes[i]))
    if (mesh !== undefined) {
      node.parts = data.meshes[mesh].primitives.map(({ indices, material, attributes }) => ({
        indices: accessor(indices),
        material: data.materials[material],
        attributes: Object.fromEntries(Object.entries(attributes).map(([k, i]) => [k, accessor(i)])),
      }))
    }
    return node
  }
  return resolve(data.nodes[root])
}

test('A single download preserves every facet, hinge, material and logo of the full library', async () => {
  const all = await glb('toppers', true)
  for (const root of all.scenes[0].nodes) {
    const key = all.nodes[root].name.slice(4)
    const single = await glb('top-' + key, true)
    const roots = single.scenes[0].nodes
    assert.equal(roots.length, 1)
    assert.deepEqual(topperContents(single, roots[0]), topperContents(all, root), key)
    if (key === 'community') {
      const logo = (d) => d.bufferViews[d.images[d.textures[0].source].bufferView].bytes
      assert.deepEqual(logo(single), logo(all))
    } else assert.equal(single.images, undefined)
  }
})

function bounds(data, name) {
  const root = data.nodes.find((n) => n.name === name)
  assert.ok(root, name)
  const positions = []
  function scan(node, origin = [0, 0, 0]) {
    for (const attr of ['matrix', 'scale', 'rotation']) assert.equal(node[attr], undefined, name)
    if (node.translation) {
      assert.equal(name, 'Top_moon')
      assert.equal(node.name, 'MoonPendant')
      assert.deepEqual(
        node.translation.map((v) => Math.round(v * 1000)),
        [163, 910, 0],
      )
      origin = node.translation
    }
    if (node.mesh != null) {
      for (const p of data.meshes[node.mesh].primitives) {
        const { min, max } = data.accessors[p.attributes.POSITION]
        const shift = (v, i) => v + origin[i]
        positions.push({ min: min.map(shift), max: max.map(shift) })
      }
    }
    node.children?.forEach((i) => scan(data.nodes[i], origin))
  }
  scan(root)
  const lo = [0, 1, 2].map((i) => Math.min(...positions.map((p) => p.min[i])))
  const hi = [0, 1, 2].map((i) => Math.max(...positions.map((p) => p.max[i])))
  return { lo, hi }
}

test('All three levels of detail use the same seven silhouettes and pivot at the wire', async () => {
  const full = await glb('baubles')
  const compact = await glb('baubles-small')
  const studio = await glb('baubles-detail')
  for (const shape of shapes) {
    const name = 'Orb_' + shape
    const a = bounds(full, name)
    const b = bounds(compact, name)
    const c = bounds(studio, name)
    assert.ok(Math.abs(c.hi[1]) < 0.004)
    assert.ok(Math.abs(c.lo[1] + 1) < 0.004)
    assert.ok(Math.abs(a.hi[1]) < 0.004)
    assert.ok(Math.abs(a.lo[1] + 1) < 0.004)
    for (const k of ['lo', 'hi'])
      for (const i of [0, 1, 2]) {
        assert.ok(Math.abs(a[k][i] - b[k][i]) < 0.045, name)
        assert.ok(Math.abs(a[k][i] - c[k][i]) < 0.02, name)
      }
  }
  const triangles = (data) =>
    data.meshes.reduce(
      (sum, m) => sum + m.primitives.reduce((n, p) => n + data.accessors[p.indices].count / 3, 0),
      0,
    )
  assert.ok(triangles(compact) < triangles(full) * 0.35)
  assert.ok(triangles(studio) > triangles(full) * 2)
})

test('All seven sockets fit above the leader and settle below the snowy tips without crossing the frame', async () => {
  const data = await glb('toppers')
  for (const name of [...toppers.map((t) => t.key), 'community']) {
    const { lo, hi } = bounds(data, 'Top_' + name)
    assert.ok(Math.abs(lo[1]) < 0.002)
    assert.ok(Math.abs(1 - hi[1]) < 0.002)
    let last = Infinity
    for (let ms = 0; ms <= 700; ms += 10) {
      const pose = insertion(ms, name)
      assert.ok(pose.y <= last && pose.y >= seatY)
      assert.ok(pose.y + pose.height * hi[1] < 100)
      last = pose.y
    }
    const final = insertion(Infinity, name)
    assert.equal(final.height, topperHeight(name))
    assert.equal(final.y, seatY)
    assert.ok(!final.moving && !final.lean && !final.twist)
  }
  const i = data.images[0]
  const source = await readFile(new URL('../public/welovegames.png', import.meta.url))
  const view = data.bufferViews[i.bufferView]
  assert.equal(view.byteLength, source.length)
  const file = await readFile(new URL('../public/tree/toppers.glb', import.meta.url))
  const at = file.readUInt32LE(12) + 28 + (view.byteOffset || 0)
  assert.deepEqual(file.subarray(at, at + view.byteLength), source)
})

test('The star on the crescent clears the rim and settles at every frame rate', () => {
  const firstPeak = []
  for (const fps of [15, 24, 30, 60, 120]) {
    const swing = createPendantMotion()
    swing.start()
    let min = 0,
      max = 0
    for (let frame = 0; frame <= fps * 2; frame++) {
      const angle = swing.step((frame * 1000) / fps, 0)
      min = Math.min(min, angle)
      max = Math.max(max, angle)
    }
    firstPeak.push(max)
    assert.ok(max > 0.14 && min < -0.04)
    assert.equal(swing.moving, false)
    for (let frame = 0; frame < fps; frame++) {
      const angle = swing.step(2000 + (frame * 1000) / fps, frame % 2 ? 0.9 : -0.9)
      assert.ok(Math.abs(angle) <= 0.31)
    }
    assert.equal(swing.step(12000, 0), 0)
    assert.equal(swing.moving, false)
    swing.start()
    swing.reset()
    assert.equal(swing.step(13000, 0), 0)
    assert.equal(swing.moving, false)
  }
  assert.ok(Math.max(...firstPeak) - Math.min(...firstPeak) < 0.02)
})

test('The wire reaches the supporting needle and the belly clears dense foreground foliage', () => {
  const pixels = new Uint8Array(4 * 400 * 500)
  const map = { width: 400, height: 500, pixels }
  const point = { x: 0.5, y: 0.5 }
  const m = mounting(map, point, 10)
  assert.deepEqual([m.x, m.y, m.size], [0, 54, 8])
  assert.ok(Number.isFinite(m.z))
  const put = (x, y, n) => (pixels[4 * (y * 400 + x) + 3] = n)
  put(200, 230, 132)
  for (let y = 233; y < 280; y++) for (let x = 165; x < 235; x++) put(x, y, 176)
  put(200, 252, 252)
  const front = mounting(map, point, 10)
  assert.ok(front.pin > 1 && front.pin < 2)
  assert.ok(front.z > 15 && front.z < 17)
  const toy = { from: m, mount: front, start: 100 }
  assert.equal(followMount(toy, 100).z, m.z)
  const half = followMount(toy, 340)
  assert.ok(half.z > m.z && half.z < front.z)
  assert.equal(followMount(toy, 580), front)
  assert.equal(toy.from, null)
})

test('Size and zoom choose mesh detail with a stable boundary, keeping the main emote art intact', () => {
  assert.equal(detailLibrary({ items: [] }, 600), null)
  const config = { diameter: 2.5, items: Array(150) }
  assert.equal(detailLibrary(config, 600), 'baubles-small')
  assert.equal(detailLibrary(config, 960, 'baubles-small'), 'baubles-small')
  assert.equal(detailLibrary(config, 960, 'baubles'), 'baubles')
  assert.equal(detailLibrary(config, 1200, 'baubles-small'), 'baubles')
  assert.equal(motif({ key: 'toy1' }), '/art/snow.webp')
  assert.equal(motif({ key: 'toy2' }), '/tree/star.webp')
  assert.equal(motif({ key: 'twitch_x', image: 'emote' }), 'emote')
})

test('One print draw per material and shape, released on removal without disposing shared geometry', () => {
  const root = new Group()
  const prints = createPrints(root)
  const geometry = new BufferGeometry()
  const color = new MeshBasicMaterial()
  let released = 0
  geometry.addEventListener('dispose', () => released++)
  const toy = (i) => {
    const object = new Group()
    object.add(new Mesh(geometry, color))
    object.position.x = i
    object.updateMatrix()
    return { decal: { object }, node: { toggleAttribute() {} } }
  }
  const items = Array.from({ length: 150 }, (_, i) => toy(i))
  prints.bind(items)
  prints.commit()
  assert.equal(root.children.length, 1)
  const [mesh] = root.children
  assert.equal(mesh.count, 150)
  const end = new Matrix4()
  mesh.getMatrixAt(149, end)
  assert.equal(end.elements[12], 149)
  items[2].decal.object.visible = false
  prints.bind(items.slice(0, 4))
  prints.commit()
  assert.equal(mesh.count, 3)
  prints.bind([])
  assert.equal(root.children.length, 0)
  prints.dispose()
  assert.equal(released, 0)
})
