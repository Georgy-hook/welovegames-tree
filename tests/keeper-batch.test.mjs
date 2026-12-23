import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { AnimationMixer, Matrix3, Matrix4, OrthographicCamera, Vector4 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { dressCostume } from '../src/parade/actors.js'
import { keeperDrawing, mergeKeeperGeometry } from '../src/parade/keeperBatch.js'
import { createKeeperGaze, createKeeperPose } from '../src/parade/keeperPose.js'
import { graphicsStages } from '../src/parade/graphics.js'

const bytes = await readFile(new URL('../public/parade/keeper.glb', import.meta.url))
const resource = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
dressCostume(resource.scene, resource.animations, 'keeper')
const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 20)
camera.position.z = 8
camera.updateMatrixWorld()
const projection = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
const stages = graphicsStages(() => ({}))

function create(canvas) {
  const rig = resource.scene.clone()
  const pose = createKeeperPose(rig, resource.animations)
  const gaze = createKeeperGaze(rig, 2.07)
  const mixer = new AnimationMixer(rig)
  const parts = []
  rig.traverse((m) => {
    if (m.isMesh) parts.push(m)
  })
  const drawing = keeperDrawing(resource, rig)
  stages.get(canvas).bind(drawing)
  return {
    drawing,
    parts,
    at(clip, time, facing) {
      mixer.stopAllAction()
      const action = mixer.clipAction(clip).play()
      action.time = time
      mixer.update(0)
      pose(clip.name, time)
      rig.scale.x = 1
      gaze(clip.name, time, 0, { x: 0.38, y: 0.22, weight: 0.9 })
      rig.scale.x = facing
      drawing.onBeforeRender(null, drawing, camera)
    },
  }
}

test('Keeper batches keep every local vertex, triangle, colour and finish', () => {
  const { drawing, parts } = create({})
  assert.ok(drawing.children.length <= 10)
  assert.equal(resource.batches.flatMap((b) => b.ids).length, parts.length)
  for (const { ids, geometry, material } of resource.batches) {
    const members = ids.map((i) => parts[i])
    const meshes = members.map((m) => m.geometry)
    const expected = mergeGeometries(meshes)
    assert.deepEqual(mergeKeeperGeometry(meshes).index.array, expected.index.array)
    assert.deepEqual(geometry.index.array, expected.index.array)
    for (const key of Object.keys(expected.attributes)) {
      assert.deepEqual(geometry.attributes[key].array, expected.attributes[key].array)
    }
    const { pigments, finishes } = material.uniforms
    let start = 0
    members.forEach((part, i) => {
      const { pigment, gloss, metal } = part.material.uniforms
      assert.deepEqual(pigments.value.slice(3 * i, 3 * i + 3), new Float32Array(pigment.value.toArray()))
      assert.deepEqual(
        finishes.value.slice(2 * i, 2 * i + 2),
        new Float32Array([gloss.value, metal.value]),
      )
      const end = start + part.geometry.attributes.position.count
      assert.ok(geometry.attributes.piece.array.subarray(start, end).every((slot) => slot === i))
      start = end
    })
  }
})

function verify({ drawing, parts }) {
  drawing.children.forEach(({ material, geometry }, j) => {
    const { ids } = resource.batches[j]
    const { poses, normals } = material.uniforms
    const list = ids.map((i) => parts[i])
    let start = 0
    const ordered = list
      .map((part, i) => {
        const view = new Matrix4().multiplyMatrices(camera.matrixWorldInverse, part.matrixWorld)
        const normal = new Matrix3().getNormalMatrix(view)
        assert.deepEqual(poses.value.slice(i * 16, i * 16 + 16), new Float32Array(view.elements))
        assert.deepEqual(normals.value.slice(i * 9, i * 9 + 9), new Float32Array(normal.elements))
        const g = part.geometry
        if (!g.boundingSphere) g.computeBoundingSphere()
        const z = new Vector4()
          .copy(g.boundingSphere.center)
          .applyMatrix4(part.matrixWorld)
          .applyMatrix4(projection).z
        const first = start
        start += g.attributes.position.count
        return {
          id: part.id,
          z,
          rank: list.findIndex((m) => m.material === part.material),
          first,
          indices: g.index.array,
        }
      })
      .sort((a, b) => a.rank - b.rank || a.z - b.z || a.id - b.id)
    const expected = geometry.index.array.slice()
    let index = 0
    for (const { first, indices } of ordered) for (const i of indices) expected[index++] = first + i
    assert.deepEqual(geometry.index.array, expected)
  })
}

test('Keeper mirrors, seeks and reuses a canvas without sharing pose or depth order across stages', () => {
  const canvas = {}
  const a = create(canvas),
    b = create({})
  for (const clip of resource.animations) {
    a.at(clip, 5.4, -1)
    b.at(clip, 1.2, 1)
    verify(a)
    verify(b)
    a.at(clip, 0, 1)
    verify(a)
  }
  const next = create(canvas)
  next.at(resource.animations[0], 8, -1)
  verify(next)
  verify(b)
})
