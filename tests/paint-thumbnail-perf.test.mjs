import test from 'node:test'
import assert from 'node:assert/strict'
import { PAINT_SIZE } from '../shared/paint.mjs'
import { spinFromSwipe } from '../src/tree/spin.js'
import { surfaceSamples, thumbnail, watchThumbnail } from '../src/tree/surfaceThumbnail.js'

const small = PAINT_SIZE / 2
const art = (id) => '/api/paint/s10000002-6160-4b54-a907-' + String(id).padStart(12, '0') + '.webp'
const image = (id) =>
  Object.assign(new EventTarget(), { currentSrc: art(id), complete: true, naturalWidth: 768 })
const bytes = (height) => 2 * height * height * 4

test('only concurrent copies at the same resolution share successful reads', () => {
  let reads = 0
  const { sample, release } = surfaceSamples((source, height) => ({
    id: ++reads,
    byteLength: bytes(height),
  }))
  const first = image(1)
  const copy = image(1)
  const unrelated = image(2)
  const original = sample(first, small)
  assert.equal(sample(copy, small), original)
  assert.notEqual(sample(unrelated, small), original)
  release(first)
  release(first)
  assert.equal(sample(copy, small), original)
  const full = sample(first, PAINT_SIZE)
  assert.notEqual(full, original)
  assert.equal(sample(copy, small), original)
  assert.equal(sample(copy, PAINT_SIZE), full)
  release(first)
  release(copy)
  assert.notEqual(sample(first, PAINT_SIZE), full)
  first.currentSrc = art(2)
  assert.equal(sample(first, small), sample(unrelated, small))
  assert.equal(reads, 4)
})

test('a ninth moving image cannot evict the previous eight in a loop on a 15 FPS device', (t) => {
  let now = 0
  let reads = 0
  t.mock.method(performance, 'now', () => now)
  const { sample } = surfaceSamples(() => ({ id: ++reads, byteLength: bytes(small) }))
  const items = Array.from({ length: 9 }, (_, i) => image(i))
  for (let frame = 0; frame < 10; frame++) {
    for (const item of items) sample(item, small)
    now += 1000 / 15
  }
  // Only the overflow item bypasses the 2.25 MiB budget.
  assert.equal(reads, 8 + 10)
  now += 150
  assert.equal(sample(items[8], small), sample(items[8], small))
  assert.equal(reads, 19)
})

test('a throw shares one read across copies and reactivates after GL hides both native surfaces', async (t) => {
  const saved = new Map()
  function install(name, value) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
    Object.defineProperty(globalThis, name, { value, configurable: true })
  }
  t.after(() => {
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else delete globalThis[name]
    }
  })

  const observers = new Map()
  let next,
    reads = 0,
    writes = 0
  install(
    'MutationObserver',
    class {
      constructor(update) {
        this.update = update
      }
      observe(target) {
        observers.set((this.target = target), this.update)
      }
      disconnect() {
        observers.delete(this.target)
      }
    },
  )
  install('requestAnimationFrame', (work) => {
    assert.equal(next, undefined)
    next = work
    return 1
  })
  install('cancelAnimationFrame', () => {
    next = undefined
  })
  t.mock.method(performance, 'now', () => 0)
  async function flush() {
    await Promise.resolve()
    const work = next
    next = undefined
    work?.()
  }
  // Count canvas transfers, without rendering, networking or allocating GL.
  const context = {
    drawImage() {},
    clearRect() {},
    getImageData(x, y, w, h) {
      reads++
      return this.createImageData(w, h)
    },
    createImageData(w, h) {
      return { data: new Uint8ClampedArray(w * h * 4) }
    },
    putImageData() {
      writes++
    },
  }
  install('document', { createElement: () => ({ getContext: () => context, remove() {} }) })
  const map = new Uint32Array(112 * 112)
  const load = async () => (img, shape, large, yaw, canvas) =>
    thumbnail(img, shape, large, () => map, yaw, canvas)
  function mount(shape) {
    const hook = {
      dataset: {},
      solid: true,
      hasAttribute: (name) => name === 'data-projected' && hook.solid,
    }
    const host = {
      previousElementSibling: image(3),
      closest: (name) => (name.startsWith('.hanging') ? hook : null),
      append(canvas) {
        this.canvas = canvas
      },
    }
    const leave = watchThumbnail(host, shape, load)
    return { hook, host, leave, update: observers.get(hook) }
  }
  const a = mount('heart'),
    b = mount('star')
  await flush()
  assert.equal(reads, 0)
  const { duration, travel } = spinFromSwipe(1.7, 1.5)
  const shown = new Set()
  for (let elapsed = 0; elapsed < duration + 16; elapsed += 16) {
    const yaw = Math.round(travel * (1 - (1 - Math.min(1, elapsed / duration)) ** 4))
    shown.add(yaw)
    for (const copy of [a, b]) {
      copy.hook.solid = false
      copy.hook.dataset.turn = String(yaw)
      copy.update()
    }
    await flush()
  }
  assert.equal(reads, 1)
  assert.equal(writes, 2 * shown.size)
  a.hook.solid = true
  a.update()
  assert.equal(a.host.canvas.width, 0)
  a.hook.solid = false
  a.update()
  await flush()
  assert.equal(reads, 1)
  b.leave()
  a.hook.solid = true
  a.update()
  a.hook.solid = false
  a.update()
  await flush()
  assert.equal(reads, 2)
  a.leave()
  assert.equal(observers.size, 0)
  assert.equal(next, undefined)
})
