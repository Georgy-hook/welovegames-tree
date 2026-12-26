import test from 'node:test'
import assert from 'node:assert/strict'
import { connectFirWorker, runFirWorker, packFittings, unpackFittings } from '../src/tree/offscreen.js'

const world = { treeKey: 'world', height: 3110, species: 'fir' }
const first = { id: 'one', author: 'Helen', x: 0.41, y: 0.26, placedHeight: 110 }
const second = { id: 'two', author: 'Max', x: 0.57, y: 0.71, placedHeight: 220 }
const points = [
  { x: 0.38, y: 0.56 },
  { x: 0.59, y: 0.79 },
]

function room(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const root = Object.assign(new EventTarget(), {
    dataset: {},
    querySelector: () => null,
    querySelectorAll: () => [],
    removeAttribute: (name) => {
      if (name === 'data-rocking') delete root.dataset.rocking
    },
  })
  const canvas = {
    dataset: {},
    clientHeight: 700,
    closest: () => root,
    transferControlToOffscreen: () => ({}),
  }
  const sent = [],
    captures = [],
    events = []
  let worker
  class Worker extends EventTarget {
    constructor() {
      super()
      worker = this
    }
    postMessage(data) {
      sent.push(structuredClone(data))
    }
    terminate() {
      events.push('terminated')
    }
  }
  class Observer {
    observe() {}
    disconnect() {}
  }
  const matchMedia = () => Object.assign(new EventTarget(), { matches: false })
  const document = Object.assign(new EventTarget(), { hidden: false, documentElement: { dataset: {} } })
  const globals = {
    Worker,
    ResizeObserver: Observer,
    MutationObserver: Observer,
    devicePixelRatio: 2,
    matchMedia,
    document,
    window: Object.assign(new EventTarget(), { matchMedia }),
  }
  for (const [key, value] of Object.entries(globals)) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => (saved ? Object.defineProperty(globalThis, key, saved) : delete globalThis[key]))
  }
  const view = connectFirWorker(
    '/worker.js',
    canvas,
    () => events.push('fallback'),
    () => events.push('ready'),
    (result) => captures.push(result),
    () => events.push('presents'),
  )
  t.after(view.dispose)
  function render(items, model = world) {
    view.render(42, model, true, false, 'green', null, items)
    const { revision, batch, anchors } = sent.at(-1)
    return { revision, batch, anchors }
  }
  function message(type, fields) {
    worker.dispatchEvent(new MessageEvent('message', { data: { type, ...fields } }))
  }
  function visible(value) {
    document.hidden = !value
    document.dispatchEvent(new Event('visibilitychange'))
  }
  return {
    view,
    canvas,
    root,
    events,
    captures,
    sent,
    render,
    message,
    visible,
    tick: (ms) => t.mock.timers.tick(ms),
  }
}

test('worker hooks retain author identity across unplaced inventory and out-of-order results', (t) => {
  const { render, message, captures, events, tick } = room(t)
  const old = render([first, second])
  const items = [second, { id: 'stored', x: null }, first, { id: 'legacy' }]
  const latest = render(items)
  const model = { ...world, height: 3200 }
  const current = render(items, model)
  assert.deepEqual(
    latest.anchors,
    [second, first].map(({ x, y, placedHeight }) => ({ x, y, placedHeight })),
  )
  assert.equal(current.anchors, undefined)
  assert.equal(current.batch, latest.batch)
  assert.notEqual(current.revision, latest.revision)
  message('surface', { ...current, batch: old.batch, points })
  message('surface', { ...latest, points })
  message('surface', { ...latest, points: null })
  assert.deepEqual(captures, [])
  message('surface', { ...current, points, diameter: 3 })
  tick(2200)
  assert.equal(captures.length, 1)
  const result = captures[0]
  assert.equal(result.model, model)
  assert.equal(result.layout.diameter, 3)
  assert.deepEqual(
    result.layout.positions.map((p) => p.point),
    points,
  )
  assert.equal(result.layout.positions[0].item, second)
  assert.equal(result.layout.positions[1].item, first)
  assert.deepEqual(events, [])
})

test('a growth refit reuses the native button order until a new gift arrives', (t) => {
  const { render, message, captures } = room(t)
  const items = [first, second]
  const before = render(items)
  message('surface', { ...before, points })
  const after = render(items, { ...world, height: 3300 })
  message('surface', { ...after, points: [...points].reverse() })
  const next = render([second], { ...world, height: 3300 })
  message('surface', { ...next, points: [points[1]] })
  const [a, b, c] = captures.map((sample) => sample.layout)
  assert.equal(a.hanging, b.hanging)
  assert.notEqual(a.positions, b.positions)
  assert.deepEqual(b.hanging, items)
  assert.deepEqual(c.hanging, [second])
  assert.notEqual(b.hanging, c.hanging)
})

test('missing depth releases a newer batch of the same model without a second timeout', (t) => {
  const { render, message, captures, tick } = room(t)
  const before = render([first])
  const latest = render([first, second])
  message('surface', { ...before, points: null })
  assert.deepEqual(captures, [null])
  tick(2200)
  assert.deepEqual(captures, [null])
  message('surface', { ...latest, points })
  assert.equal(captures[1].layout.positions.length, 2)
})

test('the first pending layout sets a fixed 2200 ms deadline even as contributions continue', (t) => {
  const { render, tick, captures, events, message } = room(t)
  message('ready')
  render([first])
  tick(1700)
  const latest = render([first, second], { ...world, height: 3300 })
  tick(499)
  assert.deepEqual(captures, [])
  tick(1)
  assert.deepEqual(captures, [null])
  message('surface', { ...latest, points })
  tick(20000)
  assert.equal(captures.length, 2)
  assert.equal(captures[1].layout.positions[1].item, second)
  assert.deepEqual(events, ['ready'])
})

test('a hidden tab does not exhaust startup time and a stalled foreground boot falls back once', (t) => {
  const { visible, tick, events, message, canvas } = room(t)
  tick(15000)
  visible(false)
  tick(30000)
  visible(true)
  tick(19999)
  assert.deepEqual(events, [])
  tick(1)
  message('ready')
  message('error')
  assert.deepEqual(events, ['terminated', 'fallback'])
  assert.equal(canvas.dataset.worker, undefined)
})

test('switching trees releases a rocking gift and ignores retired events, replies and timers', (t) => {
  const { render, root, view, tick, message, captures, events, sent } = room(t)
  const pending = render([first, second])
  const cue = new AbortController()
  root.dispatchEvent(new CustomEvent('fir-cue', { detail: { signal: cue.signal, kind: 'spark' } }))
  root.dispatchEvent(new CustomEvent('fir-present', { detail: { index: 2, direction: -1 } }))
  assert.equal(sent.at(-1).type, 'gift')
  assert.equal(root.dataset.rocking, '')
  const count = sent.length
  view.dispose()
  view.dispose()
  assert.equal(root.dataset.rocking, undefined)
  cue.abort()
  root.dispatchEvent(new CustomEvent('fir-present', { detail: { index: 3 } }))
  message('surface', { ...pending, points })
  message('presents', { value: true })
  message('ready')
  tick(30000)
  assert.equal(sent.length, count)
  assert.equal(root.dataset.rocking, undefined)
  assert.deepEqual(events, ['terminated'])
  assert.deepEqual(captures, [])
})

test('a truncated layout falls back before assigning a hook to the wrong author', (t) => {
  const { render, message, captures, events } = room(t)
  const current = render([first, second])
  message('surface', { ...current, points: points.slice(1) })
  assert.deepEqual(captures, [])
  assert.deepEqual(events, ['terminated', 'fallback'])
})

test('unavailable or lost worker WebGL retires queued updates and sends exactly one fallback', () => {
  for (const reason of ['no raf', 'no context', 'blocked', 'constructor', 'lost']) {
    const events = []
    const scope = Object.assign(new EventTarget(), {
      requestAnimationFrame: reason === 'no raf' ? undefined : () => {},
      postMessage: ({ type }) => events.push(type),
      close: () => events.push('closed'),
    })
    const canvas = Object.assign(new EventTarget(), {
      getContext() {
        if (reason === 'blocked') throw new Error('disabled')
        return reason === 'no context' ? null : {}
      },
    })
    let lateReady
    runFirWorker((_canvas, _gl, _fail, ready) => {
      if (reason === 'constructor') throw new Error('context rejected')
      lateReady = ready
      return {
        decorate: () => events.push('decorate'),
        render: () => events.push('render'),
      }
    }, scope)
    const message = (type) =>
      scope.dispatchEvent(new MessageEvent('message', { data: { type, canvas } }))
    message('init')
    if (reason === 'lost') {
      assert.deepEqual(events, [])
      canvas.dispatchEvent(new Event('webglcontextlost'))
    }
    message('decorate')
    message('render')
    canvas.dispatchEvent(new Event('webglcontextlost'))
    lateReady?.()
    assert.deepEqual(events, ['error', 'closed'], reason)
  }
})

test('the window forwards connectivity to active tree downloads only for the current visit', (t) => {
  const { sent, view } = room(t)
  const messages = sent.length
  window.dispatchEvent(new Event('offline'))
  window.dispatchEvent(new Event('online'))
  view.dispose()
  window.dispatchEvent(new Event('online'))
  assert.deepEqual(sent.slice(messages), [{ type: 'offline' }, { type: 'online' }])
})

test('the renderer uses the network status of the window fetching its assets', () => {
  const changes = []
  const scope = Object.assign(new EventTarget(), {
    requestAnimationFrame() {},
    postMessage: (data) => changes.push(data.type),
    close() {},
  })
  const canvas = Object.assign(new EventTarget(), { getContext: () => ({}) })
  runFirWorker((_canvas, _gl, _fail, _ready, _capture, _presents, _bare, host) => {
    for (const type of ['online', 'offline']) {
      host.connection.addEventListener(type, () => changes.push(type))
    }
    return {}
  }, scope)
  for (const type of ['init', 'offline', 'online']) {
    scope.dispatchEvent(new MessageEvent('message', { data: { type, canvas } }))
  }
  assert.deepEqual(changes, ['offline', 'online'])
})

test('growth transfers only hook coordinates, with exact angles, scale, identity and art across layouts', () => {
  let original = [],
    stored = []
  const frames = Array.from({ length: 150 }, (_, i) => ({
    id: 'ball-' + i,
    shape: i % 2 ? 'classic' : 'star',
    entry: { key: 'toy' + i, image: '/api/paint/' + i + '.webp', staticImage: undefined },
    point: { x: i / 179, y: 1 - i / 163, scale: i % 3 ? 0.997 : undefined },
  }))
  const check = (items, count) => {
    const packet = packFittings(items, original)
    const received = structuredClone(packet, { transfer: [packet.points.buffer] })
    assert.equal(packet.points.byteLength, 0)
    assert.equal(received.faces.length, count)
    stored = unpackFittings(received, stored)
    assert.deepEqual(stored, items)
    original = items
  }
  check(frames.slice(0, 100), 100)
  check(frames, 50)
  const moved = frames.map((item) => ({
    ...item,
    point: { ...item.point, y: item.point.y + 0.00000000001 },
  }))
  check(moved, 0)
  const hidden = structuredClone(moved)
  hidden[73].entry.image = '/art/hidden.webp'
  check(hidden, 77)
  check(hidden.slice(0, 89), 0)
  check([hidden[1], hidden[0]], 2)
  check([], 0)
  assert.equal(unpackFittings(packFittings(frames, frames), []), null)
})
