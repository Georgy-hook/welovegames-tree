import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { setImmediate } from 'node:timers/promises'
import { OrthographicCamera, Scene, Vector2, Vector4 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createFittings } from '../src/tree/fittings.js'

const bytes = await readFile(new URL('../public/tree/baubles-small.glb', import.meta.url))
const library = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
const items = Array.from({ length: 150 }, (_, id) => ({
  id,
  shape: 'classic',
  entry: { key: 'toy1' },
  point: { x: 0.18 + (id % 15) * 0.04, y: 0.3 + Math.floor(id / 15) * 0.05 },
}))
const surface = { width: 400, height: 500, pixels: new Uint8Array(4 * 400 * 500).fill(168) }
const shared = { treeKey: 'world', items, surface, diameter: 2.4 }

async function fixture(t) {
  const requests = []
  const image = class {
    naturalWidth = 112
    naturalHeight = 112
    set src(url) {
      requests.push(this)
    }
  }
  for (const [key, value] of Object.entries({
    Image: image,
    document: { hidden: false, documentElement: { dataset: {} } },
    window: { matchMedia: () => ({ matches: false }) },
  })) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => (saved ? Object.defineProperty(globalThis, key, saved) : delete globalThis[key]))
  }
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async (file) => {
    assert.equal(file, '/tree/baubles-small.glb?v=round1')
    return library
  })
  const nodes = items.map(({ id }) => ({
    dataset: { ornament: String(id) },
    style: { setProperty() {}, removeProperty() {} },
    removeAttribute(key) {
      delete this.dataset[key.slice(5)]
    },
    toggleAttribute(key, value) {
      this.dataset[key.slice(5)] = value
    },
  }))
  const root = Object.assign(new EventTarget(), {
    clientHeight: 600,
    querySelector: () => null,
    querySelectorAll: (selector) => (selector === '[data-ornament]' ? nodes : []),
  })
  const uniforms = {
    socket: { value: new Vector4() },
    wave: { value: new Vector4() },
    touchPoint: { value: new Vector2() },
  }
  const fir = { leavesMesh: { material: { uniforms, defines: {} } } }
  const shadows = []
  const renderer = {
    autoClear: true,
    autoClearDepth: true,
    compile() {},
    getRenderTarget() {
      return this.target
    },
    setRenderTarget(target) {
      this.target = target
    },
    render(scene) {
      const casters = []
      scene.traverseVisible((part) => {
        if (part.isInstancedMesh) casters.push(part.count)
      })
      shadows.push(casters)
    },
  }
  const scene = new Scene()
  const view = createFittings(renderer, scene, fir, root, () => {}, new OrthographicCamera())
  t.after(view.dispose)
  const draw = (time = 0) => view.update(time, uniforms, false)
  view.decorate(shared)
  await setImmediate()
  draw()
  const solids = view.group.children[0].children
  const glass = solids.find((mesh) => mesh.instanceColor)
  const wire = solids.find((mesh) => mesh.geometry.attributes.wireDepth)
  assert.equal(requests.length, 1)
  assert.equal(glass.count, 150)
  assert.equal(wire.count, 150)
  assert.equal(shadows.length, 1)
  assert.deepEqual(shadows[0], [150, 150])
  assert.equal(uniforms.contactRange.value, 200)
  requests[0].onload()
  await setImmediate()
  draw()
  const print = view.group.children.find((part) => part.isInstancedMesh)
  assert.equal(print.count, 150)
  assert.equal(nodes.filter((n) => n.dataset.projected).length, 150)
  const matrices = [glass, wire, print].map((mesh) => mesh.instanceMatrix)
  const swing = (id) => {
    const motion = {
      playState: 'running',
      currentTime: 32,
      cancel() {
        this.playState = 'idle'
      },
    }
    root.dispatchEvent(
      new CustomEvent('fir-swing', { detail: { id, motion, angles: [0, 0.12, -0.1, 0] } }),
    )
    return motion
  }
  return { view, draw, matrices, swing, nodes, glass, wire, print, shadows, uniforms, requests }
}

test('150 ornaments share one pose update per moving glass, wire and print, including the settling frame', async (t) => {
  const { draw, matrices, swing, glass, wire, shadows, uniforms } = await fixture(t)
  const colors = glass.instanceColor
  const depths = wire.geometry.attributes.wireDepth
  const versions = [colors.version, depths.version]
  const before = matrices.map((a) => a.version)
  const resting = matrices[0].array.slice()
  draw(50)
  assert.deepEqual(
    matrices.map((a) => a.version),
    before,
  )
  const id = 113
  const motion = swing(id)
  assert.equal(draw(100), true)
  for (const a of matrices) {
    assert.deepEqual(a.updateRanges, [{ start: id * 16, count: 16 }])
    const offset = id * 16
    assert.deepEqual(a.array.slice(0, offset), resting.slice(0, offset))
    assert.notDeepEqual(a.array.slice(offset, offset + 16), resting.slice(offset, offset + 16))
    assert.deepEqual(a.array.slice(offset + 16), resting.slice(offset + 16))
    assert.deepEqual(a.array, matrices[0].array)
  }
  motion.playState = 'finished'
  assert.equal(draw(150), false)
  for (const a of matrices) assert.deepEqual(a.array, resting)
  uniforms.touchPoint.value.set(-4, 50)
  uniforms.wave.value.set(5, 1, 0.15, 2)
  draw(210)
  assert.notDeepEqual(matrices[0].array, resting)
  uniforms.wave.value.setScalar(0)
  draw(240)
  for (const a of matrices) assert.deepEqual(a.array, resting)
  assert.deepEqual([colors.version, depths.version], versions)
  assert.equal(shadows.length, 1)
})

test('Growth settles the contact shadow once. Reused ids switch owners without carrying old poses', async (t) => {
  const { view, draw, matrices, swing, shadows, uniforms, nodes, print } = await fixture(t)
  const resting = matrices[0].array.slice()
  const shifted = items.map((item) => ({ ...item, point: { ...item.point, x: item.point.x + 0.03 } }))
  view.decorate({ ...shared, items: shifted })
  assert.equal(draw(50), true)
  assert.equal(draw(300), true)
  // The first eased pose is still the resting pose, so reuse its depth.
  assert.equal(shadows.length, 1)
  assert.equal(draw(550), false)
  assert.equal(shadows.length, 2)
  const ended = matrices[0].array.slice()
  assert.notDeepEqual(ended, resting)
  const motion = swing(149)
  draw(600)
  for (const [treeKey, poses, target] of [
    ['friend', items, resting],
    ['mine', shifted, ended],
    ['world', items, resting],
  ]) {
    view.decorate({ ...shared, treeKey, items: poses })
    assert.equal(draw(610), false)
    for (const a of matrices) assert.deepEqual(a.array, target)
    assert.equal(uniforms.contactRange.value, 200)
  }
  assert.equal(motion.playState, 'idle')
  assert.equal(shadows.length, 5)
  view.decorate({ ...shared, treeKey: 'empty', items: [] })
  draw(640)
  assert.equal(print.parent, null)
  assert.equal(
    nodes.some((n) => n.dataset.projected || n.dataset.solid),
    false,
  )
  assert.equal(uniforms.contactRange.value, 0)
})

test('Fresh snapshots reuse unchanged positions, rebind reordered slots and remove the last caster', async (t) => {
  const { view, draw, matrices, glass, wire, print, shadows } = await fixture(t)
  const versions = () => matrices.map((a) => a.version)
  const before = versions()
  const last = matrices[0].array.slice(149 * 16, 150 * 16)
  view.decorate({ ...shared, items: structuredClone(items) })
  draw()
  assert.deepEqual(versions(), before)
  assert.equal(shadows.length, 1)
  const reversed = items.toReversed()
  view.decorate({ ...shared, items: reversed })
  draw()
  for (const a of matrices) assert.deepEqual(a.array.slice(0, 16), last)
  view.decorate({ ...shared, items: reversed.slice(0, -1) })
  draw()
  for (const mesh of [glass, wire, print]) assert.equal(mesh.count, 149)
  assert.deepEqual(shadows.at(-1), [149, 149])
})

test('An image arriving over a slow connection can join a perfectly still tree', async (t) => {
  const { view, draw, matrices, nodes, print, requests, shadows } = await fixture(t)
  const next = items.slice()
  next[19] = { ...items[19], entry: { key: 'toy2' } }
  view.decorate({ ...shared, items: next })
  draw()
  assert.equal(print.count, 149)
  assert.equal(nodes[19].dataset.projected, false)
  const versions = matrices.map((a) => a.version)
  const passes = shadows.length
  requests[1].onload()
  await setImmediate()
  draw()
  const added = view.group.children.find((part) => part.isInstancedMesh && part !== print)
  assert.equal(added.count, 1)
  assert.deepEqual(added.instanceMatrix.array, matrices[0].array.slice(19 * 16, 20 * 16))
  assert.ok(nodes.every((node) => node.dataset.projected))
  assert.deepEqual(
    matrices.map((a) => a.version),
    versions,
  )
  assert.equal(shadows.length, passes)
})

test('A multiplayer change during a swing cannot leave the shadow stuck at the moving angle', async (t) => {
  const { view, draw, matrices, swing, shadows } = await fixture(t)
  const resting = matrices[0].array.slice(0, 149 * 16)
  const motion = swing(19)
  view.decorate({ ...shared, items: items.slice(0, -1) })
  draw(50)
  assert.notDeepEqual(matrices[0].array.slice(0, resting.length), resting)
  assert.deepEqual(shadows.at(-1), [149, 149])
  motion.currentTime = 66
  draw(84)
  assert.equal(shadows.length, 2)
  motion.playState = 'finished'
  draw(118)
  assert.deepEqual(matrices[0].array.slice(0, resting.length), resting)
  draw(152)
  assert.equal(shadows.length, 3)
})

test('Simultaneous swings arriving in reverse order include both endpoints in the upload', async (t) => {
  const { draw, swing, matrices } = await fixture(t)
  const before = matrices[0].array.slice()
  const high = swing(139)
  const low = swing(9)
  draw(50)
  for (const a of matrices) {
    assert.deepEqual(a.updateRanges, [{ start: 9 * 16, count: 131 * 16 }])
    for (const i of [9, 139])
      assert.notDeepEqual(a.array.slice(i * 16, i * 16 + 16), before.slice(i * 16, i * 16 + 16))
    assert.deepEqual(a.array.slice(10 * 16, 139 * 16), before.slice(10 * 16, 139 * 16))
  }
  high.playState = 'finished'
  low.playState = 'idle'
  draw(84)
  for (const a of matrices) assert.deepEqual(a.array, before)
})

test('Turning one of 150 ornaments changes only its three matrices without reloading art', async (t) => {
  const { view, draw, matrices, requests, shadows } = await fixture(t)
  const id = 113
  const resting = matrices[0].array.slice()
  view.turn([[String(id), 90]])
  draw(50)
  for (const a of matrices) {
    assert.deepEqual(a.updateRanges, [{ start: id * 16, count: 16 }])
    const offset = id * 16
    assert.deepEqual(a.array.slice(0, offset), resting.slice(0, offset))
    assert.notDeepEqual(a.array.slice(offset, offset + 16), resting.slice(offset, offset + 16))
    assert.deepEqual(a.array.slice(offset + 16), resting.slice(offset + 16))
    assert.deepEqual(a.array, matrices[0].array)
  }
  view.turn([[String(id), 0]])
  draw(76)
  for (const a of matrices) assert.deepEqual(a.array, resting)
  assert.equal(requests.length, 1)
  assert.equal(shadows.length, 1)
})
