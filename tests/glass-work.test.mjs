import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  Scene,
  Vector2,
  Vector4,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createDecals } from '../src/tree/decal.js'
import { createFittings } from '../src/tree/fittings.js'
import { coverLights, recordGlass } from '../src/tree/glassLayer.js'
import { motif, seatY } from '../src/tree/mounts.js'

// Count bindings and visits, not elapsed time. The mock renderer records the
// actual contact passes and Three still writes the instanced matrix buffers.
function fixture(t) {
  const requests = []
  const saved = globalThis.Image
  globalThis.Image = class {
    naturalWidth = 128
    naturalHeight = 128
    set src(url) {
      this.url = url
      requests.push(this)
    }
    removeAttribute() {}
  }
  const shape = new Mesh(
    new BoxGeometry(0.8, 0.8, 0.4).translate(0, -0.59, 0),
    new MeshBasicMaterial({ name: 'Glass' }),
  )
  shape.name = 'Orb_round'
  t.after(() => {
    if (saved) globalThis.Image = saved
    else delete globalThis.Image
    shape.geometry.dispose()
    shape.material.dispose()
  })
  return { requests, shape }
}

test('a live tree reuses unchanged artwork and follows one moving hook out of 150', async (t) => {
  const { requests, shape } = fixture(t)
  shape.name = 'Orb_classic'
  const gold = new MeshBasicMaterial({ name: 'Gold' })
  t.after(() => gold.dispose())
  shape.add(new Mesh(shape.geometry, gold))
  const library = new Group().add(shape)
  const lookup = t.mock.method(library, 'getObjectByName')
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async () => ({ scene: library }))
  const renderer = {
    compile() {},
    getRenderTarget() {},
    setRenderTarget() {},
    render() {
      passes++
    },
    autoClear: true,
    autoClearDepth: true,
  }
  const uniforms = {
    socket: { value: new Vector4() },
    wave: { value: new Vector4() },
    touchPoint: { value: new Vector2() },
  }
  const fir = { leavesMesh: { material: { uniforms, defines: {} } } }
  const layer = recordGlass(
    () => {},
    () => 600,
  )
  const positions = t.mock.method(layer, 'position')
  const projects = t.mock.method(layer, 'project')
  const host = { glass: layer, animate: () => true, loaded() {}, height: 600 }
  let passes = 0,
    schedules = 0
  const view = createFittings(
    renderer,
    new Scene(),
    fir,
    null,
    () => schedules++,
    new OrthographicCamera(),
    true,
    host,
  )
  t.after(view.dispose)
  const draw = (time) => view.update(time, uniforms, false)
  const items = Array.from({ length: 150 }, (_, id) => ({
    id,
    shape: 'classic',
    entry: { key: 'toy1' },
    point: { x: 0.18 + (id % 15) * 0.04, y: 0.3 + Math.floor(id / 15) * 0.05 },
  }))
  const surface = { width: 80, height: 100, pixels: new Uint8Array(80 * 100 * 4).fill(168) }
  const shared = { treeKey: 'world', items, surface, diameter: 2.4 }
  view.decorate(shared)
  view.turn([[19, 30]])
  await setImmediate()
  draw(0)
  const [glass, wire] = view.group.children[0].children
  const depths = wire.geometry.attributes.wireDepth
  assert.equal(glass.count, 150)
  assert.equal(requests.length, 1)
  assert.notEqual(glass.instanceMatrix.array[19 * 16], glass.instanceMatrix.array[0])
  schedules = 0
  requests[0].onload()
  draw(5)
  const print = view.group.children.find((mesh) => mesh.isInstancedMesh)
  assert.equal(print.count, 150)
  const stationary = positions.mock.calls[0].arguments[0]
  const anchor = stationary.mount
  let visits = 0
  Object.defineProperty(stationary, 'mount', {
    get() {
      visits++
      return anchor
    },
    configurable: true,
  })
  positions.mock.resetCalls()
  projects.mock.resetCalls()
  const loads = schedules
  view.decorate({ ...shared, items: structuredClone(items) })
  assert.equal(view.turn([[19, 90]]), true, 'a visible turn can draw on the next display frame')
  assert.ok(!view.turn([[19, 90]]), 'a duplicate angle should not ask for an extra frame')
  draw(10)
  const repeated = {
    lookups: lookup.mock.callCount(),
    schedules: loads,
    projects: projects.mock.callCount(),
    positions: positions.mock.callCount(),
    shadows: passes,
  }
  assert.deepEqual(glass.instanceMatrix.updateRanges, [{ start: 19 * 16, count: 16 }])
  assert.deepEqual(print.instanceMatrix.array, glass.instanceMatrix.array)
  const next = structuredClone(items)
  next[19].point.x += 0.02
  next[19].point.scale = 1.1
  view.decorate({ ...shared, items: next })
  assert.equal(draw(20), true)
  visits = 0
  positions.mock.resetCalls()
  for (let i = 1; i <= 12; i++) {
    view.turn([[19, 90 + i]])
    assert.equal(draw(20 + i * 40), i < 12)
    assert.deepEqual(print.instanceMatrix.array, glass.instanceMatrix.array)
    assert.deepEqual(depths.updateRanges, [{ start: 19, count: 1 }])
  }
  assert.deepEqual(
    { ...repeated, visits, moving: positions.mock.callCount() },
    { lookups: 1, schedules: 1, projects: 0, positions: 0, shadows: 1, visits: 0, moving: 12 },
  )
  assert.equal(passes, 2)
  Object.defineProperty(stationary, 'mount', { value: anchor, writable: true })
  const tinted = structuredClone(next)
  tinted[111].entry = { image: motif(tinted[111].entry) }
  const version = glass.instanceMatrix.version
  view.decorate({ ...shared, items: tinted })
  draw(520)
  assert.deepEqual(glass.instanceColor.updateRanges, [{ start: 111 * 3, count: 3 }])
  assert.equal(glass.instanceColor.getY(111), 1)
  assert.notEqual(glass.instanceColor.getY(112), 1)
  assert.equal(glass.instanceMatrix.version, version)
  assert.equal(passes, 2)
  view.decorate({ ...shared, treeKey: 'guest' })
  assert.equal(draw(600), false)
  assert.equal(glass.instanceMatrix.array[19 * 16], glass.instanceMatrix.array[0])
  assert.deepEqual(print.instanceMatrix.array, glass.instanceMatrix.array)
  view.decorate({ ...shared, items: [] })
  draw(650)
  assert.equal(glass.count, 0)
  assert.equal(print.parent, null)

  // Remote art can wait during a show, but a local image should still
  // bring the whole batch forward in the next frame.
  host.parade = true
  const crowd = structuredClone(items.slice(0, 60))
  crowd[0].entry = { image: 'https://example.invalid/art.webp' }
  view.decorate({ ...shared, items: crowd })
  draw(700)
  schedules = 0
  assert.equal(requests[1].url, crowd[0].entry.image)
  requests[1].onload()
  assert.equal(schedules, 0)
  requests[2].onload()
  assert.equal(schedules, 1)
  draw(710)
  assert.equal(glass.count, 60)
})

test('dragging a decoded painting avoids a blank frame and a new projection', async (t) => {
  const { requests, shape } = fixture(t)
  const decals = createDecals(() => {})
  t.after(decals.dispose)
  const url = '/api/paint/12345678-0000-0000-0000-000000000001.webp'
  const mount = () => decals.create(shape, 'round', url)
  const toy = mount()
  assert.equal(toy.object.visible, false)
  requests[0].onload()
  const { geometry, material } = toy.object.children[0]
  let disposed = 0
  geometry.addEventListener('dispose', () => disposed++)
  const preview = mount()
  toy.dispose()
  const immediate = preview.object.visible
  await setImmediate()
  assert.deepEqual(
    { immediate, disposed, requests: requests.length },
    { immediate: true, disposed: 0, requests: 1 },
  )
  assert.equal(preview.object.children[0].geometry, geometry)
  assert.equal(preview.object.children[0].material, material)
  preview.dispose()
  assert.equal(disposed, 1)
})

test('crowded light coverage reads each mount once and keeps the original strict boundary', () => {
  let reads = 0
  const mounts = Array.from({ length: 150 }, (_, i) => ({
    x: (i % 15) * 5 - 35,
    y: Math.floor(i / 15) * 10 + 3,
    size: 2 + (i % 7),
  }))
  const toys = mounts.map((m) => ({
    get mount() {
      reads++
      return m
    },
  }))
  const layer = {
    cover(test) {
      for (let v = 0; v <= 100; v += 5) {
        for (let u = 0; u <= 100; u += 5) {
          const x = u * 0.8 - 40
          const y = 100 - v
          const expected = mounts.some(
            (m) => (m.x - x) ** 2 + (m.y - 0.58 * m.size - y) ** 2 < (0.47 * m.size) ** 2,
          )
          assert.equal(test(u, v), expected || (y > seatY - 1 && Math.abs(x) < 2))
        }
      }
    },
  }
  coverLights(layer, toys, true)
  assert.equal(reads, 150)
  coverLights(
    {
      cover(test) {
        assert.equal(test(50, 80), false)
        assert.equal(test(50.01, 80), true)
      },
    },
    [{ mount: { x: 0.47, y: 20.58, size: 1 } }],
    false,
  )
})
