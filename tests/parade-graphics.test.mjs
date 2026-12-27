import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Mesh, MeshStandardMaterial, OrthographicCamera, Scene, Vector4 } from 'three'
import { actorPixels, compileActor, graphicsStages, prepareRider } from '../src/parade/graphics.js'

test('Close-ups only promote a visible model twice despite repeated zooming and never exceed 768 px', () => {
  for (const ratio of [1, 1.5, 2, 3]) {
    let n = 315
    const resized = []
    for (const width of [
      0, 95, 160, 166, 172, 212, 340, 355, 412, 500, 509, 515, 555, 704, 1000, 90, 0, 350,
    ]) {
      const next = actorPixels(n, width, ratio)
      assert.ok(next >= n && next <= 768)
      if (next !== n) resized.push(next)
      n = next
    }
    assert.deepEqual(resized, [512, 768])
  }
})

function driver(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const state = { lost: false, ready: false, checks: 0 }
  const program = {
    isReady() {
      state.checks++
      return state.ready
    },
  }
  const renderer = {
    compile: () => new Set([{}, {}]),
    properties: { get: () => ({ currentProgram: program }) },
    getContext: () => ({ isContextLost: () => state.lost }),
    extensions: { has: () => true },
  }
  const controller = new AbortController()
  const pending = compileActor(renderer, {}, {}, controller.signal)
  return { state, controller, pending }
}

test('Skipping a stalled shader stops all driver polling immediately', async (t) => {
  const { state, controller, pending } = driver(t)
  assert.equal(state.checks, 1)
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  t.mock.timers.tick(100)
  assert.equal(state.checks, 1)
})

test('Context loss during preparation stops polling before the next driver call', async (t) => {
  const { state, pending } = driver(t)
  state.lost = true
  t.mock.timers.tick(10)
  await assert.rejects(pending, /Lost parade context/)
  t.mock.timers.tick(100)
  assert.equal(state.checks, 1)
})

test('Materials sharing one program wait for its completion once', async (t) => {
  const { state, pending } = driver(t)
  state.ready = true
  t.mock.timers.tick(10)
  await pending
  t.mock.timers.tick(100)
  assert.equal(state.checks, 2)
})

function flight(parallel = true) {
  const scene = new Scene()
  const camera = new OrthographicCamera()
  const controller = new AbortController()
  const geometry = new BoxGeometry()
  const material = new MeshStandardMaterial()
  const meshes = Array.from({ length: 19 }, () => new Mesh(geometry, material))
  meshes[0].layers.enable(2)
  meshes[1].frustumCulled = false
  const hidden = new Mesh(geometry, material)
  hidden.visible = false
  const otherLayer = new Mesh(geometry, material)
  otherLayer.layers.set(1)
  scene.add(...meshes, hidden, otherLayer)
  const initial = () => meshes.map((mesh) => [mesh.layers.mask, mesh.frustumCulled])
  const original = initial()
  const scissor = new Vector4(5, 6, 32, 24)
  const state = { compiled: [], batches: [], uniforms: 0, test: false, lost: false }
  const program = {
    isReady() {
      assert.equal(parallel, true)
      return true
    },
    getUniforms() {
      state.uniforms++
    },
  }
  const renderer = {
    extensions: { has: () => parallel },
    getContext: () => ({ isContextLost: () => state.lost }),
    properties: { get: () => ({ currentProgram: program }) },
    getScissor: (v) => v.copy(scissor),
    getScissorTest: () => state.test,
    setScissor: (...args) => (args.length === 1 ? scissor.copy(args[0]) : scissor.set(...args)),
    setScissorTest: (flag) => {
      state.test = flag
    },
    compile(mesh, view, lights) {
      assert.equal(view, camera)
      assert.equal(lights, scene)
      state.compiled.push(mesh)
      return new Set([mesh.material])
    },
    render(world, view) {
      assert.equal(world, scene)
      assert.equal(view, camera)
      assert.equal(state.uniforms, 1)
      assert.equal(state.test, true)
      assert.deepEqual(scissor.toArray(), [0, 0, 0, 0])
      const batch = meshes.filter((mesh) => mesh.layers.test(camera.layers))
      assert.ok(batch.length > 0 && batch.length < meshes.length)
      assert.ok(batch.every((mesh) => !mesh.frustumCulled))
      state.batches.push(batch)
      state.afterBatch?.()
    },
  }
  const prepare = () => prepareRider(renderer, scene, camera, controller.signal)
  function restored() {
    assert.deepEqual(initial(), original)
    assert.equal(state.test, false)
    assert.deepEqual(scissor.toArray(), [5, 6, 32, 24])
  }
  return { state, meshes, controller, prepare, restored }
}

test('First flight stages only visible parts, without painting any partial pose', async () => {
  for (const parallel of [true, false]) {
    const { state, meshes, prepare, restored } = flight(parallel)
    await prepare()
    assert.deepEqual(state.compiled, meshes)
    assert.deepEqual(state.batches.flat(), meshes)
    restored()
  }
})

test('Skipping a flight before the first yield never touches the shaders', async () => {
  const { state, controller, prepare, restored } = flight()
  const pending = prepare()
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(state.compiled.length, 0)
  restored()
})

test('Interrupted uploads restore layers, culling and scissor before switching actors', async () => {
  const cases = { skip: /AbortError/, loss: /Lost parade context/, error: /Upload failed/ }
  for (const [failure, expected] of Object.entries(cases)) {
    const { state, controller, prepare, restored } = flight()
    state.afterBatch = () => {
      if (failure === 'skip') controller.abort()
      if (failure === 'loss') state.lost = true
      if (failure === 'error') throw Error('Upload failed')
    }
    await assert.rejects(prepare(), expected)
    assert.equal(state.batches.length, 1)
    restored()
  }
})

test('A restored WebGL context needs fresh uploads only on its own canvas', async () => {
  const stages = graphicsStages((domElement) => ({
    domElement,
    getContext: () => ({ isContextLost: () => true }),
    dispose() {},
  }))
  const canvas = new EventTarget()
  const stage = stages.get(canvas)
  const other = stages.get(new EventTarget())
  stage.warm = other.warm = true
  canvas.dispatchEvent(new Event('webglcontextrestored'))
  assert.equal(stage.warm, false)
  assert.equal(other.warm, true)
  stage.warm = true
  stages.release(canvas, () => {})
  await Promise.resolve()
  canvas.dispatchEvent(new Event('webglcontextrestored'))
  assert.equal(stage.warm, true)
})

test('An idle canvas survives remount and releases only its own GPU resources on detach', async () => {
  const events = []
  const stages = graphicsStages((canvas) => ({
    dispose: () => events.push('renderer'),
    getContext: () => ({ isContextLost: () => canvas.lost }),
    forceContextLoss: () => events.push('context'),
  }))
  const canvas = { isConnected: true }
  const stage = stages.get(canvas)
  const source = new Mesh(new BoxGeometry(), new MeshStandardMaterial())
  const first = source.clone()
  const replay = source.clone()
  const other = source.clone()
  stage.bind(first)
  stage.bind(replay)
  const second = { isConnected: true, lost: true }
  stages.get(second).bind(other)
  assert.equal(first.geometry.attributes.position, source.geometry.attributes.position)
  for (const key of ['geometry', 'material']) {
    assert.equal(first[key], replay[key])
    first[key].addEventListener('dispose', () => events.push(key))
    other[key].addEventListener('dispose', () => events.push('other-' + key))
    source[key].addEventListener('dispose', () => assert.fail('disposed shared template'))
  }
  const invalidate = () => events.push('invalidate')
  stages.release(canvas, invalidate)
  await Promise.resolve()
  assert.equal(stages.get(canvas), stage)
  assert.deepEqual(events, [])
  stages.release(canvas, invalidate)
  canvas.isConnected = false
  await Promise.resolve()
  assert.deepEqual(events, ['invalidate', 'geometry', 'material', 'renderer', 'context'])
  events.length = 0
  stages.get(second).dispose = () => events.push('actor')
  second.isConnected = false
  stages.release(second, invalidate)
  await Promise.resolve()
  assert.deepEqual(events, ['invalidate', 'actor', 'other-geometry', 'other-material', 'renderer'])
})
