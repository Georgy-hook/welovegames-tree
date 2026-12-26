import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PAINT_WIDTH as width, PAINT_SIZE as height } from '../shared/paint.mjs'
import { surfaceDraft } from '../src/paint/surfaceDraft.js'
import { glassStroke } from '../src/paint/surfaceBrush.js'
import { glassControls } from '../src/tree/glassControls.js'

test('one wrapped stroke flushes only touched strips and preserves the exact undo frame', () => {
  // A sparse index of two adjacent samples either side of the wrap seam.
  const xyz = new Float32Array(width * 3)
  const heads = new Int32Array(24 ** 3).fill(-1)
  const next = new Int32Array(width).fill(-1)
  heads[12 + 24 * (23 + 24 * 12)] = 0
  next[0] = width - 1
  const index = { xyz, heads, next }
  const bytes = new Uint8ClampedArray(width * height * 4)
  const scratch = {}
  const patches = []
  let reads = 0,
    allocations = 0,
    notifications = 0
  const ctx = {
    clearRect() {
      bytes.fill(0)
    },
    createImageData() {
      allocations++
      return { data: new Uint8ClampedArray(bytes.length) }
    },
    getImageData() {
      reads++
      return { data: bytes.slice() }
    },
    putImageData({ data }, dx, dy, x = 0, y = 0, w = width, h = height) {
      patches.push([x, y, w, h])
      for (let row = y; row < y + h; row++) {
        const start = 4 * (row * width + x)
        bytes.set(data.subarray(start, start + 4 * w), start)
      }
    },
  }
  const canvas = { getContext: () => ctx, toDataURL: () => 'data:image/png;base64,token' }
  const draft = surfaceDraft(
    canvas,
    null,
    () => {},
    () => notifications++,
  )
  function stroke(erase) {
    assert.ok(draft.begin())
    const point = { x: 0, y: 0, z: 0, radius: 0.01 }
    const brush = glassStroke(index, ctx, '#19cbde', erase, draft.base, scratch)
    brush.line(point, point)
    assert.ok(brush.flush())
    assert.equal(brush.flush(), false)
    assert.equal(draft.base.data[3], erase ? 255 : 0)
    assert.ok(draft.commit({ refreshed: true }))
  }
  stroke(false)
  const first = bytes.slice()
  assert.equal(first[3], 255)
  assert.equal(first[width * 4 - 1], 255)
  const regions = [
    [0, 0, 1, 1],
    [width - 1, 0, 1, 1],
  ]
  assert.deepEqual(patches, regions)
  stroke(true)
  assert.deepEqual(patches, [...regions, ...regions])
  assert.equal(bytes.some(Boolean), false)
  assert.equal(allocations, 1)
  assert.equal(reads, 3)
  assert.equal(notifications, 1)
  assert.ok(draft.undo())
  assert.deepEqual(bytes, first)
  assert.ok(draft.redo())
  assert.equal(bytes.some(Boolean), false)
  assert.equal(notifications, 3)
  draft.dispose()
})

test('coalesce uploads without dropping a tap, pointerup or a point before pagehide', (t) => {
  const handlers = new Map()
  const capture = new Set()
  const frames = new Map()
  let id = 0
  const canvas = {
    addEventListener(name, fn) {
      handlers.set(name, fn)
    },
    removeEventListener(name) {
      handlers.delete(name)
    },
    dataset: {},
    focus() {},
    closest: (selector) => (selector === '.paint-stage' ? canvas : null),
    getBoundingClientRect: () => ({ width: 200, height: 200, left: 0, top: 0 }),
    setPointerCapture: (n) => capture.add(n),
    hasPointerCapture: (n) => capture.has(n),
    releasePointerCapture: (n) => capture.delete(n),
  }
  const globals = {
    document: canvas,
    window: canvas,
    requestAnimationFrame(fn) {
      frames.set(++id, fn)
      return id
    },
    cancelAnimationFrame(n) {
      frames.delete(n)
    },
  }
  for (const [key, value] of Object.entries(globals)) {
    const old = globalThis[key]
    globalThis[key] = value
    t.after(() => {
      if (old === undefined) delete globalThis[key]
      else globalThis[key] = old
    })
  }
  const displayed = []
  let latest,
    commits = 0
  const sample = (point) => {
    latest = point.x
  }
  const flush = () => {
    if (latest != null) displayed.push(latest)
    latest = null
  }
  const brush = {
    disabled: () => false,
    turning: () => false,
    start(p) {
      sample(p)
      return true
    },
    sample,
    flush,
    commit() {
      flush()
      commits++
    },
  }
  const control = glassControls(
    canvas,
    { hit: (x, y) => ({ x, y }), turn() {}, angle: { yaw: 0, pitch: 0 } },
    brush,
  )
  const send = (type, x, n = 1) =>
    handlers.get(type)({
      type,
      target: canvas,
      clientX: x,
      clientY: 100,
      pointerId: n,
      pointerType: n === 1 ? 'mouse' : 'touch',
      button: 0,
      isPrimary: n < 3,
      preventDefault() {},
    })
  send('pointerdown', 100)
  send('pointerup', 100)
  assert.equal(frames.size, 0)
  assert.deepEqual(displayed, [0.5])
  send('pointerdown', 100)
  send('pointermove', 108)
  send('pointermove', 120)
  assert.equal(frames.size, 1)
  for (const [key, fn] of frames) {
    frames.delete(key)
    fn(10)
  }
  send('pointermove', 125)
  send('pointerup', 130)
  assert.equal(frames.size, 0)
  send('pointerdown', 150, 2)
  send('pointerdown', 120, 3)
  send('pointermove', 120, 2)
  send('pointerup', 120, 2)
  send('pointerup', 125, 3)
  assert.equal(commits, 2)
  send('pointerdown', 150, 2)
  send('pointerup', 150, 2)
  send('pointerdown', 100)
  send('pointermove', 140)
  handlers.get('pagehide')()
  assert.deepEqual(displayed, [0.5, 0.6, 0.65, 0.75, 0.7])
  assert.equal(commits, 4)
  assert.equal(capture.size, 0)
  control.dispose()
  assert.equal(frames.size, 0)
  assert.equal(handlers.size, 0)
})
