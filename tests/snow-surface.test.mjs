import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  InstancedMesh,
  Matrix3,
  Matrix4,
  PerspectiveCamera,
  Ray,
  Raycaster,
  Vector2,
  Vector3,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { joinPrototype } from '../src/valley/geometry.js'
import { snowSurface } from '../src/valley/snowSurface.js'
import { eye, fov, tilt } from '../src/valley/street.js'

const bytes = await readFile(new URL('../public/valley/snow.glb', import.meta.url))
const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
const field = joinPrototype(scene.getObjectByName('Snowfield'))

function layout(aspect) {
  const camera = new PerspectiveCamera(fov, aspect, 0.08, 186)
  camera.position.set(0, eye, 0)
  camera.rotation.x = -tilt
  const mesh = new InstancedMesh(field, undefined, 6)
  mesh.count = 1
  mesh.setMatrixAt(0, new Matrix4().makeScale(Math.max(1, aspect * 0.375), 1, 1))
  return { mesh, camera, sample: snowSurface(mesh, camera) }
}

function reference({ camera, mesh }, u, v) {
  const caster = new Raycaster()
  caster.setFromCamera(new Vector2(2 * u - 1, 1 - 2 * v), camera)
  return caster.intersectObject(mesh)
}

test('Snowfield contacts on phones, desktops and ultrawide agree with the rendered slopes', () => {
  for (const aspect of [390 / 844, 16 / 9, 32 / 9]) {
    const view = layout(aspect)
    const target = new Vector3()
    for (const [u, v] of [
      [0, 0.9],
      [0.005, 0.94],
      [0.1, 0.98],
      [0.32, 0.68],
      [0.5, 0.9],
      [0.73, 0.79],
      [0.96, 0.97],
      [1, 1],
    ]) {
      const expected = reference(view, u, v)[0]
      assert.ok(expected)
      assert.equal(view.sample(u, v, target), target)
      assert.ok(expected.point.distanceTo(target) < 1e-8)
      // One local metre-to-pixel conversion even when the camera pitches.
      const width = 1366
      const depth = (eye - target.y) * Math.sin(tilt) - target.z * Math.cos(tilt)
      const pixel = (2 * depth) / (width * view.camera.projectionMatrix.elements[0])
      target.x += pixel
      target.project(view.camera)
      assert.ok(Math.abs((target.x + 1) * 0.5 - u - 1 / width) < 1e-9)
      assert.ok(Math.abs((1 - target.y) * 0.5 - v) < 1e-9)
    }
  }
})

test('A grazing ray lands on the front drift, not the slope behind it', () => {
  const view = layout(32 / 9)
  const u = 195 / 199,
    v = 0.46 + (61 * 0.54) / 99
  const hits = reference(view, u, v)
  assert.ok(hits.length >= 2)
  assert.ok(hits[0].point.distanceTo(hits[1].point) > 0.5)
  const point = view.sample(u, v, new Vector3())
  assert.ok(point.distanceTo(hits[0].point) < 1e-8)
  assert.ok(point.y > 0.19)
})

test('Actors can enter from off stage and a missed ray never overwrites the last foot position', () => {
  const { mesh, camera, sample } = layout(16 / 9)
  const foot = new Vector3()
  assert.equal(sample(-0.02, 0.92, foot), foot)
  const last = foot.clone()
  for (const [u, v] of [
    [0.5, 0.2],
    [0.4, 0],
    [8, 0.89],
    [NaN, 0.73],
    [0.3, Infinity],
  ]) {
    assert.equal(sample(u, v, foot), null)
    assert.deepEqual(foot, last)
  }
  camera.far = 4
  camera.updateProjectionMatrix()
  assert.equal(snowSurface(mesh, camera)(0.5, 0.9, foot), null)
  mesh.count = 0
  assert.equal(snowSurface(mesh, camera)(0.5, 0.9, foot), null)
})

test('A relayout reuses local patches but applies the current mesh and instance transforms', () => {
  const view = layout(16 / 9)
  const { mesh, camera } = view
  mesh.position.set(0.13, -0.04, 0.29)
  mesh.rotation.y = 0.035
  mesh.setMatrixAt(0, new Matrix4().makeScale(1.76, 0.81, 0.94).setPosition(-0.4, 0.05, -0.35))
  camera.rotation.x = -tilt - 0.07
  const sample = snowSurface(mesh, camera)
  const normal = new Vector3()
  const fresh = sample(0.07, 0.87, new Vector3(), normal)
  const expected = reference(view, 0.07, 0.87)[0]
  assert.ok(fresh.distanceTo(expected.point) < 1e-8)
  const world = new Matrix4()
  mesh.getMatrixAt(0, world)
  const plane = expected.face.normal.applyNormalMatrix(
    new Matrix3().getNormalMatrix(world.premultiply(mesh.matrixWorld)),
  )
  assert.ok(normal.distanceTo(plane) < 1e-8)
  assert.ok(fresh.distanceTo(view.sample(0.07, 0.87, new Vector3())) > 0.15)
})

test('A moving foot queries small patches without scanning all Snowfield triangles', (t) => {
  const { sample } = layout(16 / 9)
  const point = new Vector3()
  const check = t.mock.method(Ray.prototype, 'intersectTriangle')
  for (let i = 0; i < 32; i++) assert.equal(sample(i / 31, 0.84, point), point)
  assert.ok(check.mock.callCount() < 32 * (field.index.count / 3) * 0.01)
})
