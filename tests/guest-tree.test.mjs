import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createGameServer } from '../server/app.mjs'
import { treeLimit } from '../shared/ornaments.mjs'
import { fetchTree } from '../src/guestRefresh.js'
import { growth } from '../src/tree/growth.js'
import { arrange } from '../src/tree/layout.js'

async function fixture(t) {
  const game = createGameServer({ dbPath: ':memory:', twitch: () => false, percent: () => 99 })
  t.after(() => game.close())
  game.server.listen(0, '127.0.0.1')
  await once(game.server, 'listening')
  const origin = 'http://127.0.0.1:' + game.server.address().port
  const { store } = game
  const id = store.login().result.id
  const get = (player = id, tag, encoding = 'identity') =>
    fetch(origin + '/api/tree/' + player, {
      headers: { 'Accept-Encoding': encoding, ...(tag && { 'If-Tree-Items': tag }) },
    })
  return { origin, store, id, get }
}

const publicJSON = (snapshot) => JSON.parse(JSON.stringify(snapshot))

test('guest validators cover owner, placement, shape and sharing but not profile or rotation', async (t) => {
  const { store, id, get } = await fixture(t)
  const visitor = store.login().result.id
  const empty = await get()
  assert.equal(empty.headers.get('X-Tree-Items'), null)
  assert.equal(empty.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await empty.json(), publicJSON(store.tree(id)))

  const toy = store.me(id).items[0].id
  const place = { type: 'place', id: toy, x: 0.5, y: 0.55, shape: 'round' }
  store.act(id, place)
  const full = await get()
  const tag = full.headers.get('X-Tree-Items')
  assert.match(tag, /^[A-Za-z0-9_-]{43}$/)
  assert.match(full.headers.get('vary'), /If-Tree-Items/i)
  assert.deepEqual(await full.json(), publicJSON(store.tree(id)))
  store.act(visitor, { ...place, id: store.me(visitor).items[0].id })
  const wrong = await get(visitor, tag)
  assert.notEqual(wrong.headers.get('X-Tree-Items'), tag)
  assert.deepEqual(await wrong.json(), publicJSON(store.tree(visitor)))
  const missing = await get('missing', tag)
  assert.equal(missing.status, 404)
  assert.deepEqual(await missing.json(), { error: 'TARGET' })

  store.act(id, { type: 'feed' })
  store.act(visitor, { type: 'vote', target: id })
  store.act(id, { type: 'tinsel', turns: 2, phase: 40, sag: 50 })
  store.setTurn(id, id, toy, 180)
  const update = await get(id, tag)
  assert.equal(update.status, 200)
  assert.equal(update.headers.get('cache-control'), 'no-store')
  assert.equal(update.headers.get('X-Tree-Items'), tag)
  assert.deepEqual(await update.json(), publicJSON(store.player(id)))
  // No header, wildcards or duplicate values must all yield a full snapshot.
  for (const bad of [undefined, '*', tag + ', ' + tag])
    assert.deepEqual(await (await get(id, bad)).json(), publicJSON(store.tree(id)))

  let latest = tag
  for (const action of [
    { ...place, shape: 'heart' },
    { ...place, shape: 'heart', y: 0.8 },
    { type: 'share', id: toy },
    { type: 'remove', id: toy },
  ]) {
    store.act(id, action)
    const response = await get(id, latest)
    assert.notEqual(response.headers.get('X-Tree-Items'), latest)
    assert.deepEqual(await response.json(), publicJSON(store.tree(id)))
    latest = response.headers.get('X-Tree-Items')
  }
  assert.equal(latest, null)
  assert.equal(store.world().items.length, 1)
})

test('large guest visits negotiate gzip, then reuse the original array with fresh metadata', async (t) => {
  const { origin, store, id, get } = await fixture(t)
  store.reward(id, 10000)
  for (let height = store.me(id).height; treeLimit(height) < 64; height += 10) {
    store.act(id, { type: 'buy', key: 'food' })
    store.act(id, { type: 'feed' })
  }
  const model = growth(store.me(id), { lights: false })
  for (let i = 0; i < 64; i++) {
    const toy = store.act(id, { type: 'buy', key: 'toy1' }).result
    const me = store.me(id)
    const { x, y } = arrange(me.items, me.height, toy, model).suggest()
    store.act(id, { type: 'place', id: toy.id, x, y, shape: 'star' })
  }
  const plain = await get()
  const tag = plain.headers.get('X-Tree-Items')
  const fullSize = Number(plain.headers.get('content-length'))
  assert.equal(plain.headers.get('content-encoding'), null)
  assert.deepEqual(await plain.json(), publicJSON(store.tree(id)))
  const compressed = await get(id, undefined, 'gzip')
  assert.equal(compressed.headers.get('content-encoding'), 'gzip')
  assert.equal(compressed.headers.get('X-Tree-Items'), tag)
  assert.ok(Number(compressed.headers.get('content-length')) < fullSize / 2)
  assert.deepEqual(await compressed.json(), publicJSON(store.tree(id)))
  assert.equal((await get(id, tag, 'gzip;q=0, identity;q=0')).status, 406)
  const forced = await get(id, tag, 'gzip, identity;q=0')
  assert.equal(forced.headers.get('content-encoding'), 'gzip')
  assert.deepEqual(await forced.json(), publicJSON(store.player(id)))

  const transport = globalThis.fetch
  const responses = []
  t.mock.method(globalThis, 'fetch', async (path, init) => {
    const res = await transport(origin + path, init)
    responses.push(res.headers)
    return res
  })
  const first = await fetchTree(id)
  store.act(id, { type: 'feed' })
  const next = await fetchTree(id, undefined, first.items)
  assert.equal(next.height, first.height + 10)
  assert.equal(next.items, first.items)
  assert.deepEqual(next, publicJSON(store.tree(id)))
  assert.equal(responses.length, 2)
  assert.equal(responses[1].get('content-encoding'), null)
  assert.ok(Number(responses[1].get('content-length')) < fullSize / 10)
  store.act(id, { type: 'remove', id: first.items[0].id })
  const changed = await fetchTree(id, undefined, next.items)
  assert.notEqual(changed.items, next.items)
  assert.deepEqual(changed, publicJSON(store.tree(id)))
})
