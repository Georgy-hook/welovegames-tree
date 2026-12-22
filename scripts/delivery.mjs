// Exercise the real production server and the files created by Vite.
import { once } from 'node:events'
import { readdir, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { createGameServer } from '../server/app.mjs'

const app = createGameServer({ dbPath: ':memory:', twitch: () => false })
app.server.listen(0, '127.0.0.1')
await once(app.server, 'listening')
try {
  const origin = 'http://127.0.0.1:' + app.server.address().port
  const files = (await readdir('dist/assets')).filter((name) => /\.(js|css)$/.test(name))
  assert.ok(files.some((name) => name.endsWith('.js')) && files.some((name) => name.endsWith('.css')))
  const models = (await readdir('dist/parade')).filter((name) => name.endsWith('.glb'))
  for (const name of ['airmail', 'flamingo', 'georgy', 'keeper', 'cloud'])
    assert.ok(models.includes(name + '.glb'), name)
  const modelPaths = [
    ...models.map((name) => 'parade/' + name),
    'music/gramophone.glb',
    'tree/baubles.glb',
    'tree/baubles-small.glb',
    'tree/toppers.glb',
    'tree/presents.glb',
  ]
  const paths = [...files.map((name) => 'assets/' + name), ...modelPaths]
  for (const name of paths) {
    const model = name.endsWith('.glb')
    const raw = await readFile('dist/' + name)
    const get = (accept, headers = {}) =>
      fetch(origin + '/' + name, { headers: { 'accept-encoding': accept, ...headers } })
    for (const [accept, encoding] of [
      ['identity', null],
      ['br, gzip', 'br'],
      ['br;q=0, gzip', 'gzip'],
    ]) {
      const response = await get(accept)
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('content-encoding'), raw.length >= 1024 ? encoding : null)
      assert.match(
        response.headers.get('content-type'),
        model ? /^model\/gltf-binary$/ : name.endsWith('.js') ? /javascript/ : /css/,
      )
      assert.match(response.headers.get('vary'), /Accept-Encoding/i)
      if (model) {
        assert.match(response.headers.get('cache-control'), /max-age=900\b/)
        assert.doesNotMatch(response.headers.get('cache-control'), /immutable/)
        if (encoding) assert.ok(Number(response.headers.get('content-length')) < raw.length)
      } else assert.match(response.headers.get('cache-control'), /immutable/)
      // fetch automatically decodes the wire format.
      assert.ok(Buffer.from(await response.arrayBuffer()).equals(raw), name)
      const revalidated = await get(accept, {
        'if-none-match': response.headers.get('etag'),
        'cache-control': 'max-age=0',
      })
      assert.equal(revalidated.status, 304)
      assert.match(revalidated.headers.get('vary'), /Accept-Encoding/i)
    }
    const partial = await get('br, gzip', { range: 'bytes=0-9' })
    assert.equal(partial.status, 206)
    assert.match(partial.headers.get('vary'), /Accept-Encoding/i)
    assert.equal(partial.headers.get('content-range'), `bytes 0-9/${raw.length}`)
    assert.equal(partial.headers.get('content-encoding'), null)
    assert.ok(Buffer.from(await partial.arrayBuffer()).equals(raw.subarray(0, 10)))
    if (model) {
      const bad = await get('br', { range: `bytes=${raw.length}-` })
      assert.equal(bad.status, 416)
      assert.equal(bad.headers.get('content-range'), `bytes */${raw.length}`)
      const head = await fetch(origin + '/' + name, {
        method: 'HEAD',
        headers: { 'accept-encoding': 'br' },
      })
      assert.equal(head.status, 200)
      assert.equal(head.headers.get('content-encoding'), 'br')
      assert.equal(head.headers.get('content-type'), 'model/gltf-binary')
      const fallback = await get('identity', { 'if-none-match': head.headers.get('etag') })
      assert.equal(fallback.status, 200)
      assert.ok(Buffer.from(await fallback.arrayBuffer()).equals(raw))
    }
  }
  console.log(
    'Checked compression, cache, MIME and byte ranges for',
    files.length,
    'assets and',
    modelPaths.length,
    'models',
  )
} finally {
  await app.close()
}
