import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { setImmediate } from 'node:timers/promises'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { SRGBColorSpace } from 'three'
import { shapes } from '../shared/baubles.mjs'
import { paintEntry, PAINT_SIZE } from '../shared/paint.mjs'
import { createDecals, decalFrame, projectPrint } from '../src/tree/decal.js'
import { glassLayer } from '../src/tree/glassLayer.js'
import { motif } from '../src/tree/mounts.js'
import { serveTreeImages } from '../src/tree/treeImages.js'

async function readLibrary(name) {
  const bytes = await readFile(new URL('../public/tree/' + name + '.glb', import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
  return (shape) => scene.getObjectByName('Orb_' + shape)
}
const full = await readLibrary('baubles')
const painted = (i = 1) =>
  paintEntry('paint_018f9584-d24a-4a2d-b7fd-' + i.toString(16).padStart(12, '0'), (ru) => ru)

test('Every corner of a painting fits both Blender meshes and keeps the editor orientation', async () => {
  for (const template of [full, await readLibrary('baubles-small')]) {
    for (const shape of shapes) {
      const { size, y } = decalFrame(shape, true)
      let area = 0
      for (const patch of projectPrint(template(shape), shape, 1, true)) {
        const { position, uv } = patch.attributes
        for (let j = 0; j < position.count; j++) {
          assert.ok(position.getZ(j) > 0, shape)
          assert.ok(Math.abs((uv.getX(j) - 0.5) * size - position.getX(j)) < 1e-5, shape)
          assert.ok(Math.abs((uv.getY(j) - 0.5) * size + y - position.getY(j)) < 1e-5, shape)
        }
        // Unlike a catalogue emote, an artist can paint right to every edge.
        for (let j = 0; j < uv.count; j += 3) {
          const x = uv.getX(j),
            v = uv.getY(j)
          area +=
            ((uv.getX(j + 1) - x) * (uv.getY(j + 2) - v) - (uv.getY(j + 1) - v) * (uv.getX(j + 2) - x)) /
            2
        }
        patch.dispose()
      }
      assert.ok(Math.abs(area - 1) < 1e-5, shape + ' ' + area)
    }
  }
})

function images(t, decode) {
  const requests = []
  const { Image, createImageBitmap } = globalThis
  globalThis.createImageBitmap = decode
  globalThis.Image = class extends EventTarget {
    naturalWidth = PAINT_SIZE
    naturalHeight = PAINT_SIZE
    complete = false
    set src(url) {
      this.url = url
      this.complete = false
      requests.push(this)
    }
    getAttribute(name) {
      if (name === 'src') return this.url
    }
    removeAttribute(name) {
      if (name === 'src') this.url = null
    }
    finish(event = 'load') {
      this.complete = true
      this['on' + event]?.()
      this.dispatchEvent(new Event(event))
    }
  }
  t.after(() => {
    if (Image) globalThis.Image = Image
    else delete globalThis.Image
    if (createImageBitmap) globalThis.createImageBitmap = createImageBitmap
    else delete globalThis.createImageBitmap
  })
  return requests
}

test('Delayed or failed ink leaves the glass mounted, with one texture after reconnect or moving', async (t) => {
  let closed = 0
  const requests = images(t, async (_, options) => ({
    ...options,
    width: options.resizeWidth,
    height: options.resizeHeight,
    close() {
      closed++
    },
  }))
  const dirty = []
  const decals = createDecals((remote) => dirty.push(remote))
  t.after(() => decals.dispose())
  const url = motif(painted())
  const style = new Map()
  const button = {
    dataset: {},
    firstElementChild: { dataset: { src: url } },
    style: { setProperty: (name, value) => style.set(name, value) },
    toggleAttribute(name, value) {
      this[name] = value
    },
  }
  const layer = glassLayer({})
  layer.show(button, 'round')
  const toy = decals.create(full('round'), 'round', url)
  await Promise.resolve()
  assert.equal(requests.length, 1)
  assert.equal(requests[0].url, url)
  assert.equal(requests[0].fetchPriority, 'low')
  assert.equal(requests[0].crossOrigin, undefined)
  requests[0].finish('error')
  layer.project(button, toy.object.visible)
  assert.equal(button.dataset.solid, 'round')
  assert.equal(button['data-projected'], false)
  assert.equal(style.get('--print-size'), decalFrame('round', true).size * 100 + '%')
  // Native fallback mounts on the same button after the shared tree deadline.
  button.firstElementChild = { hasAttribute: (name) => name === 'data-painted' }
  layer.show(button, 'round')
  decals.reconnect()
  const drag = decals.create(full('drop'), 'drop', url)
  await Promise.resolve()
  assert.equal(requests.length, 2)
  requests[1].finish()
  await setImmediate()
  layer.project(button, toy.object.visible)
  assert.equal(button['data-projected'], true)
  assert.deepEqual(dirty, [true, true])
  const { map } = toy.object.children[0].material
  assert.equal(map, drag.object.children[0].material.map)
  assert.equal(map.colorSpace, SRGBColorSpace)
  assert.equal(map.image.imageOrientation, 'flipY')
  assert.equal(map.image.premultiplyAlpha, 'none')
  assert.equal(map.image.width, 192)
  assert.equal(map.image.height, 192)
  toy.dispose()
  assert.equal(closed, 0)
  drag.dispose()
  assert.equal(closed, 1)
  button.firstElementChild = {}
  layer.show(button, 'round')
  assert.equal(style.get('--print-size'), decalFrame('round').size * 100 + '%')
})

test('Switching trees during a decode closes the late bitmap and never wakes the new tree', async (t) => {
  const decode = Promise.withResolvers()
  const requests = images(t, () => decode.promise)
  let dirty = 0,
    closed = 0
  const decals = createDecals(() => dirty++)
  const toy = decals.create(full('star'), 'star', motif(painted()))
  await Promise.resolve()
  requests[0].finish()
  decals.dispose()
  decode.resolve({
    close() {
      closed++
    },
  })
  await setImmediate()
  assert.equal(closed, 1)
  assert.equal(dirty, 0)
  assert.equal(toy.object.visible, false)
})

test('Unresizable artwork still uses its native decoder when bitmap conversion is unsupported', async (t) => {
  const requests = images(t, async () => {
    throw Error('Unsupported')
  })
  const decals = createDecals(() => {})
  t.after(() => decals.dispose())
  const standard = decals.create(full('round'), 'round', '/art/toy1.webp')
  const paintedToy = decals.create(full('round'), 'round', motif(painted()))
  await Promise.resolve()
  for (const image of requests) image.finish()
  await setImmediate()
  const [ink] = paintedToy.object.children
  assert.ok(paintedToy.object.visible)
  assert.equal(ink.material.map.image, requests[1])
  assert.notEqual(ink.geometry, standard.object.children[0].geometry)
})

test('150 different workshop prints respect the six slots in worker mode and retire on navigation', async (t) => {
  const requests = images(t, async (_, options) => options)
  const worker = new EventTarget()
  const delivered = []
  worker.postMessage = (data, transfer) => delivered.push({ data, transfer })
  const stop = serveTreeImages(worker)
  t.after(stop)
  for (let id = 1; id <= 150; id++) {
    const data = { type: 'tree-image', kind: 'print', id, url: motif(painted(id)), anonymous: false }
    worker.dispatchEvent(new MessageEvent('message', { data }))
  }
  await setImmediate()
  assert.equal(requests.length, 6)
  assert.ok(requests.every((r) => !r.crossOrigin && r.fetchPriority === 'low'))
  requests[0].finish()
  await setImmediate()
  assert.equal(requests.length, 7)
  assert.equal(delivered.length, 1)
  const [{ data, transfer }] = delivered
  assert.equal(data.id, 1)
  assert.equal(data.value, transfer[0])
  assert.equal(data.value.resizeWidth, 192)
  assert.equal(data.value.imageOrientation, 'flipY')
  stop()
  await setImmediate()
  assert.equal(requests.length, 7)
  assert.ok(requests.every((r) => !r.url))
})
