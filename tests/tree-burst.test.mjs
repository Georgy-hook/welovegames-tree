import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Scene, OrthographicCamera, Vector4 } from 'three'
import { createFittings } from '../src/tree/fittings.js'

for (const multiMap of [false, true])
  test(
    'only a measured shared tree prepares glass, once per view, without drawing sample objects (multiMap=' +
      multiMap +
      ')',
    (t) => {
      // Exercise the same warmup without requestIdleCallback on the
      // threaded path. Only the worker timer may continue between frames.
      const threaded = multiMap
      const idle = new Set()
      globalThis.requestIdleCallback = (callback) => {
        idle.add(callback)
        return callback
      }
      globalThis.cancelIdleCallback = (callback) => idle.delete(callback)
      t.after(() => {
        delete globalThis.requestIdleCallback
        delete globalThis.cancelIdleCallback
      })
      if (threaded) {
        delete globalThis.requestIdleCallback
        delete globalThis.cancelIdleCallback
        t.mock.timers.enable({ apis: ['setTimeout'] })
        globalThis.DedicatedWorkerGlobalScope = class {}
        globalThis.self = new DedicatedWorkerGlobalScope()
        t.after(() => {
          delete globalThis.DedicatedWorkerGlobalScope
          delete globalThis.self
        })
      }
      function runIdle() {
        if (threaded) return t.mock.timers.tick(24)
        assert.equal(idle.size, 1)
        const [callback] = idle
        idle.delete(callback)
        callback()
      }
      const scene = new Scene()
      const main = new OrthographicCamera()
      const initial = {}
      let target = initial
      const passes = []
      const live = new Set()
      const warmed = []
      const renderer = {
        info: { programs: [] },
        capabilities: { getMaxAnisotropy: () => warmed.push('texture') },
        getRenderTarget: () => target,
        setRenderTarget(next) {
          target = next
        },
        compile(group, camera, environment) {
          passes.push({ group, camera, environment, target })
          renderer.info.programs.push({
            isReady: () => camera === main,
            getUniforms: () => warmed.push(camera),
          })
          for (const { material } of group.children) {
            live.add(material)
            material.addEventListener('dispose', () => live.delete(material))
          }
        },
      }
      const root = {
        clientHeight: 640,
        addEventListener() {},
        removeEventListener() {},
        querySelector() {
          return null
        },
        querySelectorAll() {
          return []
        },
      }
      const fir = { leavesMesh: { material: {} } }
      const view = createFittings(renderer, scene, fir, root, () => {}, main, multiMap)
      function show(treeKey, surface) {
        view.decorate({ treeKey, surface, items: [] })
        view.update(0, { wave: {}, touchPoint: {}, socket: { value: new Vector4() } }, true)
      }
      show('my', {})
      show('world', null)
      assert.equal(passes.length, 0)
      show('world', {})
      show('world', {})
      show('my', {})
      show('world', {})
      assert.equal(passes.length, 2)
      const [glass, shadow] = passes
      assert.equal(glass.camera, main)
      assert.equal(glass.environment, scene)
      // Plain and dyed glass now share the same shader. Warm exactly one glass
      // plus its trim, a print and (optionally) the multi-texture print.
      assert.equal(glass.group.children.length, multiMap ? 4 : 3)
      const [orb, trim] = glass.group.children
      assert.ok(orb.instanceColor)
      assert.ok(orb.geometry.getAttribute('glazeGain'))
      assert.match(trim.material.name, /^Gold/)
      assert.equal(shadow.group.children.length, 2)
      assert.notEqual(shadow.target, initial)
      assert.equal(target, initial)
      for (const { group } of passes) {
        assert.equal(group.parent, null)
        assert.equal(
          group.children.filter((mesh) => mesh.instanceColor).length,
          group === glass.group && multiMap ? 2 : 1,
        )
      }
      assert.equal(live.size, multiMap ? 5 : 4)
      assert.deepEqual(warmed, [])
      runIdle()
      runIdle()
      runIdle()
      assert.deepEqual(warmed, ['texture', main])
      if (!threaded) assert.equal(idle.size, 1)
      view.dispose()
      if (threaded) {
        renderer.info.programs.at(-1).isReady = () => true
        t.mock.timers.tick(1000)
        assert.deepEqual(warmed, ['texture', main])
      }
      assert.equal(idle.size, 0)
      assert.equal(live.size, 0)
      assert.equal(scene.children.length, 0)
    },
  )
