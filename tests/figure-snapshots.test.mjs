import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { setImmediate } from 'node:timers/promises'
import { requestFigure } from '../src/tree/figureSnapshots.js'

test('Field snapshots share a gnome print only when its shade and angle match', async (t) => {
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
  function element() {
    return {
      dataset: {},
      style: {},
      append() {},
      addEventListener() {},
      getContext() {
        return {
          drawImage: (source) => {
            this.print = source.print
          },
          isContextLost: () => false,
        }
      },
    }
  }
  const globals = {
    requestAnimationFrame: (fn) => frames.push(fn),
    document: { createElement: element, body: element(), querySelector: () => null },
    window: {
      async prepareFigure(id) {
        loads.push(id)
      },
      async createFigureView(canvas, signal, mode, first) {
        loads.push(first)
        return {
          show(id, angle, color) {
            draws.push(id)
            Object.assign(canvas.dataset, { figureId: id, gnomeColor: color, figureReady: 'true' })
            canvas.print = [color ?? id, angle]
            canvas.width = parseInt(canvas.style.width)
            canvas.height = parseInt(canvas.style.height)
          },
          dispose() {},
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
})
