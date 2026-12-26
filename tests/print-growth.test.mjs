import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import {
  BoxGeometry,
  Euler,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  Quaternion,
  Scene,
  Vector2,
  Vector3,
  Vector4,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createFittings } from '../src/tree/fittings.js'
import { recordGlass } from '../src/tree/glassLayer.js'

test('successive growth keeps 130 + 20 prints aligned without resetting rotations', async (t) => {
  const saved = globalThis.Image
  const requests = []
  globalThis.Image = class {
    naturalWidth = 128
    naturalHeight = 128
    set src(url) {
      requests.push(url)
      queueMicrotask(() => this.onload?.())
    }
    removeAttribute() {}
  }
  const shape = new Mesh(
    new BoxGeometry(0.8, 0.8, 0.4).translate(0, -0.59, 0),
    new MeshBasicMaterial({ name: 'Glass' }),
  )
  shape.name = 'Orb_round'
  const library = new Group().add(shape)
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async () => ({ scene: library }))
  t.after(() => {
    if (saved) globalThis.Image = saved
    else delete globalThis.Image
    shape.geometry.dispose()
    shape.material.dispose()
  })
  const renderer = {
    compile() {},
    getRenderTarget() {},
    setRenderTarget() {},
    render() {},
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
  const current = new Map()
  const rotations = new WeakSet()
  let resets = 0
  const position = layer.position
  layer.position = (toy, mount) => {
    position(toy, mount)
    current.set(toy.slot, mount)
    const { rotation } = toy.decal.object
    if (rotations.has(rotation)) return
    rotations.add(rotation)
    const set = rotation.set
    rotation.set = function (...args) {
      resets++
      return set.apply(this, args)
    }
  }
  const project = t.mock.method(layer, 'project')
  const view = createFittings(
    renderer,
    new Scene(),
    fir,
    null,
    () => {},
    new OrthographicCamera(),
    true,
    { glass: layer, animate: () => true, loaded() {}, height: 600 },
  )
  t.after(view.dispose)
  const surface = { width: 80, height: 100, pixels: new Uint8Array(80 * 100 * 4).fill(168) }
  const snapshot = (step, replace = false, single = false) => {
    const items = Array.from({ length: Math.min(150, 130 + step * 4) }, (_, id) => ({
      id,
      shape: 'round',
      entry: { image: '/art/test-' + (single || (replace && id === 10) ? 0 : id % 8) + '.webp' },
      point: { x: 0.18 + (id % 15) * 0.04, y: 0.3 + Math.floor(id / 15) * 0.05 - step * 0.004 },
    }))
    view.decorate({ treeKey: 'world', items, surface, diameter: 2.4 - step * 0.01 })
  }
  const draw = (time) => view.update(time, uniforms, false)
  const prints = () => view.group.children.filter((mesh) => mesh.isInstancedMesh)
  snapshot(0)
  await setImmediate()
  draw(0)
  await setImmediate()
  draw(5)
  const glass = view.group.children[0].children[0]
  assert.equal(prints().length, 1)
  const matrix = new Matrix4()
  const expected = new Float32Array(16)
  const q = new Quaternion()
  const p = new Vector3()
  const scale = new Vector3()
  function verify(yaw) {
    assert.equal(glass.count, current.size)
    for (const [id, m] of current) {
      q.setFromEuler(new Euler(-0.115, id === 3 ? yaw * (Math.PI / 180) : 0, -0, 'ZXY'))
      p.set(m.x, m.y + m.size * 0.012, m.z)
      matrix.compose(p, q, scale.setScalar(m.size)).toArray(expected)
      assert.deepEqual(glass.instanceMatrix.array.subarray(id * 16, id * 16 + 16), expected)
    }
    const read = ({ count, instanceMatrix }) =>
      Array.from({ length: count }, (_, i) => instanceMatrix.array.slice(i * 16, i * 16 + 16))
    const order = (a, b) => a[12] - b[12] || a[13] - b[13]
    assert.deepEqual(prints().flatMap(read).sort(order), read(glass).sort(order))
  }
  verify(0)
  for (let step = 1; step <= 10; step++) {
    if (step === 6) project.mock.resetCalls()
    snapshot(step)
    view.turn([[3, step * 11]])
    assert.equal(draw(50 * step), true)
    assert.equal(draw(50 * step + 25), true)
    assert.equal(prints().length, 8)
    verify(step * 11)
  }
  const growth = { rotations: resets, projects: project.mock.callCount() }
  project.mock.resetCalls()
  snapshot(11, true)
  draw(550)
  assert.equal(project.mock.callCount(), 150)
  verify(110)
  assert.equal(draw(1030), false)
  assert.equal(prints().length, 1)
  assert.equal(project.mock.callCount(), 300)
  assert.equal(requests.length, 8)
  verify(110)
  assert.deepEqual(growth, { rotations: 150 + 10, projects: 0 })

  // With one material the initial order already works during crossings
  // and at rest, even when the renderer has no multi-draw extension.
  snapshot(12, false, true)
  draw(1050)
  project.mock.resetCalls()
  snapshot(13, false, true)
  draw(1100)
  verify(110)
  assert.equal(draw(1580), false)
  assert.equal(project.mock.callCount(), 0)
  assert.equal(prints().length, 1)
  verify(110)
})
