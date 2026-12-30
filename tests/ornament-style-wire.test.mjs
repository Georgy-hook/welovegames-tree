import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { io } from 'socket.io-client'
import { createGameServer } from '../server/app.mjs'
import { compressBurst } from '../server/bursts.mjs'
import { expandWorld } from '../shared/bursts.mjs'
import { bagRowsVersion, listenState } from '../shared/bag-delta.mjs'
import { applyWorldDelta, packWorldDelta, worldDelta, worldRowsVersion } from '../shared/live-tree.mjs'

test('colours round-trip through v1 batches and overlap without expanding the old rows', () => {
  const items = Array.from({ length: 60 }, (_, i) => ({
    id: 'toy-' + i,
    key: 'toy1',
    x: 0.5,
    y: 0.6,
    shared: true,
    placedHeight: 880,
    authorId: 'player-' + i,
    authorName: 'Игрок ' + i,
    ...(i % 2 && { shape: 'drop' }),
  }))
  const plain = { height: 880, items, contribution: 137, online: 80 }
  const old = packWorldDelta(worldDelta(plain, 1))
  assert.ok(old.items.every((row) => row.length === 8 || row.length === 9))
  assert.equal('rowFinishes' in old, false)
  const world = { ...plain, items: items.map((item, i) => (i % 3 ? { ...item, finish: 'ruby' } : item)) }
  const delta = worldDelta(world, 1)
  const packed = packWorldDelta(delta)
  assert.deepEqual(packed.items, old.items)
  const compressed = compressBurst(packed)
  assert.equal(typeof compressed, 'string')
  const packet = expandWorld(compressed)
  const prefix = { ...world, items: world.items.slice(0, 7) }
  const result = applyWorldDelta(prefix, packet)
  assert.deepEqual(result, world)
  assert.equal(result.items[5], prefix.items[5])
  assert.equal(applyWorldDelta(result, packet), result)
  for (const rowFinishes of [
    null,
    {},
    [[-1, 'ruby']],
    [[1, 'blue']],
    [[59, 'ruby']],
    [[0, 'ice']],
    [
      [0, 'ruby'],
      [0, 'ruby'],
    ],
  ])
    assert.equal(applyWorldDelta(prefix, { ...packet, rowFinishes }), null)
  for (const finish of ['future', undefined]) {
    const extended = { ...delta, items: [{ ...delta.items[0], finish }, delta.items[1]] }
    assert.equal(packWorldDelta(extended), extended)
  }
})

test(
  'old and compact tabs resume styled donations, then receive owner edits only in their bags',
  { timeout: 8000 },
  async (t) => {
    const game = createGameServer({ dbPath: ':memory:', twitch: () => false })
    const tabs = []
    t.after(async () => {
      for (const socket of tabs) socket.close()
      await game.close()
    })
    const { store, server } = game
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const url = 'http://127.0.0.1:' + server.address().port
    const { id, token } = store.login().result
    const headers = { Cookie: 'wlgtree=' + token }
    const [first, second, third] = store.me(id).items
    store.act(id, { type: 'share', id: first.id, finish: 'ice' })
    const initial = await (
      await fetch(url + '/api/session?compact=1', { method: 'POST', headers })
    ).json()
    assert.equal(initial.world.items[0].finish, 'ice')
    store.act(id, { type: 'share', id: second.id, shape: 'star', finish: 'rose' })
    store.act(id, { type: 'share', id: third.id, finish: 'sapphire' })
    async function connect(options) {
      const socket = io(url, {
        extraHeaders: headers,
        auth: { liveTree: true, playerId: id, worldCursor: initial.worldCursor, ...options },
        transports: ['websocket'],
        forceNew: true,
      })
      tabs.push(socket)
      const tab = { socket }
      socket.once('worldDelta', (delta) => {
        tab.delta = delta
      })
      listenState(socket, ({ me }) => {
        tab.me = me
      })
      await once(socket, 'state')
      return tab
    }
    const modern = await connect({ worldRows: worldRowsVersion, bagRows: bagRowsVersion })
    const legacy = await connect({})
    assert.ok(modern.delta.items.every(Array.isArray))
    assert.ok(legacy.delta.items.every((item) => item.id && item.finish))
    const expected = { ...store.world(), online: 1 }
    for (const tab of [modern, legacy])
      assert.deepEqual(applyWorldDelta(initial.world, tab.delta), expected)
    const received = once(legacy.socket, 'state')
    const reply = await modern.socket.emitWithAck('act', {
      type: 'style',
      id: second.id,
      finish: 'original',
    })
    assert.deepEqual(reply, { ok: true })
    await received
    assert.equal('finish' in modern.me.items[1], false)
    assert.equal(modern.me.items[1].shape, 'star')
    assert.deepEqual(legacy.me.items, modern.me.items)
    assert.deepEqual(store.world().items, expected.items)
  },
)
