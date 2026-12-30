import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Scene } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createFittings } from '../src/tree/fittings.js'
import { createDecals } from '../src/tree/decal.js'

function install(t, values) {
  for (const [key, value] of Object.entries(values)) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => (saved ? Object.defineProperty(globalThis, key, saved) : delete globalThis[key]))
  }
}

test('Recovery follows the current glass detail, ignores stale owners and joins pending requests', async (t) => {
  const events = new EventTarget()
  const online = () => events.dispatchEvent(new Event('online'))
  install(t, {
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
  })
  const pending = []
  const small = '/tree/baubles-small.glb?v=round1',
    full = '/tree/baubles.glb?v=round1'
  t.mock.method(GLTFLoader.prototype, 'loadAsync', (file) => {
    const request = Promise.withResolvers()
    pending.push({ file, ...request })
    return request.promise
  })
  const root = Object.assign(new EventTarget(), { clientHeight: 500, querySelectorAll: () => [] })
  const view = createFittings({}, new Scene(), {}, root, () => {})
  const world = { treeKey: 'world', diameter: 2.4, items: Array(150) }
  view.decorate(world)
  const files = () => pending.map(({ file }) => file)
  assert.deepEqual(files(), [small])
  pending[0].reject()
  await setImmediate()
  pending[1].reject()
  await setImmediate()
  assert.deepEqual(files(), [small, full])
  online()
  online()
  assert.deepEqual(files(), [small, full, small])
  view.detail(1200)
  assert.deepEqual(files(), [small, full, small, full])
  pending[2].reject()
  await setImmediate()
  online()
  assert.equal(pending.length, 4)
  // The full-size download fails after a reconnection. Retry that one only.
  pending[3].reject()
  await setImmediate()
  assert.deepEqual(files(), [small, full, small, full, full])
  view.decorate({ treeKey: 'mine', items: [] })
  online()
  pending[4].reject()
  await setImmediate()
  assert.equal(pending.length, 5)
  view.detail(500)
  view.decorate(world)
  pending[5].resolve({ scene: new Group() })
  await setImmediate()
  online()
  assert.equal(pending.length, 6)
  view.detail(1200)
  view.dispose()
  pending[6].reject()
  await setImmediate()
  online()
  assert.equal(pending.length, 7)
})

test('Shared prints retry once, including late failures, without reviving retired toys', async (t) => {
  const requests = []
  install(t, {
    Image: class {
      naturalWidth = 100
      naturalHeight = 100
      set src(url) {
        requests.push({ url, image: this })
      }
      removeAttribute() {}
    },
  })
  const decals = createDecals(() => {})
  const glass = new Mesh(new BoxGeometry(0.8, 0.8, 0.4), new MeshBasicMaterial({ name: 'Glass' }))
  glass.geometry.translate(0, -0.59, 0)
  const add = () => decals.create(glass, 'classic', '/art/snow.webp')
  const faces = Array.from({ length: 150 }, add)
  assert.equal(requests.length, 1)
  requests[0].image.onerror()
  faces[0].dispose()
  const retired = decals.create(glass, 'classic', '/art/old.webp')
  requests[1].image.onerror()
  retired.dispose()
  const bad = decals.create(glass, 'classic', 'https://invalid.test/missing')
  decals.reconnect()
  decals.reconnect()
  assert.equal(requests.length, 4)
  assert.equal(requests[3].url, '/art/snow.webp')
  requests[3].image.onload()
  requests[2].image.onerror()
  assert.equal(requests.length, 5)
  requests[4].image.onerror()
  await setImmediate()
  assert.equal(faces.filter((face) => face.object.visible).length, 149)
  assert.equal(bad.object.visible, false)
  decals.reconnect()
  decals.dispose()
  decals.reconnect()
  assert.equal(requests.length, 5)
})
