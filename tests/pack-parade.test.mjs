import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { vectorPlugin, vectors } from '../src/actorVectors.js'
import { packModel, packParade } from '../scripts/pack-parade.mjs'

const source = (name) => readFile(new URL('../public/parade/' + name + '.glb', import.meta.url))
const load = (bytes, loader = new GLTFLoader()) =>
  loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '')

async function compare(original, variant) {
  const before = await load(original)
  const after = await load(
    variant,
    new GLTFLoader().register(vectorPlugin).setMeshoptDecoder(MeshoptDecoder),
  )
  const a = before.parser.json
  const b = after.parser.json
  assert.ok(b.extensionsRequired.includes('KHR_meshopt_compression'))
  assert.ok(variant.length < original.length)
  for (const key of [
    'nodes',
    'scenes',
    'scene',
    'accessors',
    'meshes',
    'materials',
    'skins',
    'animations',
  ])
    assert.deepEqual(b[key], a[key], key)
  assert.equal(b.bufferViews.length, a.bufferViews.length)
  // Ask the production loader for the decoded bytes, including every animation
  // channel, morph target, skin weight, vertex attribute and ordered index.
  for (let i = 0; i < a.bufferViews.length; i++) {
    const expected = await before.parser.getDependency('bufferView', i)
    const actual = await after.parser.getDependency('bufferView', i)
    assert.ok(Buffer.from(expected).equals(Buffer.from(actual)), 'view ' + i)
  }
}

test('every parade variant decodes byte-for-byte in Three without changing the scene', async () => {
  for (const name of ['airmail', 'cloud', 'flamingo', 'georgy', 'keeper']) {
    const original = await source(name)
    await compare(original, await packModel(original))
  }
})

test('vector variants restore exact positions, normals, ordered indices and animations', async () => {
  for (const name of ['georgy', 'keeper']) {
    const original = await source(name)
    const variant = await packModel(original, true)
    const doc = JSON.parse(variant.subarray(20, 20 + variant.readUInt32LE(12)))
    assert.ok(doc.extensionsRequired.includes(vectors))
    await compare(original, variant)
  }
})

test('the gramophone keeps every part and its precise pivot in the production variant', async () => {
  const original = await readFile(new URL('../public/music/gramophone.glb', import.meta.url))
  await compare(original, await packModel(original))
})

test('the valley keeps every vertex and material, including padded quantized normals', async () => {
  for (const name of ['hamlet', 'laneway', 'range', 'woodland']) {
    const original = await readFile(new URL('../public/valley/' + name + '.glb', import.meta.url))
    await compare(original, await packModel(original, true))
  }
})

test('watch rebuilds replace variants without repacking generated files', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'weloveyolki-pack-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'guest.glb')
  const variant = join(dir, 'guest.meshopt.glb')
  const first = await source('cloud')
  await writeFile(file, first)
  await packParade(dir)
  const packed = await readFile(variant)
  await compare(first, packed)
  assert.deepEqual(await readFile(file), first)
  // An already compressed asset is outside this packer's supported layout.
  assert.equal(await packModel(packed), packed)
  const changed = await source('airmail')
  await writeFile(file, changed)
  await packParade(dir)
  await compare(changed, await readFile(variant))
  assert.deepEqual((await readdir(dir)).sort(), ['guest.glb', 'guest.meshopt.glb'])
})
test('buffer view order is independent of accessor and index order', async () => {
  const file = await source('cloud')
  const end = 20 + file.readUInt32LE(12)
  const doc = JSON.parse(file.subarray(20, end))
  doc.bufferViews.reverse()
  for (const accessor of doc.accessors)
    accessor.bufferView = doc.bufferViews.length - 1 - accessor.bufferView
  const json = Buffer.from(JSON.stringify(doc))
  assert.ok(json.length <= end - 20)
  file.fill(32, 20, end)
  json.copy(file, 20)
  await compare(file, await packModel(file))
})
