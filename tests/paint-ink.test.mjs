import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PAINT_MAX, PAINT_SIZE } from '../shared/paint.mjs'
import { exportInk, inkHistory, inkSurface } from '../src/paint/ink.js'

// Opaque revision tokens in place of ImageData. No graphics, files or browser.
const revision = (id) => ({ data: Uint8ClampedArray.of(id, 0, 0, id ? 255 : 0) })
const png = 'data:image/png;base64,'

test('history bounds memory and only forks when the canvas actually changes', () => {
  const history = inkHistory()
  assert.equal(history.push(null), false)
  for (let i = 1; i <= 50; i++) history.push(revision(i))
  let undo = 0
  while (history.step(-1)) undo++
  assert.equal(undo, 13)
  assert.equal(history.current.data[0], 37)
  assert.equal(history.push(revision(37)), false)
  assert.equal(history.step(1), true)
  assert.equal(history.push(null), true)
  assert.equal(history.canRedo, false)
  assert.equal(history.step(-1), true)
  assert.equal(history.current.data[0], 38)
})

test('network cap counts the full URL; retain PNG unless a real WebP is needed', () => {
  const exact = png.padEnd(PAINT_MAX, 'a')
  const original = exact + 'b'
  const compact = 'data:image/webp;base64,abc'
  const attempts = []
  const canvas = {
    toDataURL(format, quality) {
      attempts.push([format, quality])
      return quality > 0.9 ? compact.padEnd(PAINT_MAX + 3, 'a') : compact
    },
  }
  assert.deepEqual(exportInk(canvas, ''), { image: '', tooLarge: false })
  assert.deepEqual(exportInk(canvas, exact), { image: exact, tooLarge: false })
  assert.equal(attempts.length, 0)
  assert.deepEqual(exportInk(canvas, original), { image: compact, tooLarge: false })
  assert.deepEqual(
    attempts.map(([type]) => type),
    ['image/webp', 'image/webp'],
  )
  assert.deepEqual(exportInk({ toDataURL: () => original }, original), {
    image: original,
    tooLarge: true,
  })
})

function fixture(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const storage = new Map()
  const images = []
  const page = new EventTarget()
  page.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  }
  const replacements = {
    window: page,
    document: new EventTarget(),
    Image: class {
      constructor() {
        images.push(this)
      }
    },
    requestAnimationFrame: (fn) => setTimeout(fn, 16),
    cancelAnimationFrame: (id) => clearTimeout(id),
  }
  const previous = {}
  for (const [k, value] of Object.entries(replacements)) {
    previous[k] = globalThis[k]
    globalThis[k] = value
  }
  const editors = []
  t.after(() => {
    for (const editor of editors) editor.dispose()
    for (const [k, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[k]
      else globalThis[k] = value
    }
  })
  // Only header metadata is ever inspected by the stub image decoder.
  const header = png + 'iVBORw0KGgoAAAANSUhEUgAAAYAAAAGA'
  function mount(owner) {
    let active = null
    let id = 0
    const calls = []
    const changes = []
    const settings = { color: '#c54422', size: 12, onChange: (value) => changes.push(value) }
    const context = {
      getImageData(x, y, width, height) {
        assert.deepEqual([x, y, width, height], [0, 0, PAINT_SIZE, PAINT_SIZE])
        return revision(id)
      },
      putImageData(frame) {
        id = frame.data[0]
      },
      drawImage(source) {
        id = Number(source.src.slice(header.length))
      },
      clearRect() {
        id = 0
      },
      beginPath() {},
      moveTo() {},
      lineTo() {},
      closePath() {},
      fill() {
        calls.push(this.globalCompositeOperation)
        id = this.globalCompositeOperation === 'destination-out' ? 0 : id + 1
      },
    }
    const canvas = Object.assign(new EventTarget(), {
      dataset: {},
      getContext: () => context,
      getBoundingClientRect: () => ({ top: 20, left: 10, width: 192, height: 192 }),
      toDataURL: () => header + id,
      setPointerCapture: (p) => {
        active = p
      },
      hasPointerCapture: (p) => p === active,
      releasePointerCapture: () => {
        active = null
      },
    })
    const api = inkSurface(canvas, owner, () => settings)
    editors.push(api)
    function input(type, detail) {
      canvas.dispatchEvent(
        Object.assign(new Event(type), {
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
          button: 0,
          clientX: 55,
          clientY: 72,
          ...detail,
        }),
      )
    }
    return { api, canvas, settings, calls, changes, latest: () => changes.at(-1), input }
  }
  return { mount, images, storage, page, header }
}

test('tap, live pause preview, undoable clear, no-op erase and redo', (t) => {
  const { mount, storage } = fixture(t)
  const { api, canvas, input, latest, settings, changes } = mount('me')
  assert.equal(canvas.dataset.paintReady, '')
  assert.deepEqual(latest(), {
    image: '',
    loading: false,
    drawing: false,
    canUndo: false,
    canRedo: false,
    tooLarge: false,
  })
  input('pointerdown')
  assert.equal(latest().drawing, true)
  t.mock.timers.tick(190)
  assert.ok(latest().image)
  assert.equal(storage.size, 0)
  input('pointerup')
  const saved = latest().image
  assert.equal(storage.get('paint-draft-me'), saved)
  assert.equal(latest().drawing, false)
  api.clear()
  assert.equal(storage.size, 0)
  api.undo()
  assert.equal(latest().image, saved)
  api.redo()
  assert.equal(latest().image, '')
  api.undo()
  api.undo()
  settings.eraser = true
  input('pointerdown')
  input('pointerup')
  assert.equal(latest().canRedo, true)
  api.redo()
  assert.equal(latest().image, saved)
  const total = changes.length
  t.mock.timers.tick(1000)
  assert.equal(changes.length, total)
})

test('one captured pointer, coalesced moves, pen eraser and interruptions', (t) => {
  const { mount, page } = fixture(t)
  const { api, canvas, input, latest, settings, calls } = mount('me')
  input('pointerdown', { button: 2 })
  input('pointerdown', { isPrimary: false })
  settings.disabled = true
  input('pointerdown')
  settings.disabled = false
  assert.equal(calls.length, 0)
  input('pointerdown', { pointerType: 'touch' })
  input('pointerup', { pointerId: 2 })
  assert.ok(canvas.hasPointerCapture(1))
  input('pointermove', { getCoalescedEvents: () => [{ clientX: 79, clientY: 73 }], clientX: 84 })
  t.mock.timers.tick(20)
  assert.equal(calls.length, 2)
  input('pointercancel')
  assert.equal(canvas.hasPointerCapture(1), false)
  assert.equal(latest().drawing, false)
  const saved = latest().image
  input('pointerdown', { pointerType: 'pen', button: 5, pressure: 0.6 })
  input('lostpointercapture')
  assert.equal(calls.at(-1), 'destination-out')
  assert.equal(latest().image, '')
  api.undo()
  assert.equal(latest().image, saved)
  input('pointerdown', { pointerType: 'pen', pressure: 0.23 })
  input('pointermove', { clientX: 115 })
  page.dispatchEvent(new Event('pagehide'))
  assert.equal(latest().drawing, false)
  assert.ok(latest().image)
  api.undo()
  assert.equal(latest().image, saved)
})

test('restore only the active profile and discard only the draft just purchased', (t) => {
  const { mount, images, storage, header } = fixture(t)
  const first = mount('a')
  first.input('pointerdown')
  first.api.dispose()
  const second = mount('b')
  assert.equal(second.latest().image, '')
  assert.equal(images.length, 0)
  const again = mount('a')
  assert.equal(again.canvas.dataset.paintLoading, '')
  assert.equal(again.latest().loading, true)
  again.input('pointerdown')
  assert.equal(again.calls.length, 0)
  images[0].onload()
  assert.equal(again.latest().loading, false)
  assert.equal(again.latest().image, header + 1)
  assert.equal(again.latest().canUndo, false)
  storage.set('paint-draft-a', header + 3)
  again.api.discard()
  assert.equal(storage.get('paint-draft-a'), header + 3)
  const current = mount('a')
  images[1].onload()
  current.api.dispose()
  current.api.discard()
  assert.equal(storage.size, 0)
  assert.equal(current.latest().image, header + 3)
})

test('a long gesture redraws at most once per frame, commits and undoes as one action', (t) => {
  const { mount, storage } = fixture(t)
  const { api, calls, changes, input, latest } = mount('owner')
  input('pointerdown')
  for (let frame = 0; frame < 14; frame++) {
    for (let i = 0; i < 21; i++) input('pointermove', { clientX: 10 + (frame * 21 + i) / 2 })
    t.mock.timers.tick(16)
  }
  assert.equal(calls.length, 15)
  assert.equal(changes.length, 3)
  assert.equal(latest().drawing, true)
  assert.equal(storage.size, 0)
  input('pointerup', { clientX: 159 })
  assert.equal(changes.length, 4)
  assert.equal(latest().drawing, false)
  assert.equal(storage.size, 1)
  api.undo()
  assert.equal(latest().image, '')
  assert.equal(latest().canUndo, false)
  assert.equal(latest().canRedo, true)
})

test('malformed, remote and stale drafts cannot replace a live sheet', (t) => {
  const { mount, images, storage, header } = fixture(t)
  for (const bad of ['https://example.invalid/x.png', png + 'bad', header.padEnd(1000000, 'a')]) {
    storage.set('paint-draft-user', bad)
    const editor = mount('user')
    assert.equal(editor.latest().image, '')
    assert.equal(images.length, 0)
    editor.api.dispose()
  }
  storage.set('paint-draft-user', header + 4)
  const old = mount('user')
  old.api.dispose()
  assert.equal(images[0].onload, null)
  const broken = mount('user')
  images[1].onerror()
  assert.equal(storage.size, 0)
  assert.equal(broken.canvas.dataset.paintReady, '')
})
