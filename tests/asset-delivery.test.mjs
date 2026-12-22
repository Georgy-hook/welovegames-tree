import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, readdir, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brotliCompressSync, brotliDecompressSync } from 'node:zlib'
import { precompress } from '../scripts/precompress.mjs'
import { createGameServer } from '../server/app.mjs'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'weloveyolki-delivery-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dir = join(root, 'dist')
  const cache = join(root, 'cache')
  const name = 'tree/test.glb'
  const file = join(dir, name)
  const raw = Buffer.from('glTF'.repeat(1024))
  await mkdir(join(dir, 'tree'), { recursive: true })
  await writeFile(file, raw)
  const build = () => precompress(dir, [name], cache)
  await build()
  return { root, cache, file, raw, build }
}

test('rebuilding repairs corrupt and stale cache entries and retires superseded bytes', async (t) => {
  const { cache, file, raw, build } = await fixture(t)
  const folder = join(cache, 'weloveyolki-br11')
  const [key] = await readdir(folder)
  const compressed = file + '.br'
  for (const bad of [Buffer.from('truncated'), brotliCompressSync(Buffer.alloc(raw.length))]) {
    await writeFile(join(folder, key), bad)
    await build()
    assert.deepEqual(brotliDecompressSync(await readFile(compressed)), raw)
    assert.deepEqual(await readFile(join(folder, key)), await readFile(compressed))
  }
  const changed = Buffer.alloc(raw.length, 7)
  await writeFile(file, changed)
  await build()
  assert.deepEqual(brotliDecompressSync(await readFile(compressed)), changed)
  const keys = await readdir(folder)
  assert.equal(keys.length, 1)
  assert.notEqual(keys[0], key)
})

async function serve(t) {
  const cwd = process.cwd()
  t.after(() => process.chdir(cwd))
  const assets = await fixture(t)
  process.chdir(assets.root)
  const app = createGameServer({ dbPath: ':memory:', twitch: () => false })
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  t.after(() => app.close())
  const url = 'http://127.0.0.1:' + app.server.address().port + '/tree/test.glb?v=1'
  return { ...assets, url }
}

test('asset negotiation respects preferences and falls back when sidecars are missing', async (t) => {
  const { url, file, raw } = await serve(t)
  const browser = 'gzip, deflate, br, zstd'
  async function check(accept, encoding) {
    const response = await fetch(url, { headers: { 'accept-encoding': accept } })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-encoding'), encoding)
    assert.equal(response.headers.get('content-type'), 'model/gltf-binary')
    assert.match(response.headers.get('cache-control'), /max-age=900\b/)
    assert.match(response.headers.get('vary'), /Accept-Encoding/i)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), raw)
  }
  await check(browser, 'br')
  await check('gzip, br;q=0', 'gzip')
  await check('gzip;q=0.1, br;q=0.5', 'br')
  await check('identity, br;q=0.5', null)
  await unlink(file + '.br')
  await check(browser, 'gzip')
  await check('gzip;q=0, br', null)
  await unlink(file + '.gz')
  await check(browser, null)
  const rejected = await fetch(url, { headers: { 'accept-encoding': 'br, identity;q=0' } })
  assert.equal(rejected.status, 406)
})

test('model validators survive identical builds but never cross encodings or content changes', async (t) => {
  const { url, file, raw, build } = await serve(t)
  const get = (encoding, headers = {}) =>
    fetch(url, {
      headers: { 'accept-encoding': encoding, 'cache-control': 'max-age=0', ...headers },
    })
  const tags = new Map()
  for (const encoding of ['br', 'gzip', 'identity']) {
    const response = await get(encoding)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), raw)
    tags.set(encoding, response.headers.get('etag'))
  }
  assert.equal(new Set(tags.values()).size, 3)
  await writeFile(file, raw)
  await build()
  for (const [encoding, tag] of tags) {
    const response = await get(encoding, {
      'if-none-match': '"other", W/' + tag,
      'if-modified-since': new Date(0).toUTCString(),
    })
    assert.equal(response.status, 304)
    assert.equal(response.headers.get('etag'), tag)
    assert.match(response.headers.get('vary'), /Accept-Encoding/i)
    assert.match(response.headers.get('cache-control'), /max-age=900\b/)
    assert.equal((await response.arrayBuffer()).byteLength, 0)
  }
  const fallback = await get('gzip', { 'if-none-match': tags.get('br') })
  assert.equal(fallback.status, 200)
  assert.deepEqual(Buffer.from(await fallback.arrayBuffer()), raw)
  const changed = Buffer.alloc(raw.length, 7)
  await writeFile(file, changed)
  await build()
  for (const [encoding, tag] of tags) {
    const response = await get(encoding, { 'if-none-match': tag })
    assert.equal(response.status, 200)
    assert.notEqual(response.headers.get('etag'), tag)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), changed)
    const rejected = await get(encoding, { 'if-match': tag })
    assert.equal(rejected.status, 412)
    assert.equal(rejected.headers.get('content-encoding'), null)
    assert.equal(rejected.headers.get('cache-control'), 'no-store')
  }
  await writeFile(file, 'tiny')
  await build()
  const tiny = await get('gzip, br')
  assert.equal(tiny.headers.get('content-encoding'), null)
  assert.equal(await tiny.text(), 'tiny')
})
