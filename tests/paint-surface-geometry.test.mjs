import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { setImmediate } from 'node:timers/promises'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { ClampToEdgeWrapping, RepeatWrapping, SRGBColorSpace, Vector3 } from 'three'
import { shapes } from '../shared/baubles.mjs'
import { PAINT_SIZE, PAINT_WIDTH, paintUrl } from '../shared/paint.mjs'
import { createDecals, surfaceMaterial } from '../src/tree/decal.js'
import { surfaceGeometry } from '../src/tree/surfaceGeometry.js'
import { paintBitmap, serveTreeImages } from '../src/tree/treeImages.js'

async function readLibrary(name) {
  const bytes = await readFile(new URL('../public/tree/' + name + '.glb', import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
  return (shape) => scene.getObjectByName('Orb_' + shape)
}
const full = await readLibrary('baubles')
const id = '018f9584-d24a-4a2d-b7fd-f71d7d51656c'
const url = paintUrl('paint_s' + id)

// Intersect the actual UV triangles with each row of texel centres. All
// horizontal intervals must tile exactly one full turn without overlap.
function verifyCoverage(uv, height, shape) {
  const rows = Array.from({ length: height }, () => [])
  for (let i = 0; i < uv.count; i += 3) {
    for (let n = 0; n < 3; n++) {
      const j = i + n,
        k = i + ((n + 1) % 3)
      const x0 = uv.getX(j),
        y0 = uv.getY(j) * height,
        x1 = uv.getX(k),
        y1 = uv.getY(k) * height
      const start = Math.ceil(Math.min(y0, y1) - 0.5)
      const end = Math.ceil(Math.max(y0, y1) - 0.5)
      for (let y = start; y < end; y++) {
        const x = x0 + (x1 - x0) * ((y + 0.5 - y0) / (y1 - y0))
        rows[y].push(x)
      }
    }
  }
  for (const [y, row] of rows.entries()) {
    let coverage = 0
    const edges = []
    for (let i = 0; i < row.length; i += 2) {
      const left = Math.min(row[i], row[i + 1]),
        right = Math.max(row[i], row[i + 1])
      if (left === right) continue
      coverage += right - left
      const start = left - Math.floor(left)
      const end = start + (right - left)
      edges.push([start, Math.min(end, 1)])
      if (end > 1) edges.push([0, end - 1])
    }
    assert.ok(Math.abs(coverage - 1) < 1e-8, shape + ' row ' + y + ' covers ' + coverage)
    let previous = 0
    for (const [left, right] of edges.sort((a, b) => a[0] - b[0])) {
      assert.ok(Math.abs(left - previous) < 1e-8, shape + ' gap or overlap in row ' + y)
      previous = right
    }
  }
}
function area(geometry) {
  const { position } = geometry.attributes
  const index = geometry.index?.array
  const point = (i) => new Vector3().fromBufferAttribute(position, index ? index[i] : i)
  let total = 0
  for (let i = 0; i < (index?.length ?? position.count); i += 3) {
    const a = point(i)
    const size =
      point(i + 1)
        .sub(a)
        .cross(point(i + 2).sub(a))
        .length() / 2
    assert.ok(size > 0)
    total += size
  }
  return total
}

test('All three levels of all seven glass meshes wrap continuously, including both poles and concave tips', async () => {
  for (const library of [
    full,
    await readLibrary('baubles-small'),
    await readLibrary('baubles-detail'),
  ]) {
    for (const shape of shapes) {
      const template = library(shape)
      const originals = []
      template.traverse((part) => {
        if (part.material?.name?.startsWith('Glass')) originals.push(part.geometry)
      })
      const [piece, ...rest] = surfaceGeometry(template, shape)
      assert.equal(rest.length, 0)
      assert.equal(piece.index, null)
      const { position, normal, uv } = piece.attributes
      assert.equal(position.count, normal.count)
      assert.equal(position.count, uv.count)
      assert.ok(Math.abs(area(piece) - area(originals[0])) < 1e-6, shape)
      let back = false,
        front = false,
        left = false,
        right = false
      for (let i = 0; i < uv.count; i++) {
        const x = position.getX(i),
          z = position.getZ(i),
          u = uv.getX(i),
          v = uv.getY(i)
        assert.ok(Math.abs(new Vector3().fromBufferAttribute(normal, i).length() - 1) < 1e-5, shape)
        assert.ok(v >= 0 && v <= 1)
        if (i % 3 === 0) {
          const u1 = uv.getX(i + 1),
            u2 = uv.getX(i + 2)
          assert.ok(Math.max(u, u1, u2) - Math.min(u, u1, u2) <= 0.125001, shape)
          assert.ok((u1 - u) * (uv.getY(i + 2) - v) > (u2 - u) * (uv.getY(i + 1) - v), shape)
        }
        if (Math.abs(x) < 0.03 && z > 0.1 && Math.abs(u - 0.5) < 0.05) front = true
        if (Math.abs(x) < 0.03 && z < -0.1 && Math.abs(u - Math.round(u)) < 0.05) back = true
        if (Math.abs(z) < 0.03 && x < -0.1 && Math.abs(u - 0.25) < 0.05) left = true
        if (Math.abs(z) < 0.03 && x > 0.1 && Math.abs(u - 0.75) < 0.05) right = true
      }
      assert.ok(front && back && left && right, shape)
      for (const height of [PAINT_SIZE, 192, 128]) verifyCoverage(uv, height, shape)
      piece.dispose()
      assert.equal(originals[0].attributes.uv, undefined)
    }
  }
})

test('Tree and worker share a 2:1 straight-alpha bitmap. Only the longitude repeats', async (t) => {
  const { Image, createImageBitmap } = globalThis
  const device = Object.getOwnPropertyDescriptor(navigator, 'deviceMemory')
  let closed = 0
  const requests = []
  globalThis.Image = class extends EventTarget {
    naturalWidth = PAINT_WIDTH
    naturalHeight = PAINT_SIZE
    set src(value) {
      this.url = value
      requests.push(this)
    }
    removeAttribute() {
      this.url = null
    }
    finish() {
      this.onload()
      this.dispatchEvent(new Event('load'))
    }
  }
  globalThis.createImageBitmap = async (_, options) => ({
    ...options,
    width: options.resizeWidth,
    height: options.resizeHeight,
    close() {
      closed++
    },
  })
  t.after(() => {
    if (Image) globalThis.Image = Image
    else delete globalThis.Image
    if (createImageBitmap) globalThis.createImageBitmap = createImageBitmap
    else delete globalThis.createImageBitmap
    if (device) Object.defineProperty(navigator, 'deviceMemory', device)
    else delete navigator.deviceMemory
  })
  const editor = surfaceMaterial(null)
  assert.equal(editor.map.wrapS, RepeatWrapping)
  assert.equal(editor.map.wrapT, ClampToEdgeWrapping)
  assert.equal(editor.map.colorSpace, SRGBColorSpace)
  assert.equal(editor.transparent, true)
  editor.map.dispose()
  editor.dispose()
  Object.defineProperty(navigator, 'deviceMemory', { value: 4, configurable: true })
  const decals = createDecals(() => {})
  t.after(() => decals.dispose())
  const a = decals.create(full('heart'), 'heart', url)
  const b = decals.create(full('heart'), 'heart', url)
  const c = decals.create(full('heart'), 'heart', paintUrl('paint_' + id))
  await Promise.resolve()
  assert.equal(requests.length, 2)
  requests.forEach((r) => r.finish())
  await setImmediate()
  const first = a.object.children[0]
  const legacy = c.object.children[0]
  assert.equal(first.geometry, b.object.children[0].geometry)
  assert.equal(first.material, b.object.children[0].material)
  assert.notEqual(first.geometry, legacy.geometry)
  const map = first.material.map
  assert.equal(map.wrapS, RepeatWrapping)
  assert.equal(map.wrapT, ClampToEdgeWrapping)
  assert.equal(map.image.width, 384)
  assert.equal(map.image.height, 192)
  assert.equal(map.image.imageOrientation, 'flipY')
  assert.equal(map.image.premultiplyAlpha, 'none')
  assert.equal(legacy.material.map.wrapS, ClampToEdgeWrapping)
  assert.equal(legacy.material.map.image.width, 192)
  assert.equal(legacy.material.map.image.height, 192)
  assert.ok(first.geometry.attributes.position.array.some((value, i) => i % 3 === 2 && value < -0.1))
  a.dispose()
  assert.equal(closed, 0)
  b.dispose()
  c.dispose()
  assert.equal(closed, 2)

  const worker = new EventTarget()
  const send = Promise.withResolvers()
  worker.postMessage = ({ value }, transfer) => send.resolve({ value, transfer })
  const stop = serveTreeImages(worker)
  t.after(stop)
  Object.defineProperty(navigator, 'deviceMemory', { value: 2, configurable: true })
  const data = { type: 'tree-image', kind: 'print', id: 1, url, anonymous: false }
  worker.dispatchEvent(new MessageEvent('message', { data }))
  await Promise.resolve()
  const request = requests.at(-1)
  assert.equal(request.url, url)
  assert.equal(request.crossOrigin, undefined)
  assert.equal(request.fetchPriority, 'low')
  request.finish()
  const { value, transfer } = await send.promise
  assert.equal(value, transfer[0])
  assert.equal(value.width, 256)
  assert.equal(value.height, 128)
  assert.equal(value.imageOrientation, 'flipY')
  assert.equal(value.premultiplyAlpha, 'none')
  value.close()

  globalThis.createImageBitmap = async (source, options) => {
    if (options.resizeWidth) throw Error('Resizing unavailable')
    return { source, options }
  }
  const original = { naturalWidth: PAINT_WIDTH, naturalHeight: PAINT_SIZE }
  const fallback = await paintBitmap(original, url)
  assert.equal(fallback.source, original)
  assert.equal(fallback.options.imageOrientation, 'flipY')
  assert.equal(fallback.options.premultiplyAlpha, 'none')
})
