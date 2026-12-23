import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// The production module also imports a stylesheet. Only its DOM writes are
// measured here, using the same JS that positions boots, parcels and props.
const css = new URL('../src/snowSeat.css', import.meta.url).href
const hooks = registerHooks({
  load(url, context, next) {
    return url === css ? { format: 'module', source: '', shortCircuit: true } : next(url, context)
  },
})
const { createSnowSeat, revealSnowArt, snowPatch } = await import('../src/snowSeat.js').finally(() =>
  hooks.deregister(),
)

test('A shadow belongs to its decoded image, even across a tree switch or a failed response', async () => {
  const image = (extra) => ({
    dataset: {},
    isConnected: true,
    complete: true,
    naturalWidth: 768,
    ...extra,
  })
  const waiting = Promise.withResolvers()
  const old = image({ decode: () => waiting.promise })
  const loading = revealSnowArt({ currentTarget: old })
  assert.equal(old.dataset.snowReady, undefined)
  old.isConnected = false
  const current = image({ decode: () => Promise.resolve() })
  await revealSnowArt({ currentTarget: current })
  waiting.resolve()
  await loading
  assert.equal(old.dataset.snowReady, undefined)
  assert.equal(current.dataset.snowReady, '')

  for (const bad of [
    image({ naturalWidth: 0 }),
    image({ complete: false }),
    image({
      decode: () => Promise.reject(new Error('Broken WebP')),
    }),
  ]) {
    await revealSnowArt({ currentTarget: bad })
    assert.equal(bad.dataset.snowReady, undefined)
  }
  const legacy = image()
  await revealSnowArt({ currentTarget: legacy })
  assert.equal(legacy.dataset.snowReady, '')
})

function ground(t) {
  const elements = new Map()
  const writes = []
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document')
  globalThis.document = {
    createElement() {
      let hidden = false
      return {
        dataset: {},
        get hidden() {
          return hidden
        },
        set hidden(value) {
          writes.push('hidden')
          hidden = value
        },
        style: new Proxy(
          {},
          {
            set(target, key, value) {
              writes.push(key)
              return Reflect.set(target, key, value)
            },
          },
        ),
        remove() {
          elements.delete(this.className)
        },
      }
    },
  }
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'document', original)
    else delete globalThis.document
  })
  return { elements, writes, append: (el) => elements.set(el.className, el) }
}

test('A held pose keeps the snow and shadows stable, including a lifted foot returning', (t) => {
  const parent = ground(t)
  const { elements, writes } = parent
  const seat = createSnowSeat(parent, 'model-left')
  const point = {
    x: 65.5,
    y: 440,
    width: 15,
    bodyX: 68,
    bodyWidth: 42,
    mapWidth: 390,
    mapHeight: 844,
  }
  seat.update(point)
  const rim = elements.get('snow-rim')
  const shade = elements.get('snow-shade')
  const contact = elements.get('snow-contact')
  const floor = rim.style.backgroundPosition
  writes.length = 0
  seat.update(point)
  assert.ok(writes.length <= 1 && writes.every((key) => key === 'transform'))
  seat.update({ ...point, lift: 12 })
  assert.ok(rim.hidden)
  assert.ok(contact.style.opacity < 1)
  writes.length = 0
  seat.update({ ...point, lift: 12 })
  assert.deepEqual(writes, [])
  seat.hide()
  assert.ok(contact.hidden && shade.hidden && rim.hidden)
  writes.length = 0
  seat.hide()
  assert.deepEqual(writes, [])
  seat.update(point)
  assert.ok(!contact.hidden && !shade.hidden && !rim.hidden)
  assert.equal(contact.style.opacity, 1)
  assert.equal(rim.style.backgroundPosition, floor)
  seat.update({ ...point, x: point.x + 0.125, width: 20, opacity: 0.75, order: 4 })
  assert.notEqual(rim.style.backgroundPosition, floor)
  assert.equal(rim.style.zIndex, 4)
  assert.equal(contact.style.opacity, 0.75)
  assert.equal(shade.style.opacity, 0.75)
  seat.update({ ...point, bodyWidth: 0 })
  assert.ok(shade.hidden && !contact.hidden)
  seat.remove()
  assert.equal(elements.size, 0)
})

test('A reflected drift resamples the map on rotation and resets any external roll', (t) => {
  const light = snowPatch(ground(t), 'snow-light', 'snow', 7)
  const place = (w, h, order, x = 91) => light.place(24, 56, 30, 30, 0.68, order, x, 150, w, h)
  place(390, 844, 2)
  const { style } = light.el
  const first = style.backgroundPosition
  const base = style.transform
  style.transform += ' scaleX(-1) rotate(65deg)'
  place(390, 844, 4)
  assert.equal(style.transform, base)
  assert.equal(style.zIndex, 4)
  assert.equal(style.backgroundPosition, first)
  place(844, 390, 4)
  assert.notEqual(style.backgroundPosition, first)
  place(390, 844, 2, 94)
  assert.notEqual(style.backgroundPosition, first)
  place(390, 844, 2)
  assert.equal(style.backgroundPosition, first)
})
