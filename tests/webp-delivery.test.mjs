import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { buildWebpTags } from '../server/webp-tags.mjs'
import { createGameServer } from '../server/app.mjs'

async function fixture(t) {
  const cwd = process.cwd()
  const root = await mkdtemp(join(tmpdir(), 'webp-delivery-'))
  process.chdir(root)
  let app
  t.after(async () => {
    if (app) await app.close()
    process.chdir(cwd)
    await rm(root, { recursive: true, force: true })
  })
  const path = 'dist/hud/still/bag.webp'
  await mkdir('dist/hud/still', { recursive: true })
  async function build(bytes, date) {
    await writeFile(path, bytes)
    await utimes(path, date, date)
    await buildWebpTags('dist')
  }
  async function start() {
    if (app) await app.close()
    app = createGameServer({ dbPath: ':memory:', twitch: () => false })
    app.server.listen(0, '127.0.0.1')
    await once(app.server, 'listening')
  }
  function get(headers = {}, file = 'bag') {
    const url = 'http://127.0.0.1:' + app.server.address().port + '/hud/still/' + file + '.webp?v=1'
    return fetch(url, { headers: { 'cache-control': 'max-age=0', ...headers } })
  }
  return { path, build, start, get }
}

test('Public WebP keeps its strong tag across builds and still supports ranges', async (t) => {
  const { build, start, get } = await fixture(t)
  await build('abcd', 1000000000)
  await start()
  const first = await get()
  const tag = first.headers.get('etag')
  assert.match(tag, /^"[\w-]{43}"$/)
  assert.equal(await first.text(), 'abcd')
  await build('abcd', 1100000000)
  await start()
  const cached = await get({
    'if-none-match': tag,
    'if-modified-since': first.headers.get('last-modified'),
  })
  assert.equal(cached.status, 304)
  assert.equal(cached.headers.get('etag'), tag)
  assert.match(cached.headers.get('cache-control'), /max-age=900\b/)
  assert.equal(await cached.text(), '')
  const partial = await get({ range: 'bytes=1-2', 'if-range': tag })
  assert.equal(partial.status, 206)
  assert.equal(partial.headers.get('content-range'), 'bytes 1-2/4')
  assert.equal(await partial.text(), 'bc')
  await build('efgh', 1100000000)
  await start()
  const changed = await get({ 'if-none-match': tag })
  assert.equal(changed.status, 200)
  assert.notEqual(changed.headers.get('etag'), tag)
  assert.equal(await changed.text(), 'efgh')
})

test('Stale, absent and unreadable indexes never hide edits or block unknown files', async (t) => {
  const { path, build, start, get } = await fixture(t)
  await build('abcd', 1000000000)
  await start()
  const first = await get()
  const headers = { 'if-none-match': first.headers.get('etag') }
  assert.equal(await first.text(), 'abcd')
  async function check(file, body) {
    const response = await get(headers, file)
    assert.equal(response.status, 200)
    assert.match(response.headers.get('etag'), /^W\//)
    assert.equal(await response.text(), body)
  }
  await writeFile('dist/hud/still/extra.webp', 'more')
  await check('extra', 'more')
  await utimes(path, 1200000000, 1200000000)
  await check('bag', 'abcd')
  await rm(path)
  await writeFile(path, 'efgh')
  await utimes(path, 1000000000, 1000000000)
  await check('bag', 'efgh')
  await build('efgh', 1000000000)
  const index = 'dist/.webp-tags-v1.json'
  const data = JSON.parse(await readFile(index, 'utf8'))
  Object.values(data.entries)[0][1] = headers['if-none-match'].slice(1, -1)
  await writeFile(index, JSON.stringify(data))
  await start()
  await check('bag', 'efgh')
  await writeFile(index, '{')
  await start()
  await check('bag', 'efgh')
  await rm(index)
  await start()
  await check('bag', 'efgh')
})
