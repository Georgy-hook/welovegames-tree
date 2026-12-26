import test from 'node:test'
import assert from 'node:assert/strict'
import { PAINT_MAX, PAINT_SIZE, PAINT_WIDTH } from '../shared/paint.mjs'
import { surfaceDraft } from '../src/paint/surfaceDraft.js'

// Stub the decoder and canvas API with opaque revision tokens, not artwork.
const prefix = 'data:image/png;base64,'
const header = prefix + 'iVBORw0KGgoAAAANSUhEUgAAAwAAAAGA'
const flat = prefix + 'iVBORw0KGgoAAAANSUhEUgAAAYAAAAGA'
const key = 'paint-surface-me'
const blank = {
  surface: true,
  image: '',
  tooLarge: false,
  drawing: false,
  loading: false,
  canUndo: false,
  canRedo: false,
}

function fixture(t) {
  const saves = new Map()
  const decodes = []
  const editors = []
  const before = { window: globalThis.window, Image: globalThis.Image }
  globalThis.window = {
    localStorage: {
      getItem: (id) => saves.get(id) ?? null,
      setItem: (id, value) => saves.set(id, value),
      removeItem: (id) => saves.delete(id),
    },
  }
  globalThis.Image = class {
    constructor() {
      decodes.push(this)
    }
  }
  t.after(() => {
    for (const editor of editors) editor.dispose()
    for (const [k, v] of Object.entries(before)) {
      if (v === undefined) delete globalThis[k]
      else globalThis[k] = v
    }
  })
  function mount(owner = 'me', { dense = false, webp = true, full = false } = {}) {
    const states = []
    const textures = []
    const encodes = []
    const buffer = new Uint8ClampedArray(full ? PAINT_WIDTH * PAINT_SIZE * 4 : 16)
    const input = (id) => {
      buffer[3] = id
      buffer[buffer.length - 1] = id * 2
    }
    const context = {
      clearRect(...bounds) {
        assert.deepEqual(bounds, [0, 0, PAINT_WIDTH, PAINT_SIZE])
        buffer.fill(0)
      },
      getImageData(...bounds) {
        assert.deepEqual(bounds, [0, 0, PAINT_WIDTH, PAINT_SIZE])
        return { data: buffer.slice() }
      },
      putImageData({ data }, x, y) {
        assert.deepEqual([x, y], [0, 0])
        buffer.set(data)
      },
      drawImage(source) {
        input(Number(source.src.slice(header.length, header.length + 2)))
      },
    }
    const canvas = {
      width: PAINT_WIDTH,
      height: PAINT_SIZE,
      getContext: () => context,
      toDataURL(type) {
        encodes.push(type)
        const token = String(buffer[3]).padStart(2, '0')
        if (webp && type === 'image/webp') return 'data:image/webp;base64,' + token
        const data = header + token
        return dense ? data.padEnd(PAINT_MAX + 32, 'a') : data
      },
    }
    const api = surfaceDraft(
      canvas,
      owner,
      (state) => states.push(state),
      () => textures.push([buffer[3], buffer.at(-1)]),
    )
    function stroke(id) {
      assert.equal(api.begin(), true)
      input(id)
      return api.commit()
    }
    editors.push(api)
    return { api, stroke, input, states, latest: () => states.at(-1), textures, encodes }
  }
  return { mount, saves, decodes }
}

test('one wrapped stroke is atomic, covers both edges, and encodes once', (t) => {
  const { mount, saves } = fixture(t)
  const { api, input, latest, textures, encodes } = mount()
  assert.deepEqual(latest(), blank)
  assert.deepEqual(textures, [[0, 0]])
  assert.equal(api.commit(), false)
  assert.equal(api.begin(), true)
  assert.equal(api.begin(), false)
  assert.equal(api.clear(), false)
  assert.equal(api.undo(), false)
  assert.equal(api.redo(), false)
  assert.deepEqual(latest(), { ...blank, drawing: true })
  for (let id = 1; id < 10; id++) input(id)
  assert.equal(encodes.length, 0)
  assert.equal(saves.size, 0)
  assert.equal(api.commit(), true)
  assert.deepEqual(latest(), { ...blank, image: header + '09', canUndo: true })
  assert.equal(saves.get(key), header + '09')
  assert.equal(api.undo(), true)
  assert.deepEqual(latest(), { ...blank, canRedo: true })
  assert.equal(saves.has(key), false)
  assert.equal(api.redo(), true)
  assert.equal(api.clear(), true)
  assert.equal(api.clear(), false)
  assert.equal(api.undo(), true)
  assert.deepEqual(textures, [
    [0, 0],
    [9, 18],
    [0, 0],
    [9, 18],
    [0, 0],
    [9, 18],
  ])
  assert.deepEqual(encodes, ['image/png'])
})

test('redo survives an unchanged edit and only a new stroke replaces it', (t) => {
  const { mount } = fixture(t)
  const { api, stroke, latest, encodes, textures } = mount()
  stroke(1)
  stroke(2)
  api.undo()
  assert.equal(stroke(1), false)
  assert.equal(latest().drawing, false)
  assert.equal(latest().canRedo, true)
  assert.equal(encodes.length, 2)
  api.redo()
  api.undo()
  stroke(3)
  assert.equal(api.redo(), false)
  assert.equal(latest().canRedo, false)
  assert.deepEqual(textures.at(-1), [3, 6])
  assert.ok(stroke(0))
  assert.equal(latest().image, '')
  api.undo()
  assert.equal(latest().image, header + '03')
})

test('draft hydration is isolated from other profiles and the old square pad', (t) => {
  const { mount, saves, decodes } = fixture(t)
  saves.set('paint-draft-me', flat + '09')
  saves.set(key, header + '02')
  const { api, latest, textures, encodes } = mount()
  assert.deepEqual(latest(), { ...blank, loading: true })
  assert.equal(api.begin(), false)
  assert.equal(api.clear(), false)
  assert.equal(decodes[0].src, header + '02')
  decodes[0].onload()
  assert.deepEqual(latest(), { ...blank, image: header + '02' })
  assert.deepEqual(textures, [
    [0, 0],
    [2, 4],
  ])
  assert.equal(encodes.length, 0)
  const other = mount('other')
  assert.deepEqual(other.latest(), blank)
  other.stroke(5)
  api.clear()
  api.undo()
  assert.equal(saves.get(key), header + '02')
  api.dispose()
  api.discard()
  assert.equal(saves.has(key), false)
  assert.equal(saves.get('paint-draft-me'), flat + '09')
  assert.equal(saves.get('paint-surface-other'), header + '05')
})

test('aborted loads and stale purchase receipts cannot overwrite a newer draft', (t) => {
  const { mount, saves, decodes } = fixture(t)
  for (const bad of [flat, 'https://example.invalid/x.png', prefix + 'bad']) {
    saves.set(key, bad)
    assert.deepEqual(mount().latest(), blank)
  }
  assert.equal(decodes.length, 0)
  saves.set(key, header + '01')
  const one = mount()
  const late = decodes[0].onload
  one.api.dispose()
  assert.equal(decodes[0].onload, null)
  late()
  assert.equal(one.states.length, 1)
  const two = mount()
  saves.set(key, header + '02')
  decodes[1].onerror()
  assert.deepEqual(two.latest(), blank)
  one.api.discard()
  assert.equal(saves.get(key), header + '02')
  const purchased = mount()
  const decode = decodes[2].onload
  purchased.api.discard()
  decode()
  assert.deepEqual(purchased.latest(), blank)
  assert.equal(saves.has(key), false)
})

test('closing mid-stroke saves the last image without reporting to a detached editor', (t) => {
  const { mount, saves } = fixture(t)
  const { api, input, states, textures } = mount()
  api.begin()
  input(8)
  api.dispose()
  api.dispose()
  assert.equal(states.length, 2)
  assert.equal(textures.length, 1)
  assert.equal(saves.get(key), header + '08')
  assert.equal(api.begin(), false)
  assert.equal(api.commit(), false)
  assert.equal(api.undo(), false)
})

test('the network can use WebP while the local PNG remains lossless and undoable', (t) => {
  const { mount, saves } = fixture(t)
  for (const webp of [true, false]) {
    const owner = String(webp)
    const { api, stroke, latest, encodes } = mount(owner, { dense: true, webp })
    stroke(6)
    const encoded = latest().image
    assert.equal(latest().tooLarge, !webp)
    assert.equal(encoded.startsWith('data:image/webp;'), webp)
    assert.ok(saves.get('paint-surface-' + owner).startsWith(header))
    const total = encodes.length
    api.undo()
    api.redo()
    assert.equal(latest().image, encoded)
    assert.equal(encodes.length, total)
  }
})

test('history limits both tiny changes and full-width texture replacements', (t) => {
  const { mount } = fixture(t)
  for (const full of [false, true]) {
    const { api, stroke, textures } = mount(String(full), { full })
    const count = full ? 12 : 32
    for (let i = 1; i <= count; i++) stroke(i)
    let remaining = count
    while (api.undo()) {
      remaining--
      assert.deepEqual(textures.at(-1), [remaining, remaining * 2])
    }
    assert.equal(count - remaining, full ? 8 : 24)
    while (api.redo()) remaining++
    assert.equal(remaining, count)
    assert.deepEqual(textures.at(-1), [count, count * 2])
  }
})
