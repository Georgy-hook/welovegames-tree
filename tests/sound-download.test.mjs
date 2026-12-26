import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { soundBytes, soundSprite } from '../src/music/rewardAudio.js'

function transfer(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let stream, signal
  const body = new ReadableStream({
    start(c) {
      stream = c
    },
  })
  const request = t.mock.method(globalThis, 'fetch', async (_, options) => {
    signal = options.signal
    signal.addEventListener('abort', () => stream.error(signal.reason), { once: true })
    return new Response(body)
  })
  return { body, stream, request, aborted: () => signal.aborted }
}

test('a stalled sprite transfer aborts without retaining its reader', async (t) => {
  const { stream, body, aborted } = transfer(t)
  const reading = soundBytes('/test')
  await setImmediate()
  stream.enqueue(Uint8Array.of(42))
  await setImmediate()
  t.mock.timers.tick(10000)
  await assert.rejects(reading, { name: 'AbortError' })
  assert.equal(aborted(), true)
  assert.equal(body.locked, false)
})

test('the first input cues can play during a slow download using one request and the same audio context', async (t) => {
  const { request, stream, body, aborted } = transfer(t)
  let time = 0
  t.mock.method(performance, 'now', () => time)
  const decodes = []
  globalThis.window = {
    AudioContext: class extends EventTarget {
      async resume() {}
      async decodeAudioData(bytes) {
        decodes.push(bytes.byteLength)
        return { duration: bytes.byteLength / 12288 }
      }
    },
  }
  globalThis.document = { hidden: false }
  t.after(() => {
    delete globalThis.window
    delete globalThis.document
  })
  const open = soundSprite('/test', true)
  const all = open()
  await setImmediate()
  for (let i = 0; i < 3; i++) {
    time += 7500
    t.mock.timers.tick(7500)
    stream.enqueue(new Uint8Array(8192))
    await setImmediate()
    assert.equal(aborted(), false)
  }
  const pad = open(true)
  assert.equal((await pad.ready).duration, 1)
  assert.deepEqual(decodes, [12288])
  stream.close()
  assert.equal((await all.ready).duration, 2)
  const later = open(true)
  assert.equal((await later.ready).duration, 2)
  assert.equal(request.mock.callCount(), 1)
  assert.deepEqual(decodes, [12288, 24576])
  assert.equal(body.locked, false)
  for (const s of [all, pad, later]) s.release()
})
