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
  for (const name of files) {
    const raw = await readFile('dist/assets/' + name)
    const get = (accept, headers = {}) =>
      fetch(origin + '/assets/' + name, { headers: { 'accept-encoding': accept, ...headers } })
    for (const [accept, encoding] of [
      ['identity', null],
      ['br, gzip', 'br'],
      ['br;q=0, gzip', 'gzip'],
    ]) {
      const response = await get(accept)
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('content-encoding'), raw.length >= 1024 ? encoding : null)
      assert.match(response.headers.get('content-type'), name.endsWith('.js') ? /javascript/ : /css/)
      assert.match(response.headers.get('vary'), /Accept-Encoding/i)
      assert.match(response.headers.get('cache-control'), /immutable/)
      // fetch automatically decodes the wire format.
      assert.ok(Buffer.from(await response.arrayBuffer()).equals(raw), name)
      const revalidated = await get(accept, {
        'if-none-match': response.headers.get('etag'),
        'cache-control': 'max-age=0',
      })
      assert.equal(revalidated.status, 304)
    }
    const partial = await get('br, gzip', { range: 'bytes=0-9' })
    assert.equal(partial.status, 206)
    assert.equal(partial.headers.get('content-encoding'), null)
    assert.ok(Buffer.from(await partial.arrayBuffer()).equals(raw.subarray(0, 10)))
  }
  console.log('Checked compression, cache, MIME and byte ranges for', files.length, 'assets')
} finally {
  await app.close()
}
