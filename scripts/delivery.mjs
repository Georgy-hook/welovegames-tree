// Exercise the real production server and the files created by Vite.
import { once } from 'node:events'
import { readdir, readFile, stat } from 'node:fs/promises'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { createGameServer } from '../server/app.mjs'
import { buildBroadcast } from './broadcast.mjs'

const app = createGameServer({ dbPath: ':memory:', twitch: () => false })
app.server.listen(0, '127.0.0.1')
await once(app.server, 'listening')
try {
  const origin = 'http://127.0.0.1:' + app.server.address().port
  // Preview crawlers do not run the app. Follow the actual image metadata
  // through the production handler without opening the public website.
  const page = await (await fetch(origin + '/')).text()
  const meta = new Map(
    [...page.matchAll(/<meta\s+(?:property|name)="([^"]+)"\s+content="([^"]+)"/g)].map(
      ([, key, value]) => [key, value],
    ),
  )
  const card = new URL(meta.get('og:image'))
  assert.equal(card.origin, new URL(meta.get('og:url')).origin)
  assert.equal(card.protocol, 'https:')
  assert.equal(meta.get('twitter:image'), card.href)
  assert.equal(meta.get('twitter:card'), 'summary_large_image')
  for (const key of ['title', 'image:alt']) {
    assert.match(meta.get('og:' + key), /WELOVEYOLKI.*WELOVEGAMES/)
    assert.equal(meta.get('twitter:' + key), meta.get('og:' + key))
  }
  const image = await fetch(origin + card.pathname + card.search)
  assert.equal(image.status, 200)
  assert.equal(image.headers.get('content-type'), 'image/jpeg')
  assert.equal(meta.get('og:image:type'), image.headers.get('content-type'))
  const data = Buffer.from(await image.arrayBuffer())
  assert.ok(data.equals(await readFile('public' + card.pathname)))
  // A truncated JPEG may still have readable headers.
  const preview = sharp(data, { failOn: 'warning' })
  const info = await preview.metadata()
  assert.equal(info.format, 'jpeg')
  assert.deepEqual([info.width, info.height], [1200, 630])
  await preview.raw().toBuffer()
  assert.equal(String(info.width), meta.get('og:image:width'))
  assert.equal(String(info.height), meta.get('og:image:height'))
  console.log('Verified WELOVEYOLKI link preview', info.width, info.height, data.length)
  const files = (await readdir('dist/assets')).filter((name) => /\.(js|css)$/.test(name))
  assert.ok(files.some((name) => name.endsWith('.js')) && files.some((name) => name.endsWith('.css')))
  const models = (await readdir('dist/parade')).filter((name) => name.endsWith('.glb'))
  const valley = ['valley/hamlet', 'valley/laneway', 'valley/range', 'valley/woodland', 'valley/snow']
  // A missing packed file silently falls back to the original in the browser.
  // Check that both deployed encodings actually save bytes on the wire.
  for (const model of [
    'parade/airmail',
    'parade/flamingo',
    'parade/georgy',
    'parade/keeper',
    'parade/cloud',
    'music/gramophone',
    ...valley,
  ]) {
    for (const suffix of ['.glb', '.glb.br', '.glb.gz']) {
      const original = await stat('dist/' + model + suffix)
      const packed = await stat('dist/' + model + '.meshopt' + suffix)
      assert.ok(packed.size < original.size, model + suffix + ' has no transfer saving')
    }
  }
  for (const actor of ['georgy', 'keeper']) {
    for (const suffix of ['.br', '.gz']) {
      const current = await stat('dist/parade/' + actor + '.meshopt.glb' + suffix)
      const vectors = await stat('dist/parade/' + actor + '.v1.meshopt.glb' + suffix)
      assert.ok(vectors.size < current.size, actor + suffix + ' vector stream regressed')
    }
  }
  const modelPaths = [
    ...models.map((name) => 'parade/' + name),
    ...valley.flatMap((path) => [path + '.glb', path + '.meshopt.glb']),
    'music/gramophone.glb',
    'music/gramophone.meshopt.glb',
    'tree/baubles.glb',
    'tree/baubles-detail.glb',
    'tree/baubles-small.glb',
    'tree/toppers.glb',
    ...['gold', 'ice', 'ruby', 'moon', 'aurora', 'crown', 'community'].map(
      (name) => 'tree/top-' + name + '.glb',
    ),
    'tree/presents.glb',
  ]
  const previewURL = await fetch(origin + '/broadcast.html?lang=en')
  assert.equal(previewURL.status, 200)
  assert.equal(await previewURL.text(), await buildBroadcast())
  const paths = [
    '',
    'index.html',
    'broadcast.html',
    ...files.map((name) => 'assets/' + name),
    ...modelPaths,
  ]
  for (const name of paths) {
    const model = name.endsWith('.glb')
    const html = !name || name.endsWith('.html')
    const raw = await readFile('dist/' + (name || 'index.html'))
    const get = (accept, headers = {}) =>
      fetch(origin + '/' + name, { headers: { 'accept-encoding': accept, ...headers } })
    for (const [accept, encoding] of [
      ['identity', null],
      ['gzip, deflate, br, zstd', 'br'],
      ['br;q=0.5, gzip;q=1', 'gzip'],
      ['br;q=0, gzip', 'gzip'],
    ]) {
      const response = await get(accept)
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('content-encoding'), raw.length >= 1024 ? encoding : null)
      assert.match(
        response.headers.get('content-type'),
        html
          ? /^text\/html/
          : model
            ? /^model\/gltf-binary$/
            : name.endsWith('.js')
              ? /javascript/
              : /css/,
      )
      assert.match(response.headers.get('vary'), /Accept-Encoding/i)
      if (html) assert.equal(response.headers.get('cache-control'), 'no-cache')
      else if (model) {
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
