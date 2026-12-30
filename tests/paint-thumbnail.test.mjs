import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Float32BufferAttribute } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { shapes } from '../shared/baubles.mjs'
import { frontProjection, projectionTables, watchThumbnail } from '../src/tree/surfaceThumbnail.js'

// Two triangles with a shared edge. Tests inspect source texture addresses,
// never a generated picture or a browser surface.
function plane(depth, left = 0.25, right = 0.75) {
  const points = [0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0]
  const position = []
  const uv = []
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i]
    const y = points[i + 1]
    position.push(x - 0.5, -y, depth)
    uv.push(x ? right : left, 1 - y)
  }
  return {
    attributes: {
      position: new Float32BufferAttribute(position, 3),
      uv: new Float32BufferAttribute(uv, 2),
    },
  }
}

test('front addresses run top to bottom and left to right with no gaps on shared triangle edges', () => {
  const map = frontProjection([plane(0.5)], 8, 8)
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) assert.equal(map[y * 8 + x], 1 + y * 16 + 4 + x)
  }
})

test('the nearest glass wins regardless of mesh order and a transparent front never reveals the rear', () => {
  const front = plane(0.5)
  const seam = plane(0.25, -0.25, 0.25)
  const back = plane(-0.15, 0.75, 1.25)
  const expected = frontProjection([front], 8, 8)
  assert.deepEqual(frontProjection([back, seam, front], 8, 8), expected)
  assert.deepEqual(frontProjection([front, seam, back], 8, 8), expected)
  assert.ok(frontProjection([back], 8, 8).every((p) => p === 0))
  assert.deepEqual(Array.from(frontProjection([seam], 8, 8).slice(0, 8)), [13, 14, 15, 16, 1, 2, 3, 4])
})

test('only visible fallbacks turn, coalescing live updates and keeping the same canvas', async (t) => {
  const queue = new Map()
  t.mock.method(globalThis, 'setTimeout', (callback) => {
    queue.set(callback, true)
    return callback
  })
  t.mock.method(globalThis, 'clearTimeout', (handle) => queue.delete(handle))
  const initial = new Map()
  function install(name, value) {
    initial.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
    Object.defineProperty(globalThis, name, { value, configurable: true })
  }
  t.after(() => {
    for (const [name, descriptor] of initial) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else delete globalThis[name]
    }
  })
  let update, intersect, nextFrame
  install('WebGL2RenderingContext', class {})
  install('requestAnimationFrame', (work) => {
    assert.equal(nextFrame, undefined)
    nextFrame = work
    return 1
  })
  install('cancelAnimationFrame', () => {
    nextFrame = undefined
  })
  function flush() {
    const work = nextFrame
    nextFrame = undefined
    work()
  }
  install(
    'IntersectionObserver',
    class {
      constructor(notify) {
        intersect = (target, isIntersecting) =>
          notify([{ target, isIntersecting, boundingClientRect: { width: 52 } }])
      }
      observe() {}
      unobserve() {}
    },
  )
  install(
    'MutationObserver',
    class {
      constructor(notify) {
        update = notify
      }
      observe(node, options) {
        assert.ok(options.attributeFilter.includes('data-turn'))
      }
      disconnect() {
        update = null
      }
    },
  )
  const image = Object.assign(new EventTarget(), { complete: true, naturalWidth: 768 })
  for (const preview of [true, false]) {
    let active
    const turns = []
    const canvas = {
      width: 112,
      remove: () => {
        active = null
      },
    }
    const load = async () => (source, shape, large, yaw, previous) => {
      assert.equal(source, image)
      assert.equal(shape, 'heart')
      assert.equal(large, preview)
      assert.equal(previous, active)
      turns.push(yaw)
      return canvas
    }
    const attributes = new Set(['data-solid', 'data-projected'])
    const parent = { dataset: { render: '3d' }, hasAttribute: (name) => attributes.has(name) }
    const selector = preview ? '[data-paint-preview]' : '.hanging, .fir-sample'
    const host = {
      previousElementSibling: image,
      closest: (name) => (name === selector ? parent : null),
      append(node) {
        assert.ok(!active)
        active = node
      },
    }
    const leave = watchThumbnail(host, 'heart', load)
    intersect(host, true)
    assert.equal(queue.size, 0)
    parent.dataset.render = 'art'
    attributes.delete('data-projected')
    update()
    image.dispatchEvent(new Event('load'))
    assert.equal(queue.size, 1)
    intersect(host, false)
    assert.equal(queue.size, 0)
    intersect(host, true)
    assert.equal(queue.size, 1)
    parent.dataset.render = '3d'
    attributes.add('data-projected')
    update()
    assert.equal(queue.size, 0)
    parent.dataset.render = 'art'
    attributes.clear()
    update()
    assert.equal(queue.size, 1)
    const [start] = queue.keys()
    queue.clear()
    start()
    await Promise.resolve()
    flush()
    assert.deepEqual(turns, [0])
    assert.equal(active, canvas)
    if (!preview) {
      for (const angle of [1, 359, 22, 89, 90]) {
        parent.dataset.turn = String(angle)
        update()
      }
      flush()
      assert.deepEqual(turns, [0, 90])
      delete parent.dataset.turn
      update()
      flush()
      assert.deepEqual(turns, [0, 90, 0])
      parent.dataset.turn = '180'
      update()
      assert.ok(nextFrame)
    }
    parent.dataset.render = '3d'
    attributes.add('data-projected')
    update()
    assert.equal(nextFrame, undefined)
    assert.equal(active, null)
    assert.equal(canvas.width, 0)
    leave()
    image.dispatchEvent(new Event('load'))
    intersect(host, true)
    assert.equal(update, null)
    assert.equal(queue.size, 0)
  }
})

test('positive yaw shows the left, the back seam, then the right on all supplied glass shapes', async () => {
  const { surfaceGeometry } = await import('../src/tree/surfaceGeometry.js')
  const bytes = await readFile(new URL('../public/tree/baubles.glb', import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
  let builds = 0
  const project = projectionTables((shape) => {
    builds++
    return surfaceGeometry(scene.getObjectByName('Orb_' + shape), shape)
  })
  for (const shape of shapes) {
    const view = (angle) => project(shape, 112, 192, angle)
    const center = (angle) => ((view(angle)[66 * 112 + 56] - 1) % 384) / 384
    const front = view(0)
    const snapshot = front.slice()
    assert.ok(Math.abs(center(0) - 0.5) < 0.02, shape)
    assert.ok(Math.abs(center(90) - 0.25) < 0.02, shape)
    assert.ok(view(180)[66 * 112 + 56], shape)
    assert.ok(center(180) < 0.02 || center(180) > 0.98, shape)
    assert.ok(Math.abs(center(270) - 0.75) < 0.02, shape)
    assert.deepEqual(view(-90).slice(), view(270), shape)
    assert.equal(view(360), front)
    assert.equal(view('invalid'), front)
    assert.deepEqual(front, snapshot)
  }
  // The working array is recycled even across shapes, never returned as
  // the resting view or retained once per degree.
  const rotating = project('round', 112, 192, 1)
  const count = (map) => map.reduce((n, pixel) => n + (pixel > 0), 0)
  const roundArea = count(rotating)
  for (let angle = 1; angle < 360; angle++) {
    const side = project('classic', 112, 192, angle)
    assert.equal(side, rotating)
    assert.ok(Math.abs(count(side) / roundArea - 1) < 0.02, 'classic at ' + angle)
  }
  assert.ok(count(project('round', 112, 192, 90)) > roundArea * 0.98)
  assert.equal(builds, shapes.length)
})

test('all seven shipped forms preserve the front hemisphere, poles and orientation at both sizes', async () => {
  const { surfaceGeometry } = await import('../src/tree/surfaceGeometry.js')
  const bytes = await readFile(new URL('../public/tree/baubles.glb', import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
  for (const shape of shapes) {
    const pieces = surfaceGeometry(scene.getObjectByName('Orb_' + shape), shape)
    for (const [side, height] of [
      [112, 192],
      [288, 384],
    ]) {
      const map = frontProjection(pieces, side, height)
      const width = 2 * height
      const sample = (x, y) => map[Math.floor(y * side) * side + Math.floor(x * side)] - 1
      const u = (x) => (sample(x, 0.59) % width) / width
      const v = (y) => 1 - Math.floor(sample(0.5, y) / width) / height
      assert.equal(map[0], 0, shape)
      let first = height
      let last = 0
      let covered = 0
      for (const address of map) {
        if (!address) continue
        covered++
        const row = Math.floor((address - 1) / width)
        const column = ((address - 1) % width) / width
        assert.ok(column >= 0.23 && column <= 0.77, shape)
        first = Math.min(row, first)
        last = Math.max(row, last)
      }
      assert.ok(covered > map.length * 0.32, shape)
      assert.ok(first < 0.05 * height && last > 0.95 * height && last < height, shape)
      assert.ok(Math.abs(u(0.5) - 0.5) < 0.02, shape)
      assert.ok(u(0.36) < u(0.5) && u(0.64) > u(0.5), shape)
      assert.ok(v(0.44) > v(0.59) && v(0.59) > v(0.72), shape)
    }
    for (const piece of pieces) piece.dispose()
  }
})
