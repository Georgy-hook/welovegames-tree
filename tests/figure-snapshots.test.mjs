import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { setImmediate } from 'node:timers/promises'
import { requestFigure, turnFigure, endFigureTurn } from '../src/tree/figureSnapshots.js'

test('Field rotation coalesces turns, preserves cached colours and isolates context loss', async (t) => {
  const view = new URL('../src/tree/figureView.js', import.meta.url).href
  const hooks = registerHooks({
    load(url, context, next) {
      if (url !== view) return next(url, context)
      return {
        format: 'module',
        shortCircuit: true,
        source: 'export const { createFigureView, prepareFigure } = window',
      }
    },
  })
  const loads = [],
    draws = [],
    frames = [],
    cleanups = []
  const surfaces = []
  let disposed = 0,
    finishLoad
  function element() {
    return Object.assign(new EventTarget(), {
      dataset: {},
      parentElement: { dataset: {} },
      getContext() {
        return {
          drawImage: (source) => {
            this.print = source.print
          },
          isContextLost: () => false,
        }
      },
    })
  }
  const globals = {
    requestAnimationFrame: (fn) => frames.push(fn),
    document: { createElement: element },
    window: {
      async prepareFigure(id) {
        loads.push(id)
        if (id === 'juice') throw Error('unavailable archive')
        if (id === 'lamb')
          await new Promise((resolve) => {
            finishLoad = resolve
          })
      },
      async createFigureView(canvas, signal, mode, first) {
        assert.equal(first, null)
        assert.equal(mode, 'field')
        surfaces.push(canvas)
        return {
          show(id, angle, color, size) {
            draws.push(id)
            Object.assign(canvas.dataset, { figureId: id, gnomeColor: color, figureReady: 'true' })
            canvas.print = [color ?? id, angle]
            Object.assign(canvas, size)
          },
          dispose() {
            disposed++
          },
        }
      },
    },
  }
  const old = Object.getOwnPropertyDescriptors(globalThis)
  Object.assign(globalThis, globals)
  t.after(async () => {
    cleanups.forEach((remove) => remove())
    await Promise.resolve()
    hooks.deregister()
    for (const key of Object.keys(globals)) {
      if (old[key]) Object.defineProperty(globalThis, key, old[key])
      else delete globalThis[key]
    }
  })
  const request = (id, angle, color) => {
    const target = element()
    cleanups.push(requestFigure(target, id, angle, color))
    return target
  }
  async function flush() {
    for (let i = 0; i < 8 && frames.length; ++i) {
      frames.shift()()
      await setImmediate()
    }
    assert.equal(frames.length, 0)
  }
  const blue = request('gnome2', 45, 'blue')
  const red = request('gnome', 45, 'red')
  const copy = request('gnome3', 45, 'blue')
  await flush()
  assert.deepEqual(loads, ['gnome2'])
  assert.deepEqual(draws, ['gnome2', 'gnome'])
  assert.deepEqual(blue.print, ['blue', 45])
  assert.deepEqual(red.print, ['red', 45])
  assert.deepEqual(copy.print, blue.print)
  assert.ok(blue.width / blue.height <= 0.31 / 0.75)
  const frog = request('frog', 45)
  const turned = request('gnome3', 60, 'blue')
  await flush()
  assert.deepEqual(loads, ['gnome2', 'frog'])
  assert.deepEqual(frog.print, ['frog', 45])
  assert.ok(frog.width / frog.height <= 0.68 / 0.8)
  assert.equal(turned.width, blue.width)
  assert.deepEqual(turned.print, ['blue', 60])
  assert.deepEqual(blue.print, ['blue', 45])

  // The first pointermove can precede both mount and model preparation.
  const live = element()
  const button = live.parentElement
  turnFigure(button, 358)
  const stop = requestFigure(live, 'gnome4', 17, 'blue', true)
  await flush()
  assert.deepEqual(live.print, ['blue', 358])
  const before = draws.length
  for (const degrees of [359, 360, 721, -360, 4.5]) {
    turnFigure(button, degrees)
    turnFigure(button, degrees + 360)
    turnFigure(button, degrees + 720)
    assert.equal(frames.length, 1)
    await flush()
    const angle = (degrees + 360) % 360
    assert.deepEqual(live.print, ['blue', angle])
    assert.equal(live.dataset.figureAngle, String(angle))
    assert.equal(button.dataset.angle, String(angle))
  }
  assert.equal(draws.length, before + 5)
  turnFigure(button, 724.5)
  assert.equal(frames.length, 0)
  for (let angle = 70; angle < 95; angle++) {
    turnFigure(button, angle)
    await flush()
  }
  // More than a cache's worth of preview angles cannot evict other prints.
  const n = draws.length
  const another = request('gnome6', 45, 'red')
  await flush()
  assert.equal(draws.length, n)
  assert.deepEqual(another.print, red.print)
  live.dispatchEvent(new Event('contextlost'))
  assert.equal(live.dataset.figureAngle, undefined)
  assert.equal(blue.dataset.figureAngle, '45')
  live.dispatchEvent(new Event('contextrestored'))
  await flush()
  assert.equal(live.dataset.figureAngle, '94')
  turnFigure(button, 180)
  stop()
  // The host can recolour or turn a model under a visitor's stationary
  // finger. A new subscription must retain the angle being held.
  const resume = requestFigure(live, 'gnome4', 53, 'red', true)
  await flush()
  assert.deepEqual(live.print, ['red', 180])
  resume()
  endFigureTurn(button)
  cleanups.push(requestFigure(live, 'gnome4', 103, 'blue'))
  await flush()
  assert.deepEqual(live.print, ['blue', 103])
  assert.equal(surfaces.length, 1)
  const bad = request('juice', 105)
  const good = request('frog', 99)
  await flush()
  assert.equal(bad.dataset.figureAngle, undefined)
  assert.equal(good.dataset.figureAngle, '99')
  const late = element()
  const cancel = requestFigure(late, 'lamb', 0, undefined, true)
  await flush()
  turnFigure(late.parentElement, 35)
  turnFigure(late.parentElement, 47)
  await flush()
  assert.equal(late.dataset.figureAngle, undefined)
  finishLoad()
  await setImmediate()
  await flush()
  assert.deepEqual(late.print, ['lamb', 47])
  assert.equal(draws.filter((id) => id === 'lamb').length, 1)
  cancel()
  const cached = request('gnome8', 45, 'blue')
  surfaces[0].dispatchEvent(new Event('webglcontextlost'))
  assert.equal(disposed, 1)
  const fallback = request('frog', 113)
  await flush()
  assert.deepEqual(cached.print, blue.print)
  assert.equal(fallback.dataset.figureAngle, undefined)
  assert.equal(good.dataset.figureAngle, '99')
  assert.equal(surfaces.length, 1)
})
