import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Mesh, MeshStandardMaterial } from 'three'
import { compileActor, graphicsStages } from '../src/parade/graphics.js'

function driver(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const state = { lost: false, ready: false, checks: 0 }
  const program = {
    isReady() {
      state.checks++
      return state.ready
    },
  }
  const renderer = {
    compile: () => new Set([{}, {}]),
    properties: { get: () => ({ currentProgram: program }) },
    getContext: () => ({ isContextLost: () => state.lost }),
    extensions: { has: () => true },
  }
  const controller = new AbortController()
  const pending = compileActor(renderer, {}, {}, controller.signal)
  return { state, controller, pending }
}

test('Skipping a stalled shader stops all driver polling immediately', async (t) => {
  const { state, controller, pending } = driver(t)
  assert.equal(state.checks, 1)
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  t.mock.timers.tick(100)
  assert.equal(state.checks, 1)
})

test('Context loss during preparation stops polling before the next driver call', async (t) => {
  const { state, pending } = driver(t)
  state.lost = true
  t.mock.timers.tick(10)
  await assert.rejects(pending, /Lost parade context/)
  t.mock.timers.tick(100)
  assert.equal(state.checks, 1)
})

test('Materials sharing one program wait for its completion once', async (t) => {
  const { state, pending } = driver(t)
  state.ready = true
  t.mock.timers.tick(10)
  await pending
  t.mock.timers.tick(100)
  assert.equal(state.checks, 2)
})

test('An idle canvas survives remount and releases only its own GPU resources on detach', async () => {
  const events = []
  const stages = graphicsStages((canvas) => ({
    dispose: () => events.push('renderer'),
    getContext: () => ({ isContextLost: () => canvas.lost }),
    forceContextLoss: () => events.push('context'),
  }))
  const canvas = { isConnected: true }
  const stage = stages.get(canvas)
  const source = new Mesh(new BoxGeometry(), new MeshStandardMaterial())
  const first = source.clone()
  const replay = source.clone()
  const other = source.clone()
  stage.bind(first)
  stage.bind(replay)
  const second = { isConnected: true, lost: true }
  stages.get(second).bind(other)
  assert.equal(first.geometry.attributes.position, source.geometry.attributes.position)
  for (const key of ['geometry', 'material']) {
    assert.equal(first[key], replay[key])
    first[key].addEventListener('dispose', () => events.push(key))
    other[key].addEventListener('dispose', () => events.push('other-' + key))
    source[key].addEventListener('dispose', () => assert.fail('disposed shared template'))
  }
  const invalidate = () => events.push('invalidate')
  stages.release(canvas, invalidate)
  await Promise.resolve()
  assert.equal(stages.get(canvas), stage)
  assert.deepEqual(events, [])
  stages.release(canvas, invalidate)
  canvas.isConnected = false
  await Promise.resolve()
  assert.deepEqual(events, ['invalidate', 'geometry', 'material', 'renderer', 'context'])
  events.length = 0
  stages.get(second).dispose = () => events.push('actor')
  second.isConnected = false
  stages.release(second, invalidate)
  await Promise.resolve()
  assert.deepEqual(events, ['invalidate', 'actor', 'other-geometry', 'other-material', 'renderer'])
})
