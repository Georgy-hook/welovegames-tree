import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { loadModel } from '../src/packedModel.js'
import { packModel } from '../scripts/pack-parade.mjs'

const source = await readFile(new URL('../public/parade/cloud.glb', import.meta.url))
const original = '/parade/cloud.glb'
const packed = '/parade/cloud.meshopt.glb'

test('Source builds request the plain model, production loads only the encoded model', async (t) => {
  const calls = []
  const variant = await packModel(source)
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(url)
    return new Response(url === packed ? variant : source)
  })
  const plain = await loadModel('/parade/cloud')
  assert.deepEqual(calls, [original])
  const optimized = await loadModel('/parade/cloud', undefined, true)
  assert.deepEqual(calls, [original, packed])
  assert.deepEqual(optimized.parser.json.nodes, plain.parser.json.nodes)
})

test('Streaming progress follows real non-empty chunks and preserves the GLB', async (t) => {
  const progress = t.mock.fn()
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(source.subarray(0, 512))
            c.enqueue(new Uint8Array(0))
            c.enqueue(source.subarray(512))
            c.close()
          },
        }),
      ),
  )
  const { scene } = await loadModel('/parade/cloud', undefined, false, { progress })
  assert.ok(scene.children.length)
  assert.equal(progress.mock.callCount(), 2)
})

test('Aborting during the model stream never triggers a fallback transfer', async (t) => {
  const controller = new AbortController()
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(await packModel(source)))
  const model = loadModel('/parade/cloud', controller.signal, true, {
    progress: () => controller.abort(),
  })
  await assert.rejects(model, { name: 'AbortError' })
  assert.equal(fetch.mock.callCount(), 1)
})

test('model progress uses the real GLB size across chunks, never the compressed HTTP length', async (t) => {
  const portions = []
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(
        new ReadableStream({
          start(c) {
            for (const [from, to] of [
              [0, 2],
              [2, 11],
              [11, 12],
              [12, 1024],
              [1024, source.length],
            ])
              c.enqueue(source.subarray(from, to))
            c.close()
          },
        }),
        { headers: { 'Content-Length': '234' } },
      ),
  )
  await loadModel('/parade/cloud', undefined, false, { progress: (value) => portions.push(value) })
  assert.deepEqual(portions, [undefined, undefined, 12 / source.length, 1024 / source.length, 1])
})

test('Old deployments and unreadable encoded files retry once using the plain GLB', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(url)
    if (url === original) return new Response(source)
    return calls.length === 1 ? new Response(null, { status: 404 }) : new Response('bad GLB')
  })
  for (let i = 0; i < 2; i++) {
    const { scene } = await loadModel('/parade/cloud', undefined, true)
    assert.ok(scene.children.length)
  }
  assert.deepEqual(calls, [packed, original, packed, original])
})

test('Stopping an encoded request cancels the download without retrying the original', async (t) => {
  const controller = new AbortController()
  const calls = []
  t.mock.method(globalThis, 'fetch', (url, { signal }) => {
    calls.push(url)
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
  })
  const request = loadModel('/parade/cloud', controller.signal, true)
  controller.abort()
  await assert.rejects(request, { name: 'AbortError' })
  await assert.rejects(loadModel('/parade/cloud', controller.signal, true), { name: 'AbortError' })
  assert.deepEqual(calls, [packed])
})

test('versioned vector assets load without a second transfer and preserve the revision', async (t) => {
  const calls = []
  for (const actor of ['georgy', 'keeper']) {
    const file = await readFile(new URL('../public/parade/' + actor + '.glb', import.meta.url))
    const body = await packModel(file, true)
    const request = t.mock.method(globalThis, 'fetch', async (url) => {
      calls.push(url)
      return new Response(body)
    })
    const { scene } = await loadModel('/parade/' + actor, undefined, true, { revision: 3 })
    assert.ok(scene.children.length)
    request.mock.restore()
  }
  assert.deepEqual(calls, ['/parade/georgy.v1.meshopt.glb?v=3', '/parade/keeper.v1.meshopt.glb?v=3'])
})

test('Preparing a playlist transfers one GLB at low priority but defers parsing until the gap', async (t) => {
  const { promise, resolve } = Promise.withResolvers()
  const options = []
  const parse = t.mock.fn()
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
  const original = GLTFLoader.prototype.parseAsync
  t.mock.method(GLTFLoader.prototype, 'parseAsync', function (...args) {
    parse()
    return original.apply(this, args)
  })
  t.mock.method(globalThis, 'fetch', async (url, settings) => {
    options.push(settings)
    return new Response(source)
  })
  const pending = loadModel('/parade/cloud', undefined, false, { interval: promise })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(options.length, 1)
  assert.equal(options[0].priority, 'low')
  assert.equal(parse.mock.callCount(), 0)
  resolve()
  assert.ok((await pending).scene.children.length)
  assert.equal(parse.mock.callCount(), 1)
  assert.equal(options.length, 1)
})
