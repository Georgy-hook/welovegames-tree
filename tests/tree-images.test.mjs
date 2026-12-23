import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { serveTreeImages, startTreeImages, treeImage, treeModel } from '../src/tree/treeImages.js'
import { BoxGeometry, Mesh, MeshBasicMaterial, SRGBColorSpace } from 'three'
import { createDecals } from '../src/tree/decal.js'
import { createReflections } from '../src/tree/reflections.js'

const worker = new EventTarget()
const scope = new EventTarget()
const send = (target, data) => target.dispatchEvent(new MessageEvent('message', { data }))
scope.postMessage = (data) => send(worker, data)
worker.postMessage = (data, transfer) => {
  if (data.value) assert.deepEqual(transfer, [data.value])
  send(scope, data.value instanceof ArrayBuffer ? structuredClone(data, { transfer }) : data)
}
startTreeImages(scope)

function scene(t) {
  const images = []
  class Photo extends EventTarget {
    naturalWidth = 128
    naturalHeight = 64
    constructor() {
      super()
      images.push(this)
    }
    getAttribute() {
      return this.src
    }
    removeAttribute() {
      delete this.src
    }
    load() {
      this.complete = true
      this.onload()
      this.dispatchEvent(new Event('load'))
    }
  }
  const mocks = {
    Image: Photo,
    createImageBitmap(photo, options) {
      return {
        options,
        width: 128,
        height: 64,
        closed: false,
        close() {
          this.closed = true
        },
      }
    },
  }
  for (const [key, value] of Object.entries(mocks)) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => (saved ? Object.defineProperty(globalThis, key, saved) : delete globalThis[key]))
  }
  const dispose = serveTreeImages(worker)
  t.after(dispose)
  return { images, dispose }
}

test('the bridge preserves upload settings, joins requests and cancels individual prints', async (t) => {
  const { images } = scene(t)
  send(worker, { type: 'resize' })
  const a = treeImage('print', '/art/toy1.webp')
  const b = treeImage('print', '/art/toy1.webp')
  assert.equal(images.length, 1)
  assert.equal(images[0].crossOrigin, undefined)
  a.cancel()
  await assert.rejects(a.promise)
  assert.equal(images[0].src, '/art/toy1.webp')
  images[0].load()
  assert.deepEqual((await b.promise).options, {
    imageOrientation: 'flipY',
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  })
  for (const [kind, path, flip, alpha, cors] of [
    ['pine', '/pine.webp', 'flipY', 'premultiply', undefined],
    ['wrap', '/tree/wrap/1.webp', 'from-image', 'none', 'anonymous'],
    ['print', '/art/mixed.webp', 'flipY', 'none', 'anonymous'],
    ['print', 'https://example.test/a', 'flipY', 'none', 'anonymous'],
  ]) {
    const request = treeImage(kind, path, kind === 'print')
    const photo = images.at(-1)
    if (path.startsWith('https:')) {
      assert.equal(photo.src, undefined)
      await Promise.resolve()
      assert.equal(photo.fetchPriority, 'low')
    }
    assert.equal(photo.src, path)
    assert.equal(photo.crossOrigin, cors)
    photo.load()
    const { options } = await request.promise
    assert.deepEqual(options, {
      imageOrientation: flip,
      premultiplyAlpha: alpha,
      colorSpaceConversion: 'none',
    })
  }
})

test('a late panorama is closed after rotation and a retired view starts no more images', async (t) => {
  const { images, dispose } = scene(t)
  const portrait = { matches: false }
  const reflections = createReflections(() => {}, portrait)
  const resizing = Promise.withResolvers()
  let closed = 0
  const mock = t.mock.method(globalThis, 'createImageBitmap', () => resizing.promise)
  const wide = reflections.select(false)
  images[0].load()
  await Promise.resolve()
  assert.equal(mock.mock.calls[0].arguments[1].resizeWidth, 256)
  portrait.matches = true
  const narrow = reflections.select(false)
  assert.equal(images[1].src, '/hud/night.webp')
  resizing.resolve({
    close() {
      closed++
    },
  })
  await wide
  await setImmediate()
  assert.equal(closed, 1)
  reflections.dispose()
  await narrow
  assert.equal(images[1].src, undefined)
  dispose()
  send(worker, { type: 'tree-image', id: 101, kind: 'print', url: '/art/old.webp' })
  assert.equal(images.length, 2)
})

test('only tree models pass through the bridge and simultaneous parses receive intact buffers', async (t) => {
  const { dispose } = scene(t)
  const loader = { parseAsync: (buffer, root) => [new Uint8Array(buffer)[0], root] }
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response(Uint8Array.of(42)))
  await assert.rejects(treeModel(loader, '/tree/../other.glb'))
  send(worker, { type: 'tree-image', id: 102, kind: 'model', url: '/other.glb' })
  assert.equal(mock.mock.callCount(), 0)
  const model = () => treeModel(loader, '/tree/baubles-small.glb')
  const both = await Promise.all([model(), model()])
  assert.equal(mock.mock.callCount(), 1)
  assert.deepEqual(both, [
    [42, '/tree/'],
    [42, '/tree/'],
  ])
  send(worker, { type: 'tree-image', id: 103, kind: 'model', url: '/tree/presents.glb' })
  dispose()
  assert.equal(mock.mock.calls.at(-1).arguments[1].signal.aborted, true)
})

test('a shared decal uses a single straight-alpha bitmap until its final ornament leaves', async (t) => {
  const { images } = scene(t)
  const glass = new Mesh(new BoxGeometry(1, 1, 0.4), new MeshBasicMaterial({ name: 'Glass' }))
  glass.geometry.translate(0, -0.59, 0)
  const decals = createDecals(() => {})
  const add = () => decals.create(glass, 'classic', '/art/snow.webp', 'https://example.test/other')
  const a = add(),
    b = add()
  assert.equal(images.length, 1)
  assert.equal(images[0].crossOrigin, 'anonymous')
  images[0].load()
  await setImmediate()
  const { map } = a.object.children[0].material
  assert.equal(map.colorSpace, SRGBColorSpace)
  assert.equal(map.image.options.premultiplyAlpha, 'none')
  assert.equal(b.object.children[0].material.map, map)
  a.dispose()
  assert.equal(map.image.closed, false)
  decals.dispose()
  assert.equal(map.image.closed, true)
  glass.geometry.dispose()
  glass.material.dispose()
})
