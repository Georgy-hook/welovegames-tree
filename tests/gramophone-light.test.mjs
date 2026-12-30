import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Box3, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { fieldLight } from '../src/fieldLight.js'
import { recordStage } from '../src/music/recordPlayer.js'
import { createReflections } from '../src/tree/reflections.js'

const file = await readFile(new URL('../public/music/gramophone.glb', import.meta.url))
const { scene: model } = await new GLTFLoader().parseAsync(
  file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
  '',
)
const reflections = createReflections(() => {})
const { scene, camera, light, horn } = recordStage(model, reflections)
const floor = scene.children.find((n) => n.material?.isShadowMaterial)
const key = scene.children.find((n) => n.isLight && n.castShadow)
const { offsetX, width, height } = camera.view

test('A wider snow pass keeps music notes at the mouth, with the old cabinet square intact', () => {
  const mouth = model.getObjectByName('HornMouth').getWorldPosition(new Vector3()).project(camera)
  assert.ok(Math.abs((1 + mouth.x) * width * 50 + offsetX * 100 - horn.x) < 1e-6)
  assert.ok(Math.abs((1 - mouth.y) * height * 50 - horn.y) < 1e-6)
  assert.equal(scene.children.filter((n) => n.isLight && n.castShadow).length, 1)
  assert.ok(floor.receiveShadow && !floor.castShadow)
})

test('The snow line covers only the ends of the feet on the tilted cabinet', () => {
  scene.updateMatrixWorld(true)
  const up = new Vector3(0, 0, 1).transformDirection(floor.matrixWorld)
  let sunk = 0,
    upper = 0,
    piles = 0
  const p = new Vector3()
  model.traverse((part) => {
    if (!part.isMesh || !part.material.clippingPlanes) return
    const [plane] = part.material.clippingPlanes
    assert.ok(plane.normal.dot(up) > 0.99999)
    const v = part.geometry.attributes.position
    for (let i = 0; i < v.count; i++) {
      p.fromBufferAttribute(v, i).applyMatrix4(part.matrixWorld)
      if (part.material.name === 'Fresh snowfall') {
        if (plane.distanceToPoint(p) >= 0) {
          assert.ok(p.dot(up) > 0.9)
          upper++
        } else {
          assert.ok(p.dot(up) < 0.45)
          piles++
        }
        continue
      }
      if (plane.distanceToPoint(p) >= 0) continue
      assert.ok(p.dot(up) < 0.13)
      sunk++
    }
  })
  assert.ok(sunk > 0 && upper > 0 && piles > 0)
})

test('Brass and vinyl share the village without changing the glass on the tree', () => {
  function amount(material) {
    const shader = { uniforms: {}, fragmentShader: '#include <opaque_fragment>' }
    material.onBeforeCompile(shader)
    return shader.uniforms.reflectionStrength.value
  }
  const surfaces = new Set()
  model.traverse(({ material }) => {
    if (!['Bell • sunburst', 'Ink-blue vinyl'].includes(material?.name)) return
    const strength = amount(material)
    assert.ok(strength > 0 && strength < 1)
    surfaces.add(material.name)
  })
  assert.equal(surfaces.size, 2)
  assert.equal(amount(reflections.coat({})), 1)
})

test('A lost context retires the old GPU texture while preserving the decoded panorama', () => {
  const reflection = createReflections(() => {})
  const shader = { uniforms: {}, fragmentShader: '#include <opaque_fragment>' }
  reflection.coat({}).onBeforeCompile(shader)
  let closed = 0,
    retired = 0
  const bitmap = {
    image: { close: () => closed++ },
    dispose: () => retired++,
    needsUpdate: false,
  }
  shader.uniforms.village.value = bitmap
  reflection.contextLost()
  assert.equal(shader.uniforms.village.value, bitmap)
  assert.ok(bitmap.needsUpdate)
  assert.equal(retired, 1)
  assert.equal(closed, 0)
  reflection.dispose()
  assert.equal(shader.uniforms.village.value, null)
  assert.equal(closed, 1)
})

for (const day of [true, false]) {
  test('The ' + (day ? 'day' : 'night') + ' gramophone shadow fits from the feet to the rim', () => {
    light(day)
    scene.updateMatrixWorld(true)
    const source = fieldLight(day)
    const up = new Vector3(0, 0, 1).transformDirection(floor.matrixWorld)
    const ray = key.target.position.clone().sub(key.position)
    ray.divideScalar(-up.dot(ray))
    const projected = up.clone().add(ray)
    assert.ok(Math.abs(projected.x / up.y - source.castX) < 1e-6)
    assert.ok(Math.abs(-projected.y / up.y - source.castY) < 1e-6)
    assert.ok(Math.abs(up.dot(floor.position)) < 1e-6)
    assert.ok(Math.abs(floor.material.opacity * key.shadow.intensity - source.opacity) < 1e-6)

    // Measure the real mesh vertices in the snow plane, light frustum
    // and screen. Projecting the bounding box overestimates this horn.
    key.shadow.updateMatrices(key)
    const v = new Vector3(),
      sample = new Vector3()
    const clip = new Box3(),
      projectedMesh = new Box3(),
      receiver = new Box3()
    const inverse = floor.matrixWorld.clone().invert()
    let lowest = Infinity
    model.traverse((part) => {
      if (!part.isMesh || !part.castShadow) return
      const positions = part.geometry.attributes.position
      for (let i = 0; i < positions.count; ++i) {
        v.fromBufferAttribute(positions, i).applyMatrix4(part.matrixWorld)
        const above = v.dot(up)
        lowest = Math.min(above, lowest)
        clip.expandByPoint(sample.copy(v).project(key.shadow.camera))
        v.addScaledVector(ray, above)
        receiver.expandByPoint(sample.copy(v).applyMatrix4(inverse))
        projectedMesh.expandByPoint(v.project(camera))
      }
    })
    assert.ok(Math.abs(lowest) < 1e-6)
    floor.geometry.computeBoundingBox()
    assert.ok(floor.geometry.boundingBox.clone().expandByScalar(1e-5).containsBox(receiver))
    const safe = new Box3(new Vector3(-0.96, -0.96, -1), new Vector3(0.96, 0.96, 1))
    assert.ok(safe.containsBox(projectedMesh) && safe.containsBox(clip))
    assert.ok(projectedMesh.min.x < -0.65 && projectedMesh.max.y < -0.25)
  })
}
