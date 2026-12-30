import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { ShaderLib, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { recordStage } from '../src/music/recordPlayer.js'
import { createReflections } from '../src/tree/reflections.js'

const file = await readFile(new URL('../public/music/gramophone.glb', import.meta.url))
const { scene: model } = await new GLTFLoader().parseAsync(
  file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
  '',
)
const surfaces = new Map()
model.traverse(({ material }) => {
  if (material) surfaces.set(material.name, material)
})
const reflections = createReflections(() => {})
const { scene, cover, light } = recordStage(model, reflections)

function shader(name) {
  const { vertexShader, fragmentShader } = ShaderLib.standard
  const result = { uniforms: {}, vertexShader, fragmentShader }
  surfaces.get(name).onBeforeCompile(result)
  return result
}

test('A delayed or restored gramophone sees the latest powder depth without swapping materials', () => {
  const versions = Array.from(surfaces.values(), (m) => [m.version, m.customProgramCacheKey()])
  cover(0.37)
  const brass = shader('Gilded brass')
  const depth = brass.uniforms.snowLoad
  assert.equal(depth.value, 0.37)
  assert.ok(brass.uniforms.reflectionStrength.value > 0)
  assert.match(brass.vertexShader, /distance\(position, mouth\)/)
  assert.match(brass.fragmentShader, /float powder/)
  assert.match(brass.fragmentShader, /villageRadiance/)
  for (const name of ['Carmine lacquer', 'Red sandalwood', 'Fresh snowfall']) {
    assert.equal(shader(name).uniforms.snowLoad, depth)
  }
  for (const name of ['Bell • sunburst', 'Ink-blue vinyl', 'Sapphire flash', 'Silver glint']) {
    assert.equal(shader(name).uniforms.snowLoad, undefined)
  }
  cover(1)
  reflections.contextLost()
  assert.equal(shader('Gilded brass').uniforms.snowLoad.value, 1)
  cover(0)
  assert.equal(depth.value, 0)
  assert.deepEqual(
    Array.from(surfaces.values(), (m) => [m.version, m.customProgramCacheKey()]),
    versions,
  )
})

test('Accumulated snow uses the real cabinet slope and the live colour of the snow on its trim', () => {
  scene.updateMatrixWorld(true)
  const floor = scene.children.find((child) => child.material?.isShadowMaterial)
  const up = new Vector3(0, 0, 1).transformDirection(floor.matrixWorld)
  const { uniforms } = shader('Gilded brass')
  assert.ok(uniforms.snowUp.value.dot(up) > 0.99999)
  assert.equal(uniforms.mouth.value, model.getObjectByName('HornMouth').position)
  light(true)
  assert.equal(uniforms.snowTint.value, surfaces.get('Fresh snowfall').color)
  const day = uniforms.snowTint.value.clone()
  light(false)
  assert.ok(!day.equals(uniforms.snowTint.value))
})
