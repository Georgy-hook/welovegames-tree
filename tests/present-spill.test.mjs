import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from 'three'
import { lampColor, starColor } from '../src/nightLight.js'
import { glintKey } from '../src/tree/presentLayout.js'
import { giftLayer, giftPass, maskNeedles, wrappingLight } from '../src/tree/presentSpill.js'

const pine = { treeKey: 'world', seed: 125, height: 610, species: 'pine', crown: 'bell', branches: [] }
const depth = () => ({ width: 400, height: 500, pixels: new Uint8Array(400 * 500 * 4) })

test('gift sources follow their bank and topper and switch off in daylight', () => {
  const light = wrappingLight()
  const { parcelLamps, parcelTint } = light.uniforms
  light.set(pine, false, 'aurora', 'ruby')
  assert.ok(parcelLamps.value[0].x < 0 && parcelLamps.value[1].x > 0)
  const colors = () => parcelTint.value.map((t) => t.getHex())
  assert.deepEqual(colors(), [lampColor('aurora', 0), lampColor('aurora', 1), starColor('ruby')])
  light.set(pine, true, 'ice', 'community')
  assert.deepEqual(colors(), [0, 0, 0])
  light.set(pine, false, 'ice', 'community')
  assert.deepEqual(colors(), [lampColor('ice', 0), lampColor('ice', 1), starColor('community')])
})

test('reuse the light mask across repaints but never between owners, box counts or crowns', () => {
  const key = glintKey(pine)
  assert.equal(glintKey({ ...pine, height: 612, color: 'orange' }), key)
  for (const change of [
    { treeKey: 'my' },
    { height: 910 },
    { seed: 2 },
    { species: 'fir' },
    { crown: 'narrow' },
  ]) {
    assert.notEqual(glintKey({ ...pine, ...change }), key)
  }
})

test('placement depth masks front needles even at the opposite corners of the GPU crop', () => {
  const surface = depth()
  const pixels = new Uint8Array(240 * 80 * 4)
  pixels[3] = pixels[7] = pixels[11] = pixels[pixels.length - 1] = 160
  const first = (499 * 400 + 80) * 4 + 3
  surface.pixels[first] = 161
  surface.pixels[first + 4] = 159
  surface.pixels[(420 * 400 + 319) * 4 + 3] = 160
  maskNeedles(pixels, surface)
  assert.equal(pixels[3], 0)
  assert.equal(pixels[7], 160)
  assert.equal(pixels[11], 160)
  assert.equal(pixels.at(-1), 0)
})

test('settled reflections coalesce rapid switches and restore the active renderer state', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const scene = new Scene()
  const initialTarget = {}
  const initialMaterial = {}
  scene.overrideMaterial = initialMaterial
  let target = initialTarget,
    release
  const reads = [],
    delivered = []
  const renderer = {
    getRenderTarget: () => target,
    setRenderTarget: (v) => {
      target = v
    },
    render: (s, cam) => {
      assert.equal(scene, s)
      assert.notEqual(s.overrideMaterial, initialMaterial)
      assert.equal(cam.layers.mask, 1 << giftLayer)
    },
    readRenderTargetPixelsAsync: (ref, x, y, w, h, pixels) => {
      assert.equal(ref, target)
      assert.equal(pixels.length, 240 * 80 * 4)
      reads.push([w, h])
      return new Promise((resolve) => {
        release = resolve
      })
    },
  }
  const pass = giftPass(renderer, scene, wrappingLight(), ({ key }) => delivered.push(key))
  const surface = depth()
  pass.update('world', surface)
  pass.update('my', surface)
  t.mock.timers.tick(130)
  assert.equal(scene.overrideMaterial, initialMaterial)
  assert.equal(target, initialTarget)
  assert.deepEqual(reads, [[240, 80]])
  pass.update('guest', surface)
  release()
  await Promise.resolve()
  assert.equal(reads.length, 2)
  assert.deepEqual(delivered, [])
  release()
  await Promise.resolve()
  assert.deepEqual(delivered, ['guest'])
  pass.update(null)
  pass.update('guest', depth())
  t.mock.timers.tick(130)
  assert.equal(reads.length, 2)
  pass.update('my', surface)
  t.mock.timers.tick(130)
  assert.equal(reads.length, 3)
  pass.dispose()
  release()
  await Promise.resolve()
  assert.deepEqual(delivered, ['guest'])
})
