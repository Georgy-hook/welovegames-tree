import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { crc32 } from 'node:zlib'
import { io } from 'socket.io-client'
import sharp from 'sharp'
import { createGameServer } from '../server/app.mjs'
import { renderPaint } from '../server/paint.mjs'
import {
  PAINT_SIZE,
  PAINT_WIDTH,
  PAINT_PRICE,
  PAINT_MAX,
  paintUrl,
  paintShapes,
  isPaint,
  isSurface,
  isPaintUrl,
  isSurfaceUrl,
  paintEntry,
} from '../shared/paint.mjs'

const asset = fileURLToPath(new URL('../public/art/toy1.webp', import.meta.url))
const url = (buffer, format = 'png') => 'data:image/' + format + ';base64,' + buffer.toString('base64')
const request = (requestId, image) => ({
  type: 'paint',
  requestId,
  image,
  shape: 'heart',
  price: PAINT_PRICE,
})

// Test transparency using actual pixels from a bundled ornament and clear padding.
async function sample(inset) {
  const one = await sharp(asset)
    .extract({ left: inset, top: inset, width: 1, height: 1 })
    .ensureAlpha()
    .png()
    .toBuffer()
  const half = PAINT_SIZE / 2
  return sharp(one)
    .extend({
      left: half,
      top: half,
      right: half - 1,
      bottom: half - 1,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer()
}
const [dot, blank] = await Promise.all([sample(151), sample(0)])

function insertChunk(data, type, extra) {
  const chunk = Buffer.alloc(extra.length + 12)
  chunk.writeUInt32BE(extra.length)
  chunk.write(type, 4, 'ascii')
  extra.copy(chunk, 8)
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4)
  // After the IHDR, before any pixels.
  return Buffer.concat([data.subarray(0, 33), chunk, data.subarray(33)])
}

async function fixture(t) {
  const app = createGameServer({ dbPath: ':memory:', twitch: () => false })
  const sockets = []
  t.after(async () => {
    for (const socket of sockets) socket.close()
    await app.close()
  })
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const base = 'http://127.0.0.1:' + app.server.address().port
  const connect = async (user, transport = 'websocket') => {
    const socket = io(base, {
      extraHeaders: { Cookie: 'wlgtree=' + user.token },
      transports: [transport],
      forceNew: true,
      reconnection: false,
    })
    sockets.push(socket)
    await once(socket, 'state', { signal: t.signal })
    return {
      socket,
      act: (a) => socket.timeout(4000).emitWithAck('act', a),
      receipt: (id) => socket.timeout(4000).emitWithAck('paint:receipt', id),
    }
  }
  return { store: app.store, connect, base }
}

test('the image service accepts one visible pixel and solid colours, strips metadata and rejects empty, malformed or animated input', async () => {
  const marked = await sharp(dot)
    .withExif({ IFD0: { Artist: 'Private' } })
    .png()
    .toBuffer()
  assert.ok((await sharp(marked).metadata()).exif)
  const rendered = await renderPaint(url(marked))
  const meta = await sharp(rendered).metadata()
  assert.equal(meta.width, 384)
  assert.equal(meta.height, 384)
  assert.equal(meta.format, 'webp')
  assert.equal(meta.hasAlpha, true)
  assert.equal(meta.exif, undefined)
  const rgba = (image) => sharp(image).ensureAlpha().raw().toBuffer()
  assert.deepEqual(await rgba(rendered), await rgba(dot))
  const opaque = await sharp(dot).flatten().webp().toBuffer()
  assert.ok(await renderPaint(url(opaque, 'webp')))
  const animated = await sharp([dot, blank], { join: { animated: true } })
    .webp({ delay: [120, 120] })
    .toBuffer()
  assert.equal((await sharp(animated).metadata()).pages, 2)
  const apng = insertChunk(dot, 'acTL', Buffer.from([0, 0, 0, 2, 0, 0, 0, 0]))
  const broken = Buffer.from(dot)
  broken[broken.length - 1] ^= 1
  const wrongSize = await sharp(dot)
    .resize(PAINT_SIZE - 1, PAINT_SIZE, { fit: 'fill' })
    .png()
    .toBuffer()
  const large = await sharp(dot)
    .resize(PAINT_SIZE + 1, PAINT_SIZE + 1)
    .png()
    .toBuffer()
  const small = await sharp(dot).resize(1, 1).png().toBuffer()
  for (const data of [
    '',
    null,
    [],
    {},
    url(blank),
    url(await sharp(blank).webp().toBuffer(), 'webp'),
    url(wrongSize),
    url(small),
    url(large),
    url(dot, 'jpeg'),
    url(dot, 'webp'),
    url(opaque),
    url(animated, 'webp'),
    url(apng),
    url(broken),
    url(dot) + '==',
    url(dot) + '\n',
    url(dot).replace('base64', 'foo'),
    url(dot.subarray(0, 70)),
    url(Buffer.concat([dot, dot])),
    url(Buffer.from('not an image')),
    'https://example.test/untrusted.png',
    'data:image/png;base64,' + '0'.repeat(PAINT_MAX),
  ])
    assert.equal(await renderPaint(data), undefined)
})

test(
  'one purchase across tabs, private recovery, cache revalidation and immediate retirement after sale',
  { timeout: 12000 },
  async (t) => {
    const { store, connect, base } = await fixture(t)
    const user = store.login().result,
      other = store.login().result
    store.reward(user.id, PAINT_PRICE - 150)
    const [a, b, c] = await Promise.all([connect(user), connect(user), connect(other)])
    const act = request('same-gesture', url(dot))
    const states = []
    b.socket.on('state', (state) => states.push(state))
    const posted = a.act(act)
    // A receipt check may arrive on the next frame before decoding finishes.
    const recovery = a.receipt(act.requestId)
    const [purchase, retry, check] = await Promise.all([posted, b.act(act), recovery])
    assert.equal(purchase.ok, true)
    assert.deepEqual(retry, purchase)
    assert.deepEqual(check, purchase)
    assert.deepEqual(await b.receipt(act.requestId), purchase)
    assert.deepEqual(await c.receipt(act.requestId), { ok: true, result: null })
    assert.deepEqual(await a.receipt({ requestId: act.requestId }), { ok: false, error: 'INVALID' })
    assert.deepEqual(await a.socket.timeout(2000).emitWithAck('paint:receipt'), {
      ok: false,
      error: 'INVALID',
    })
    assert.deepEqual(await a.act({ ...act, shape: 'star' }), { ok: false, error: 'INVALID' })
    const toy = purchase.result
    assert.equal(states.length, 1)
    assert.equal(states[0].me.items.at(-1).key, toy.key)
    assert.equal(states[0].me.coins, 0)
    assert.doesNotMatch(JSON.stringify([...states, purchase]), /data:image|;base64,/)
    const href = base + paintUrl(toy.key)
    const first = await fetch(href)
    assert.equal(first.status, 200)
    assert.match(first.headers.get('cache-control'), /public.*must-revalidate/)
    assert.equal(first.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(first.headers.get('content-type'), 'image/webp')
    const etag = first.headers.get('etag')
    assert.ok(etag)
    const bytes = Buffer.from(await first.arrayBuffer())
    assert.deepEqual(bytes, Buffer.from(store.painting(toy.key.slice(6))))
    assert.equal((await sharp(bytes).metadata()).format, 'webp')
    const options = { headers: { 'cache-control': 'max-age=0', 'if-none-match': etag } }
    const hit = await fetch(href, options)
    assert.equal(hit.status, 304)
    assert.equal((await hit.arrayBuffer()).byteLength, 0)
    assert.equal((await fetch(href, { method: 'HEAD' })).status, 200)
    assert.equal((await fetch(href + '.png')).status, 404)
    assert.equal((await fetch(base + '/api/paint/fake.webp')).status, 404)
    assert.ok((await a.act({ type: 'place', id: toy.id, x: 0.5, y: 0.55 })).ok)
    const view = await (await fetch(base + '/api/tree/' + user.id)).json()
    assert.equal(view.items[0].key, toy.key)
    assert.doesNotMatch(JSON.stringify(view), /data:image|;base64,/)
    assert.ok((await a.act({ type: 'sell', id: toy.id })).ok)
    const sold = await fetch(href, options)
    assert.equal(sold.status, 404)
    assert.equal(sold.headers.get('cache-control'), 'no-store')
    assert.equal(sold.headers.get('etag'), null)
    assert.equal((await fetch(href)).status, 404)
    assert.deepEqual(await a.receipt(act.requestId), purchase)
    assert.deepEqual(await a.act(act), purchase)
    assert.ok(!store.me(user.id).items.some((item) => item.key === toy.key))
    assert.equal(store.me(user.id).coins, 225)
  },
)

test(
  'PNG near 150000 chars fits polling, WebP fits WebSocket; failed uploads do not charge or create receipts',
  { timeout: 12000 },
  async (t) => {
    const { store, connect, base } = await fixture(t)
    const user = store.login().result
    const viewer = store.login().result
    store.reward(user.id, 2 * PAINT_PRICE - 150)
    const a = await connect(user, 'polling')
    const b = await connect(user)
    const c = await connect(viewer)
    const bad = request('invalid', url(blank))
    assert.deepEqual(await a.act(bad), { ok: false, error: 'PAINT' })
    assert.deepEqual(await a.receipt(bad.requestId), { ok: true, result: null })
    assert.deepEqual(await b.act({ ...bad, price: 0 }), { ok: false, error: 'PAINT_PRICE' })
    assert.deepEqual(await b.act({ ...bad, image: url(dot).padEnd(PAINT_MAX + 1, 'A') }), {
      ok: false,
      error: 'PAINT',
    })
    assert.equal(store.me(user.id).coins, 2 * PAINT_PRICE)
    // Ancillary metadata exercises the wire limit without increasing image dimensions.
    const text = Buffer.alloc(Math.floor((PAINT_MAX - 22) / 4) * 3 - dot.length - 12, 65)
    text.write('Note\0')
    const nearLimit = url(insertChunk(dot, 'tEXt', text))
    assert.ok(nearLimit.length <= PAINT_MAX && nearLimit.length >= PAINT_MAX - 3)
    const png = await a.act(request('limit', nearLimit))
    assert.equal(png.ok, true, png.error)
    assert.ok(store.painting(png.result.key.slice(6)).byteLength < 2048)
    const webp = await sharp(dot).webp().toBuffer()
    const made = await b.act(request('webp', url(webp, 'webp')))
    assert.ok(made.ok, made.error)
    assert.notEqual(png.result.key, made.result.key)
    assert.equal(store.me(user.id).coins, 0)
    assert.deepEqual(await c.receipt('webp'), { ok: true, result: null })
    const share = { type: 'share', id: made.result.id }
    assert.ok((await b.act(share)).ok)
    assert.ok((await b.act({ type: 'sell', id: made.result.id })).ok)
    assert.equal(store.world().items[0].key, made.result.key)
    const urlOfCopy = base + paintUrl(made.result.key)
    assert.equal((await fetch(urlOfCopy)).status, 200)
  },
)

test(
  'a session closed while a canvas is decoding cannot charge either account',
  { timeout: 8000 },
  async (t) => {
    const { store, connect, base } = await fixture(t)
    const user = store.login().result
    store.reward(user.id, PAINT_PRICE - 150)
    const a = await connect(user)
    const before = store.me(user.id)
    const prepared = Promise.withResolvers(),
      proceed = Promise.withResolvers()
    const original = store.preparePaint
    t.mock.method(store, 'preparePaint', async (id, action) => {
      const upload = await original(id, action)
      prepared.resolve()
      await proceed.promise
      return upload
    })
    t.after(() => proceed.resolve())
    const pending = a.act(request('interrupted', url(dot))).catch(() => null)
    await prepared.promise
    const headers = { Cookie: 'wlgtree=' + user.token }
    assert.equal((await fetch(base + '/api/logout', { method: 'POST', headers })).status, 200)
    const replacement = await (await fetch(base + '/api/session', { method: 'POST', headers })).json()
    assert.notEqual(replacement.me.id, user.id)
    proceed.resolve()
    await pending
    await new Promise(setImmediate)
    assert.deepEqual(store.me(user.id), { ...before, online: false })
    assert.equal(store.paintReceipt(user.id, 'interrupted'), null)
    assert.equal(store.me(replacement.me.id).coins, 150)
  },
)

test(
  'paint uploads preserve all six shapes and do not interfere with an avatar or another player',
  { timeout: 8000 },
  async (t) => {
    const { store, connect, base } = await fixture(t)
    const users = paintShapes.map(() => store.login().result)
    const tabs = await Promise.all(users.map((connectUser) => connect(connectUser)))
    for (const user of users) store.reward(user.id, PAINT_PRICE - 150)
    const image = url(dot)
    const avatar = tabs[0].act({
      type: 'profile',
      name: 'Winter Studio',
      avatar: image,
      requestId: 'upload',
    })
    const result = await Promise.all(
      tabs.map((tab, i) => tab.act({ ...request('across-accounts', image), shape: paintShapes[i] })),
    )
    assert.equal((await avatar).ok, true)
    const keys = new Set()
    for (const [i, { ok, result: item }] of result.entries()) {
      assert.equal(ok, true)
      assert.equal(item.shape, paintShapes[i])
      assert.equal(store.me(users[i].id).coins, 0)
      assert.deepEqual(store.me(users[i].id).items.at(-1), item)
      assert.deepEqual(await tabs[i].receipt('across-accounts'), { ok: true, result: item })
      keys.add(item.key)
    }
    assert.equal(keys.size, paintShapes.length)
    const profile = store.me(users[0].id)
    assert.equal(profile.name, 'Winter Studio')
    const photo = await fetch(base + profile.avatar)
    assert.equal(photo.status, 200)
    assert.equal((await sharp(Buffer.from(await photo.arrayBuffer())).metadata()).width, 128)
    const response = await fetch(base + '/api/session', {
      method: 'POST',
      headers: { Cookie: 'wlgtree=' + users[0].token },
    })
    const state = await response.json()
    assert.equal(state.me.items.at(-1).key, result[0].result.key)
    assert.ok(!JSON.stringify(state).includes(result[1].result.key))
    assert.doesNotMatch(JSON.stringify(state), /data:image|;base64,/)
  },
)

test('only canonical keys address either a square painting or the full glass surface', () => {
  const uuid = '3a2eb32c-79d9-4c7a-a87a-e7d8f7800abf'
  const t = (_, en) => en
  for (const surface of [false, true]) {
    const resource = (surface ? 's' : '') + uuid
    const key = 'paint_' + resource
    const path = '/api/paint/' + resource + '.webp'
    assert.ok(isPaint(key) && isPaintUrl(path))
    assert.equal(isSurface(key), surface)
    assert.equal(isSurfaceUrl(path), surface)
    assert.equal(paintUrl(key), path)
    const entry = paintEntry(key, t)
    assert.equal(entry.surface, surface || undefined)
    assert.equal(entry.image, path)
    assert.equal(entry.price, 450)
    for (const bad of [
      path + '?surface=1',
      path + '#s',
      'https://example.test' + path,
      path.replace('/paint/', '/paint/%73'),
      path + '/../foo.webp',
      key,
      null,
    ]) {
      assert.equal(isPaintUrl(bad), false)
      assert.equal(isSurfaceUrl(bad), false)
    }
  }
  for (const key of [
    'paint_ss' + uuid,
    'paint_S' + uuid,
    'paint_s' + uuid + '.webp',
    'paint_s' + uuid + '?s',
    'paint_s',
    null,
    {},
  ]) {
    assert.equal(isPaint(key), false)
    assert.equal(isSurface(key), false)
    assert.equal(paintUrl(key), '')
    assert.equal(paintEntry(key, t), null)
  }
})

test('the 2:1 raster keeps both seam columns and every alpha value, with no crop, mirror or square fallback', async () => {
  assert.equal(PAINT_SIZE, 384)
  assert.equal(PAINT_WIDTH, 768)
  const data = await sharp(asset)
    .extract({ left: 128, top: 150, width: 68, height: 1 })
    .resize(PAINT_WIDTH, 1, { fit: 'fill', kernel: 'nearest' })
    .png()
    .toBuffer()
  const wide = await sharp(data)
    .extend({ top: 112, bottom: PAINT_SIZE - 113, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer()
  const rgba = (bytes) => sharp(bytes).ensureAlpha().raw().toBuffer()
  const expected = await rgba(wide)
  const first = 112 * PAINT_WIDTH * 4
  const last = first + (PAINT_WIDTH - 1) * 4
  assert.notDeepEqual(expected.subarray(first, first + 4), expected.subarray(last, last + 4))
  const webp = await sharp(wide).webp({ lossless: true }).toBuffer()
  for (const input of [url(wide), url(webp, 'webp')]) {
    assert.equal(await renderPaint(input), undefined)
    const output = await renderPaint(input, true)
    const meta = await sharp(output).metadata()
    assert.equal(meta.format, 'webp')
    assert.equal(meta.width, 768)
    assert.equal(meta.height, 384)
    assert.deepEqual(await rgba(output), expected)
  }
  const empty = await sharp(blank).resize(PAINT_WIDTH, PAINT_SIZE, { fit: 'fill' }).png().toBuffer()
  const animated = await sharp([wide, empty], { join: { animated: true } })
    .webp({ delay: [120, 120] })
    .toBuffer()
  assert.equal(await renderPaint(url(empty), true), undefined)
  assert.equal(await renderPaint(url(animated, 'webp'), true), undefined)
  assert.equal(await renderPaint(url(dot), true), undefined)
  assert.equal(await renderPaint(url(wide), 'true'), undefined)
  assert.equal(await renderPaint(url(wide).padEnd(PAINT_MAX + 1, 'A'), true), undefined)
  for (const [w, h] of [
    [384, 768],
    [767, 384],
    [769, 384],
    [768, 383],
    [768, 385],
  ]) {
    const wrong = await sharp(wide).resize(w, h, { fit: 'fill' }).png().toBuffer()
    assert.equal(await renderPaint(url(wrong), true), undefined)
  }
})

test(
  'surface retries, cash and UUID routes are isolated from old squares, including cached requests',
  { timeout: 10000 },
  async (t) => {
    const { store, connect, base } = await fixture(t)
    const user = store.login().result
    store.reward(user.id, 2 * PAINT_PRICE - 150)
    const [a, b] = await Promise.all([connect(user), connect(user)])
    const artwork = await sharp(dot)
      .extend({ left: PAINT_SIZE, background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer()
    const surface = { ...request('surface', url(artwork)), surface: true }
    const square = request('square', url(dot))
    const [newer, retry, older] = await Promise.all([a.act(surface), b.act(surface), a.act(square)])
    assert.equal(newer.ok, true, newer.error)
    assert.equal(older.ok, true, older.error)
    assert.deepEqual(retry, newer)
    assert.deepEqual(await b.receipt('surface'), newer)
    assert.deepEqual(await a.receipt('square'), older)
    assert.equal(store.me(user.id).coins, 0)
    assert.ok(isSurface(newer.result.key))
    assert.equal(isSurface(older.result.key), false)
    for (const result of [newer.result, older.result]) {
      const wrapped = isSurface(result.key)
      const id = result.key.slice(6)
      const other = wrapped ? id.slice(1) : 's' + id
      const href = base + paintUrl(result.key)
      const alternate = base + '/api/paint/' + other + '.webp'
      assert.ok(store.hasPainting(id))
      assert.equal(store.hasPainting(other), false)
      const image = await fetch(href)
      assert.equal(image.status, 200)
      const tag = image.headers.get('etag')
      assert.equal(tag, '"' + id + '"')
      const bytes = Buffer.from(await image.arrayBuffer())
      assert.equal((await sharp(bytes).metadata()).width, wrapped ? 768 : 384)
      const headers = { 'cache-control': 'max-age=0', 'if-none-match': tag }
      assert.equal((await fetch(href, { headers })).status, 304)
      assert.equal((await fetch(alternate)).status, 404)
      const unknown = await fetch(alternate, {
        headers: { ...headers, 'if-none-match': '"' + other + '"' },
      })
      assert.equal(unknown.status, 404)
      assert.equal(unknown.headers.get('etag'), null)
      assert.equal(unknown.headers.get('cache-control'), 'no-store')
      assert.equal(
        (await fetch(href, { headers: { ...headers, 'if-none-match': '"' + other + '"' } })).status,
        200,
      )
      assert.ok((await a.act({ type: 'sell', id: result.id })).ok)
      assert.equal((await fetch(href, { headers })).status, 404)
    }
    assert.equal(store.me(user.id).coins, 450)
  },
)
