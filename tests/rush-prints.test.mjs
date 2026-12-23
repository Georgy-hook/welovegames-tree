import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { setImmediate } from 'node:timers/promises'
import { BufferGeometry, Group, Mesh, MeshBasicMaterial, Scene, Vector4 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { shapes } from '../shared/baubles.mjs'
import { createFittings } from '../src/tree/fittings.js'
import { createPrints } from '../src/tree/prints.js'

test('World growth keeps one matrix buffer per shape and replaces both parts together on overflow', async (t) => {
  const file = await readFile(new URL('../public/tree/baubles-small.glb', import.meta.url))
  const library = await new GLTFLoader().parseAsync(new Uint8Array(file).buffer, '')
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async () => library)
  const items = Array.from({ length: 150 }, (_, id) => ({
    id,
    shape: shapes[id % shapes.length],
    point: { x: 0.2 + (id % 15) * 0.04, y: 0.3 + Math.floor(id / 15) * 0.05 },
  }))
  const nodes = items.map(({ id }) => ({
    dataset: { ornament: String(id) },
    style: { setProperty() {}, removeProperty() {} },
    removeAttribute() {},
    toggleAttribute() {},
  }))
  const root = Object.assign(new EventTarget(), {
    clientHeight: 600,
    querySelector: () => null,
    querySelectorAll: (selector) => (selector === '[data-ornament]' ? nodes : []),
  })
  const fir = { leavesMesh: { material: {} } }
  const renderer = { compile() {}, getRenderTarget() {}, setRenderTarget() {} }
  const view = createFittings(renderer, new Scene(), fir, root, () => {})
  t.after(view.dispose)
  const surface = { width: 400, height: 500, pixels: new Uint8Array(4 * 400 * 500).fill(160) }
  async function draw(items) {
    view.decorate({ treeKey: 'world', items, surface, diameter: 2.4 })
    await setImmediate()
    view.update(0, { wave: {}, touchPoint: {}, socket: { value: new Vector4() } }, true)
    return view.group.children[0].children.filter((mesh) => mesh.visible)
  }
  const start = await draw(items.slice(0, 60))
  const full = await draw(items)
  assert.equal(full.length, shapes.length * 2)
  assert.ok(full.every((mesh) => start.includes(mesh)))
  assert.equal(new Set(full.map((mesh) => mesh.instanceMatrix)).size, shapes.length)
  for (const mesh of full.filter((mesh) => mesh.geometry.attributes.wireDepth)) {
    const glass = full.find((part) => part !== mesh && part.instanceMatrix === mesh.instanceMatrix)
    assert.equal(glass.count, mesh.count)
    assert.equal(glass.geometry.attributes.wireDepth, undefined)
  }
  const crowded = await draw(items.map((item) => ({ ...item, shape: 'classic' })))
  assert.equal(crowded.length, 2)
  assert.equal(crowded[0].instanceMatrix, crowded[1].instanceMatrix)
  assert.ok(crowded.every((mesh) => mesh.count === 150 && !start.includes(mesh)))
  for (const [i, { point }] of items.entries())
    assert.equal(crowded[0].instanceMatrix.array[16 * i + 12], Math.fround((point.x - 0.5) * 80))
})

test('Print uploads keep a stable prefix and refill every slot when the backing mesh grows', () => {
  const group = new Group()
  const prints = createPrints(group)
  const geometry = new BufferGeometry()
  const material = new MeshBasicMaterial()
  const toys = Array.from({ length: 5 }, (_, i) => {
    const object = new Group().add(new Mesh(geometry, material))
    object.position.x = i + 1
    object.updateMatrix()
    return { decal: { object }, node: { toggleAttribute() {} } }
  })
  function draw(order, moved = new Set()) {
    prints.bind(order.map((i) => toys[i]))
    prints.commit(moved)
    const { instanceMatrix, count } = group.children[0]
    assert.equal(count, order.length)
    for (const [slot, i] of order.entries())
      assert.equal(instanceMatrix.array[slot * 16 + 12], toys[i].decal.object.position.x)
    return instanceMatrix.updateRanges
  }
  draw([0, 1, 3])
  assert.deepEqual(draw([0, 1, 3, 4]), [{ start: 48, count: 16 }])
  draw([0, 1, 3])
  assert.deepEqual(draw([0, 1, 2, 3]), [{ start: 32, count: 32 }])
  const pose = toys[1].decal.object
  pose.position.x = 9
  pose.updateMatrix()
  assert.deepEqual(draw([0, 1, 3, 2], new Set([pose])), [{ start: 16, count: 48 }])
  assert.deepEqual(draw([0, 1, 3, 2, 4]), [{ start: 0, count: 80 }])
  prints.dispose()
  geometry.dispose()
  material.dispose()
})
