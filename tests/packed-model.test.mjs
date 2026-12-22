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
