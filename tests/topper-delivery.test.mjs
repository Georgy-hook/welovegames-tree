import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { Color, Group, Mesh, Vector4 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { starColor } from '../src/nightLight.js'
import { seatY, topperHeight } from '../src/tree/mounts.js'

async function harness(t) {
  // Isolate the shared library cache just as a new browser tab would.
  const { createFittings } = await import('../src/tree/fittings.js?' + encodeURIComponent(t.name))
  const pending = []
  const network = new EventTarget()
  for (const key of ['addEventListener', 'removeEventListener']) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value: network[key].bind(network) })
    t.after(() => (original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]))
  }
  t.mock.method(GLTFLoader.prototype, 'loadAsync', (url) => {
    const { promise, resolve, reject } = Promise.withResolvers()
    pending.push({
      url,
      resolveEmpty(name) {
        const scene = new Group()
        scene.name = 'Top_' + name
        resolve({ scene })
      },
      resolve(...names) {
        const scene = new Group()
        for (const name of names) {
          const root = new Mesh()
          root.name = 'Top_' + name
          scene.add(root)
        }
        resolve({ scene })
      },
      reject,
    })
    return promise
  })
  const view = () => {
    const button = {
      dataset: {},
      style: { removeProperty() {} },
      removeAttribute() {
        delete this.dataset.solid
      },
    }
    const root = Object.assign(new EventTarget(), {
      querySelector: () => button,
      querySelectorAll: () => [],
    })
    const fir = { leavesMesh: { material: {} } }
    let frames = 0
    const fittings = createFittings(null, new Group(), fir, root, () => frames++)
    const uniforms = {
      wave: { value: new Vector4() },
      touchPoint: { value: new Vector4() },
      socket: { value: new Vector4() },
      crownLight: { value: new Color(0) },
    }
    function draw() {
      fittings.update(0, uniforms, false)
      const meshes = fittings.group.children.filter((node) => node.isMesh)
      const name = button.dataset.solid
      if (name) assert.equal(uniforms.crownLight.value.getHex(), starColor(name))
      else assert.equal(uniforms.crownLight.value.getHex(), 0)
      assert.deepEqual(
        meshes.map((node) => node.name),
        name ? ['Top_' + name] : [],
      )
      return name
    }
    return {
      draw,
      frames: () => frames,
      select(topper, treeKey = 'my') {
        fittings.decorate({ topper, treeKey, items: [] })
        return draw()
      },
      socket: fittings.restingSocket,
      close: fittings.dispose,
    }
  }
  const online = () => network.dispatchEvent(new Event('online'))
  const offline = () => network.dispatchEvent(new Event('offline'))
  return { view, pending, online, offline, paths: () => pending.map(({ url }) => url) }
}

test('Reconnect picks up a library fetched by another canvas after both attempts failed', async (t) => {
  const { view, pending, online } = await harness(t)
  const home = view()
  home.select('moon')
  pending[0].reject(new Error('offline'))
  await setImmediate()
  pending[1].reject(new Error('offline'))
  await setImmediate()
  assert.equal(home.draw(), undefined)
  const preview = view()
  preview.select('ice')
  pending[2].reject(new Error('404'))
  await setImmediate()
  pending[3].resolve('ice', 'moon')
  await setImmediate()
  preview.close()
  const before = home.frames()
  online()
  online()
  assert.equal(home.frames(), before + 1)
  assert.equal(home.draw(), 'moon')
  online()
  assert.equal(home.frames(), before + 1)
  assert.equal(pending.length, 4)
  home.close()
})

test('An empty legacy node keeps the illustration visible until a valid model arrives', async (t) => {
  const { view, pending, online } = await harness(t)
  const home = view()
  home.select('moon')
  pending[0].reject(new Error('offline'))
  await setImmediate()
  pending[1].resolveEmpty('moon')
  await setImmediate()
  assert.equal(home.draw(), undefined)
  online()
  pending[2].resolve('moon')
  await setImmediate()
  assert.equal(home.draw(), 'moon')
  home.close()
})

test('Repeated reconnects do not duplicate pending requests or revive a closed preview', async (t) => {
  const { view, pending, online } = await harness(t)
  const home = view()
  home.select('moon')
  pending[0].reject(new Error('offline'))
  await setImmediate()
  online()
  assert.equal(pending.length, 2)
  pending[1].reject(new Error('offline'))
  await setImmediate()
  online()
  online()
  assert.equal(pending.length, 3)
  pending[2].reject(new Error('offline'))
  await setImmediate()
  pending[3].reject(new Error('offline'))
  await setImmediate()
  home.close()
  online()
  assert.equal(pending.length, 4)
})

test('A second outage can interrupt the first retry even if both responses arrive late', async (t) => {
  const { view, pending, online, offline, paths } = await harness(t)
  const home = view()
  home.select('moon')
  offline()
  online()
  pending[0].reject(new Error('previous link'))
  await setImmediate()
  online()
  assert.equal(pending.length, 2)
  offline()
  online()
  pending[1].reject(new Error('second link'))
  await setImmediate()
  assert.deepEqual(paths(), Array(3).fill('/tree/top-moon.glb'))
  pending[2].resolve('moon')
  await setImmediate()
  assert.equal(home.draw(), 'moon')
  home.close()
})

test('Two canvases share a single topper download. Late results cannot change the active tree', async (t) => {
  const { view, pending, paths } = await harness(t)
  const home = view()
  const preview = view()
  for (const bad of [null, '../gold', 'constructor', ['ice']]) home.select(bad)
  assert.equal(home.socket.w, 0)
  home.select('gold')
  preview.select('gold')
  assert.deepEqual(paths(), ['/tree/top-gold.glb'])
  home.select('ice')
  home.select('community', 'world')
  assert.deepEqual(home.socket.toArray(), [0, seatY, 0, topperHeight('community') * 0.2])
  assert.deepEqual(preview.socket.toArray(), [0, seatY, 0, topperHeight('gold') * 0.2])
  pending[2].resolve('community')
  await setImmediate()
  assert.equal(home.draw(), 'community')
  pending[0].resolve('gold')
  pending[1].reject(new Error('abandoned preview'))
  await setImmediate()
  assert.equal(home.draw(), 'community')
  assert.equal(preview.draw(), 'gold')
  preview.close()
  assert.equal(home.select('gold'), 'gold')
  assert.equal(home.select('community', 'world'), 'community')
  assert.equal(home.select('moon'), undefined)
  home.close()
  pending[3].reject(new Error('closed'))
  await setImmediate()
  assert.deepEqual(paths(), [
    '/tree/top-gold.glb',
    '/tree/top-ice.glb',
    '/tree/top-community.glb',
    '/tree/top-moon.glb',
  ])
})

test('A missing or mismatched single falls back to one legacy file for every selection', async (t) => {
  const { view, pending, paths } = await harness(t)
  const home = view()
  home.select('ruby')
  pending[0].resolve('ice')
  await setImmediate()
  home.select('crown')
  pending[2].reject(new Error('404'))
  await setImmediate()
  pending[1].resolve('ruby', 'crown', 'moon')
  await setImmediate()
  assert.equal(home.draw(), 'crown')
  assert.equal(home.select('ruby'), 'ruby')
  assert.equal(home.select('moon'), 'moon')
  home.close()
  assert.deepEqual(paths(), ['/tree/top-ruby.glb', '/tree/toppers.glb', '/tree/top-crown.glb'])
})

test('Offline visits keep the illustration without a retry loop, then recover on another visit', async (t) => {
  const { view, pending, paths } = await harness(t)
  const home = view()
  home.select('aurora')
  pending[0].reject(new Error('offline'))
  await setImmediate()
  pending[1].reject(new Error('offline'))
  await setImmediate()
  assert.equal(home.select('aurora'), undefined)
  assert.deepEqual(paths(), ['/tree/top-aurora.glb', '/tree/toppers.glb'])
  home.select('aurora', 'guest')
  pending[2].resolve('aurora')
  await setImmediate()
  assert.equal(home.draw(), 'aurora')
  home.close()
})
