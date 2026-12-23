import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadAct } from '../src/parade/loading.js'

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let time = 0,
    progress,
    pulses = 0
  t.mock.method(performance, 'now', () => time)
  const controller = new AbortController()
  const { promise, resolve } = Promise.withResolvers()
  const act = loadAct(
    controller.signal,
    (report) => {
      progress = report
      return promise
    },
    () => pulses++,
  )
  return {
    act,
    resolve,
    progress,
    controller,
    pulses: () => pulses,
    tick(ms) {
      time += ms
      t.mock.timers.tick(ms)
    },
  }
}

test('Streaming a model for more than 15 seconds leaves the whole act to play', async (t) => {
  const { act, progress, resolve, tick, pulses } = setup(t)
  for (let i = 0; i < 5; i++) {
    tick(9000)
    progress()
    progress()
    progress()
  }
  resolve('complete')
  assert.equal(await act, 'complete')
  assert.equal(pulses(), 6)
  tick(120000)
  progress()
  assert.equal(pulses(), 6)
})

test('Idle transfers time out 15 seconds after the last byte, including a stalled driver', async (t) => {
  const { act, progress, tick } = setup(t)
  tick(8000)
  progress()
  tick(7000)
  tick(8000)
  await assert.rejects(act, { name: 'TimeoutError' })
})

test('Constant tiny progress cannot keep a failed download alive indefinitely', async (t) => {
  const { act, progress, tick } = setup(t)
  for (let i = 0; i < 10; i++) {
    tick(9000)
    progress()
  }
  await assert.rejects(act, { name: 'TimeoutError' })
})

test('A skipped or hidden scene cancels immediately and ignores late chunks', async (t) => {
  const { act, controller, tick, progress, pulses } = setup(t)
  tick(12000)
  controller.abort()
  progress()
  await assert.rejects(act, { name: 'AbortError' })
  tick(120000)
  progress()
  assert.equal(pulses(), 0)
  await assert.rejects(
    loadAct(controller.signal, () => assert.fail()),
    { name: 'AbortError' },
  )
})
