import test from 'node:test'
import assert from 'node:assert/strict'
import { Color, Scene, Vector3 } from 'three'
import { skyState } from '../src/valley/solar.js'
import { captureValley } from '../src/valley/reflection.js'
import { firLights, lightNeedles } from '../src/tree/firLights.js'
import { glassLighting } from '../src/tree/glassLights.js'
import { createReflections } from '../src/tree/reflections.js'
import { runFirWorker, watchValleyLight } from '../src/tree/offscreen.js'

function install(t, key, value) {
  const prev = Object.getOwnPropertyDescriptor(globalThis, key)
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  t.after(() => (prev ? Object.defineProperty(globalThis, key, prev) : delete globalThis[key]))
}

test('Sunrise changes the lit tips, snow and glass continuously across the HUD theme boundary', (t) => {
  install(t, 'valleyLight', null)
  const lights = firLights(new Scene())
  const glass = glassLighting()
  const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' }
  glass.coat({ onBeforeCompile() {} }).onBeforeCompile(shader)
  const colours = ['backLight', 'skyLight', 'snow', 'shade']
  const uniforms = Object.fromEntries(colours.map((key) => [key, { value: new Color() }]))
  Object.assign(uniforms, {
    keyDirection: { value: new Vector3() },
    fillDirection: { value: new Vector3() },
    daylight: { value: 0 },
  })
  function sample(minute, weather = 'clear') {
    const { day, light } = skyState(minute, weather)
    globalThis.valleyLight = light
    lights.set(day)
    lightNeedles(uniforms, day)
    glass.frame('honey', day, 3400)
    assert.equal(uniforms.daylight.value, light.daylight)
    return {
      sun: lights.key.intensity,
      radius: lights.key.shadow.radius,
      gleam: shader.uniforms.bulbLevel.value.x,
      values: [
        ...colours.flatMap((key) => uniforms[key].value.toArray()),
        ...shader.uniforms.bulbLevel.value.toArray(),
        lights.key.intensity,
      ],
    }
  }
  const dawn = sample(419),
    rise = sample(420),
    day = sample(720),
    cloud = sample(720, 'fog'),
    night = sample(0)
  assert.ok(dawn.values.every((v, i) => Math.abs(v - rise.values[i]) < 0.06))
  assert.ok(cloud.sun < day.sun && cloud.radius > day.radius)
  assert.ok(night.gleam > rise.gleam && rise.gleam > day.gleam)
  assert.deepEqual(sample(419), dawn)
})

test('Duplicate sky events leave the renderer asleep. New sources never request fresh hook data', (t) => {
  const before = skyState(720, 'clear').light,
    after = skyState(720, 'fog').light
  const screen = Object.assign(new EventTarget(), { valleyLight: before })
  install(t, 'window', screen)
  const scope = Object.assign(new EventTarget(), { requestAnimationFrame() {}, postMessage() {} })
  const render = []
  const send = (data) => scope.dispatchEvent(new MessageEvent('message', { data }))
  runFirWorker(
    () => ({
      schedule() {
        render.push(scope.valleyLight)
      },
    }),
    scope,
  )
  send({
    type: 'init',
    light: before,
    canvas: Object.assign(new EventTarget(), { getContext: () => ({}) }),
  })
  assert.equal(scope.valleyLight, before)
  const dispose = watchValleyLight((light) => send({ type: 'valley-light', light }))
  const update = (detail) => screen.dispatchEvent(new CustomEvent('valley-light', { detail }))
  update(structuredClone(before))
  update(after)
  update(structuredClone(after))
  dispose()
  update(before)
  assert.deepEqual(render, [after])
})

test('A single downscaled source serves every camera, resizes on rotation and retires once', (t) => {
  const screen = new EventTarget()
  install(t, 'window', screen)
  let published = 0,
    copies = 0
  screen.addEventListener('valley-panorama', () => published++)
  const frame = { width: 1920, height: 1080 }
  const context = {
    setTransform(...args) {
      assert.deepEqual(args, [1, 0, 0, -1, 0, 160])
    },
    drawImage(input, x, y, w, h) {
      assert.equal(input, frame)
      assert.deepEqual([x, y, w, h], [0, 0, frame.width === 1920 ? 256 : 128, 160])
      copies++
    },
  }
  install(t, 'document', { createElement: () => ({ getContext: () => context }) })
  captureValley(frame)
  const old = screen.valleyPreview
  captureValley(frame)
  assert.notEqual(screen.valleyPreview, old)
  assert.equal(screen.valleyPreview.image, old.image)
  frame.width = 514
  captureValley(frame)
  assert.notEqual(screen.valleyPreview.image, old.image)
  captureValley(null)
  captureValley(null)
  assert.equal(screen.valleyPreview, undefined)
  assert.equal(published, 4)
  assert.equal(copies, 3)
})

test('A live view of the valley replaces the postcard, reuses the map and never releases another viewport’s source', (t) => {
  install(t, 'valleyPreview', undefined)
  const screen = new EventTarget()
  let draws = 0
  const reflection = createReflections(() => draws++, null, screen)
  const shader = { uniforms: {}, fragmentShader: '#include <opaque_fragment>' }
  reflection.coat({}).onBeforeCompile(shader)
  const image = { width: 256, height: 160, close: assert.fail }
  globalThis.valleyPreview = { image }
  reflection.select(false)
  const { village } = shader.uniforms
  const first = village.value,
    version = first.version
  assert.equal(first.image, image)
  assert.equal(first.flipY, false)
  reflection.select(true)
  assert.equal(first.version, version)
  const update = (image) => {
    globalThis.valleyPreview = { image }
    screen.dispatchEvent(new Event('valley-panorama'))
  }
  update(image)
  assert.equal(village.value, first)
  assert.equal(first.version, version + 1)
  update({ ...image, width: 128 })
  assert.notEqual(village.value, first)
  assert.equal(village.value.image.width, 128)
  reflection.dispose()
  update(image)
  assert.equal(draws, 2)
  assert.equal(village.value, null)
})
