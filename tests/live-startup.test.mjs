import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { hash } from 'node:crypto'
import { io } from 'socket.io-client'
import { createGameServer } from '../server/app.mjs'
import { createStore } from '../server/store.mjs'
import { graftPreview } from '../shared/genes.mjs'
import { burstVersion, expandBurst, expandWorld } from '../shared/bursts.mjs'
import { bagRowsVersion } from '../shared/bag-delta.mjs'
import { turnRowsVersion } from '../shared/turn-rows.mjs'
import { DEFAULT_TINSEL, tinsels } from '../shared/tinsels.mjs'
import {
  growthRowsVersion,
  packRoster,
  rosterVersion,
  unpackRoster,
  updatePlayers,
  worldRowsVersion,
} from '../shared/live-tree.mjs'
import { clockSample, listenWorld, readSessionBody, sessionAuth } from '../src/session.js'

const json = (value) => JSON.parse(JSON.stringify(value))
const tag = (items) => hash('sha256', JSON.stringify(items), 'base64url')

test('slow session progress extends the timeout and preserves split UTF-8 characters', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const controller = new AbortController()
  let stream
  const response = new Response(
    new ReadableStream({
      start(c) {
        stream = c
      },
    }),
  )
  const snapshot = { authorName: 'Ёлка 🦊' }
  const bytes = new TextEncoder().encode(JSON.stringify(snapshot))
  const result = readSessionBody(response, controller)
  t.mock.timers.tick(25000)
  stream.enqueue(bytes.slice(0, -4))
  await Promise.resolve()
  t.mock.timers.tick(25000)
  assert.equal(controller.signal.aborted, false)
  stream.enqueue(bytes.slice(-4))
  stream.close()
  assert.deepEqual(await result, snapshot)
  assert.equal(response.body.locked, false)
  t.mock.timers.tick(30000)
  assert.equal(controller.signal.aborted, false)
})

test('a session stalls after 30 seconds without bytes, including browsers without streams', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const streaming of [true, false]) {
    const controller = new AbortController()
    const { signal } = controller
    const onAbort = (fail) => signal.addEventListener('abort', () => fail(signal.reason))
    let stream
    const response = streaming
      ? new Response(
          new ReadableStream({
            start(c) {
              stream = c
              onAbort((error) => c.error(error))
            },
          }),
        )
      : { json: () => new Promise((resolve, reject) => onAbort(reject)) }
    const result = readSessionBody(response, controller)
    t.mock.timers.tick(29999)
    stream?.enqueue(new Uint8Array())
    await Promise.resolve()
    assert.equal(signal.aborted, false)
    t.mock.timers.tick(1)
    assert.equal(signal.aborted, true)
    await assert.rejects(result, { name: 'AbortError' })
  }
  const fallback = { json: async () => ({ ok: true }) }
  assert.deepEqual(await readSessionBody(fallback, new AbortController()), { ok: true })
})

test('an arcade tab keeps the same identity and live capabilities across transport reconnects', () => {
  const id = 'a'.repeat(32)
  const auth = sessionAuth('viewer', undefined, undefined, id)
  const sent = []
  auth((packet) => sent.push(json(packet)))
  auth((packet) => sent.push(json(packet)))
  assert.equal(sent.length, 2)
  for (const payload of sent) {
    assert.deepEqual(payload, {
      liveTree: true,
      worldStats: true,
      playerId: 'viewer',
      arcadeTab: id,
      roster: rosterVersion,
      growthRows: growthRowsVersion,
      worldRows: worldRowsVersion,
      turnRows: turnRowsVersion,
      bagRows: bagRowsVersion,
      bursts: burstVersion,
    })
  }
})

test('a late or failed integrity check cannot delay a join or change the next handshake', async (t) => {
  const world = {
    height: 6110,
    contribution: 750,
    items: Array.from({ length: 150 }, (_, id) => ({
      id,
      authorName: 'Ёлка «Чат» 🦊 森',
      authorId: 'player-' + id,
      x: id / 150,
    })),
  }
  const cursor = { from: 150, height: 6110, contribution: 750, tag: tag(world.items) }
  const response = Promise.withResolvers()
  const digest = t.mock.method(crypto.subtle, 'digest', () => response.promise)
  const auth = sessionAuth('viewer', cursor, world)
  const packets = []
  const send = (packet) => packets.push(packet.worldCursor)
  auth(send)
  assert.deepEqual(packets, [undefined])
  const [algorithm, bytes] = digest.mock.calls[0].arguments
  assert.equal(algorithm, 'SHA-256')
  assert.equal(new TextDecoder().decode(bytes), JSON.stringify(world.items))
  response.resolve(hash('sha256', bytes, 'buffer'))
  await response.promise
  auth(send)
  digest.mock.mockImplementation(() => Promise.reject(new Error('Web Crypto disabled')))
  const failed = sessionAuth('viewer', cursor, world)
  await new Promise(setImmediate)
  failed(send)
  assert.deepEqual(packets, [undefined, undefined, undefined])
})

test('a tag identifies the immutable shared copies, survives feeding and stays local to the store', (t) => {
  function prepare() {
    const store = createStore(':memory:')
    t.after(() => store.close())
    const { id } = store.login().result
    assert.equal(store.world(true).itemsTag, undefined)
    store.act(id, { type: 'share', id: store.me(id).items[0].id })
    return { store, id }
  }
  const { store, id } = prepare()
  const other = prepare().store
  const first = store.world(true)
  assert.equal(first.itemsTag, tag(first.items))
  assert.notEqual(other.world(true).itemsTag, first.itemsTag)
  first.items[0].authorName = 'Changed outside the store'
  store.act(id, { type: 'feed' })
  assert.equal(store.world(true).itemsTag, first.itemsTag)
  assert.equal(store.world().itemsTag, undefined)
  store.act(id, { type: 'share', id: store.me(id).items[1].id })
  const next = store.world(true)
  assert.notEqual(next.itemsTag, first.itemsTag)
  assert.equal(next.itemsTag, tag(next.items))
  assert.equal(other.world().items.length, 1)
})

test('v2 roster preserves the public profile and falls back for older or extended cards', (t) => {
  const store = createStore(':memory:')
  t.after(() => store.close())
  store.login()
  store.login(undefined, {
    id: '123',
    name: 'winter_name',
    avatar: 'https://static-cdn.jtvnw.net/image.png',
  })
  const rows = json(store.players())
  rows[0].avatar = '/api/avatar/' + rows[0].id + '?v=upload'
  rows[0].name = 'Ёлка ✨'
  rows[0].style = { portrait: '', frame: 'f1', banner: 'b2', badge: 'd3', title: 't4', ink: 'c2' }
  rows[0].secondary = 'orange'
  rows[0].grafts = 2
  rows[0].tips = 'amber'
  rows[0].tinsel = { turns: 3, phase: 219, sag: 11 }
  rows[0].tinselKey = DEFAULT_TINSEL
  delete rows[1].crown
  rows[1].online = true
  const packed = packRoster(rows)
  assert.ok(packed.every(Array.isArray))
  assert.deepEqual(unpackRoster(json(packed)), rows)
  assert.equal(unpackRoster(rows), rows)
  for (const changed of [
    { ...rows[0], seed: undefined },
    { ...rows[0], futureField: true },
    { ...rows[1], style: { ...rows[1].style, extra: 'v2' } },
  ]) {
    const older = [rows[0], changed]
    assert.equal(packRoster(older), older)
  }
})

async function fixture(t) {
  const game = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
  const tabs = []
  t.after(async () => {
    for (const tab of tabs) tab.close()
    await game.close()
  })
  const { store } = game
  game.server.listen(0, '127.0.0.1')
  await once(game.server, 'listening')
  const url = 'http://127.0.0.1:' + game.server.address().port
  const headers = (user) => ({ Cookie: 'wlgtree=' + user.token })
  async function snapshot(user) {
    const res = await fetch(url + '/api/session?compact=1', { method: 'POST', headers: headers(user) })
    assert.equal(res.status, 200)
    return res.json()
  }
  async function join(
    user,
    initial,
    auth = sessionAuth(user.id, initial.worldCursor, initial.world),
    transport = 'websocket',
    perMessageDeflate = true,
  ) {
    const socket = io(url, {
      extraHeaders: headers(user),
      auth,
      forceNew: true,
      transports: [transport],
      perMessageDeflate,
      autoConnect: false,
    })
    tabs.push(socket)
    const tab = { socket, world: initial.world, players: new Map(), events: [], deltas: [] }
    socket.onAny((event) => tab.events.push(event))
    listenWorld(socket, initial.world, (world) => (tab.world = world))
    socket.on('worldDelta', (delta) => tab.deltas.push(expandWorld(delta)))
    socket.on('players', (rows) => {
      tab.packed = Array.isArray(rows[0])
      tab.players = new Map(unpackRoster(rows).map((p) => [p.id, p]))
    })
    socket.on('updates', (cards) => updatePlayers(tab.players, expandBurst(cards)))
    tab.open = async () => {
      tab.events.length = 0
      const ready = once(socket, 'state')
      socket.connect()
      const [state] = await ready
      assert.equal(state.me.id, user.id)
      assert.ok(state.serverTime)
      assert.deepEqual(tab.events.slice(1, 3), ['players', 'state'])
    }
    await tab.open()
    return tab
  }
  return { store, snapshot, join, url, headers }
}

test(
  'a guest sees tinsel and grafts after a live update and a fresh tree request',
  { timeout: 7000 },
  async (t) => {
    const { store, join, snapshot, url } = await fixture(t)
    const guest = store.login().result
    const owner = store.login().result
    const donor = store.login().result
    store.act(donor.id, { type: 'buy', key: 'syringe' })
    store.act(donor.id, { type: 'sendGene', to: owner.id })
    const [offer] = store.me(owner.id).geneVials
    const watching = await join(guest, await snapshot(guest))
    const editing = await join(owner, await snapshot(owner))
    const tinsel = {
      turns: 4,
      phase: 329,
      sag: 60,
      pins: [
        { slot: 1, x: 92, y: 36 },
        { slot: 287, x: 11, y: 79 },
      ],
    }
    for (const action of [
      { type: 'tinsel', ...tinsel },
      {
        type: 'graft',
        id: offer.id,
        trait: 'all',
        preview: graftPreview(store.me(owner.id), offer, 'all'),
      },
      { type: 'feed' },
    ]) {
      const ack = await editing.socket.emitWithAck('act', action)
      assert.equal(ack.ok, true)
      const expected = json(store.player(owner.id))
      while (watching.players.get(owner.id).treeRevision !== expected.treeRevision)
        await once(watching.socket, 'updates')
      assert.deepEqual(watching.players.get(owner.id), expected)
    }
    const guestTree = await (await fetch(url + '/api/tree/' + owner.id)).json()
    assert.deepEqual(guestTree.tinsel, tinsel)
    assert.equal(guestTree.crown, offer.crown)
    assert.equal(guestTree.tips, offer.tips)
    assert.equal(guestTree.grafts, 1)
    assert.equal(guestTree.coins, undefined)
    assert.equal(store.world().tinsel, undefined)
  },
)

test(
  'two tabs racing for one style pay once and receive the same private collection',
  { timeout: 7000 },
  async (t) => {
    const { store, join, snapshot } = await fixture(t)
    const owner = store.login().result
    const { key, price } = tinsels.find((entry) => entry.price > 0)
    store.reward(owner.id, price)
    const initial = await snapshot(owner)
    const tabs = await Promise.all([join(owner, initial), join(owner, initial)])
    const states = tabs.map(({ socket }) => once(socket, 'state'))
    const results = await Promise.all(
      tabs.map(({ socket }, i) =>
        socket.emitWithAck('act', { type: 'buyTinsel', key, price, requestId: 'tab-' + i }),
      ),
    )
    assert.deepEqual(results.find((r) => r.ok)?.result, { key, spent: price })
    assert.equal(results.find((r) => !r.ok)?.error, 'TINSEL_OWNED')
    for (const [{ me }] of await Promise.all(states)) {
      assert.equal(me.coins, initial.me.coins - price)
      assert.deepEqual(me.tinsels, [DEFAULT_TINSEL, key])
      assert.equal(me.tinselKey, DEFAULT_TINSEL)
      assert.equal(me.treeRevision, initial.me.treeRevision)
    }
    assert.equal(store.me(owner.id).coins, initial.me.coins - price)
  },
)

test(
  'a guest sees only visible styles and refreshes a hidden tree without stale pins',
  { timeout: 7000 },
  async (t) => {
    const { store, join, snapshot, url } = await fixture(t)
    const guest = store.login().result
    const owner = store.login().result
    const { id } = owner
    const { key, price } = tinsels.find((entry) => entry.price > 0)
    const shape = { turns: 3, phase: 56, sag: 31, pins: [{ slot: 145, x: 22, y: 67 }] }
    store.reward(id, price)
    store.act(id, { type: 'tinsel', ...shape })
    const editing = await join(owner, await snapshot(owner))
    const watching = await join(guest, await snapshot(guest))
    const send = async (action) => {
      const ack = await editing.socket.emitWithAck('act', action)
      assert.equal(ack.ok, true)
      const expected = json(store.player(id))
      while (watching.players.get(id).treeRevision !== expected.treeRevision)
        await once(watching.socket, 'updates')
      assert.deepEqual(watching.players.get(id), expected)
      const publicTree = await (await fetch(url + '/api/tree/' + id)).json()
      assert.deepEqual(publicTree, { ...expected, items: [] })
      for (const field of ['tinsels', 'coins', 'tinselHidden'])
        assert.equal(Object.hasOwn(publicTree, field), false)
      return publicTree
    }
    const initial = watching.players.get(id)
    const bought = await send({ type: 'buyTinsel', key, price })
    assert.equal(bought.treeRevision, initial.treeRevision)
    assert.equal(bought.tinselKey, DEFAULT_TINSEL)
    const wearing = await send({ type: 'equipTinsel', key })
    assert.equal(wearing.tinselKey, key)
    assert.deepEqual(wearing.tinsel, shape)
    const hidden = await send({ type: 'hideTinsel' })
    assert.equal(hidden.tinselKey, undefined)
    assert.equal(hidden.tinsel, undefined)
    const own = await snapshot(owner)
    assert.equal(own.me.tinselHidden, true)
    assert.deepEqual(own.me.tinsel, shape)
    assert.deepEqual(own.me.tinsels, [DEFAULT_TINSEL, key])
    assert.deepEqual((await send({ type: 'equipTinsel', key })).tinsel, shape)
  },
)

test('session negotiation rejects unsupported encodings before registration and honors gzip-only clients', async (t) => {
  const { store, url } = await fixture(t)
  const request = (encoding) =>
    fetch(url + '/api/session?compact=1', {
      method: 'POST',
      headers: { 'Accept-Encoding': encoding },
    })
  for (const encoding of ['br, gzip;q=0, identity;q=0', '*;q=0']) {
    const rejected = await request(encoding)
    assert.equal(rejected.status, 406)
    assert.match(rejected.headers.get('vary'), /Accept-Encoding/i)
    assert.equal(rejected.headers.has('set-cookie'), false)
    assert.equal(store.players().length, 0)
  }
  const response = await request('gzip, identity;q=0')
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-encoding'), 'gzip')
  assert.match(response.headers.get('vary'), /Accept-Encoding/i)
  const { me } = await readSessionBody(response, new AbortController())
  assert.equal(me.id, store.players()[0].id)
  const plain = await request('identity, gzip;q=0.1')
  assert.equal(plain.status, 200)
  assert.equal(plain.headers.has('content-encoding'), false)
  assert.ok((await plain.arrayBuffer()).byteLength < 8192)
})

test('slow joins receive the same complete shared tree with or without HTTP compression', async (t) => {
  const { store, url, headers } = await fixture(t)
  const accounts = Array.from({ length: 300 }, () => store.login().result)
  for (const { id } of accounts) {
    store.act(id, { type: 'feed' })
    store.act(id, { type: 'feed' })
  }
  for (const { id } of accounts.slice(0, 150)) {
    store.act(id, { type: 'share', id: store.me(id).items[0].id })
  }
  const request = async (encoding) => {
    const r = await fetch(url + '/api/session?compact=1', {
      method: 'POST',
      headers: { ...headers(accounts[299]), 'accept-encoding': encoding },
    })
    assert.equal(r.status, 200)
    assert.match(r.headers.get('cache-control'), /no-store/i)
    assert.match(r.headers.get('vary'), /Accept-Encoding/i)
    const { serverTime, ...snapshot } = await r.json()
    assert.ok(serverTime)
    assert.equal(snapshot.world.items.length, 150)
    assert.equal(snapshot.worldCursor.tag, tag(snapshot.world.items))
    return {
      snapshot,
      size: Number(r.headers.get('content-length')),
      encoding: r.headers.get('content-encoding'),
    }
  }
  const [plain, compressed] = await Promise.all([
    request('gzip;q=0, identity'),
    request('gzip, deflate, br'),
  ])
  assert.equal(plain.encoding, null)
  assert.equal(compressed.encoding, 'gzip')
  assert.deepEqual(compressed.snapshot, plain.snapshot)
  assert.ok(compressed.size > 0 && compressed.size < 0.6 * plain.size)
})

test(
  'first join sends only missing copies, keeps active tabs in sync and reconnects with a full world',
  { timeout: 10000 },
  async (t) => {
    const { store, snapshot, join } = await fixture(t)
    const actor = store.login().result
    const guest = store.login().result
    const items = store.me(actor.id).items
    store.act(actor.id, { type: 'profile', name: 'Ёлка ❄️ «Чат» 🦊' })
    store.act(actor.id, { type: 'share', id: items[0].id })
    const initial = await snapshot(actor)
    const oldName = initial.world.items[0].authorName
    store.act(actor.id, { type: 'profile', name: 'Полярная звезда' })
    store.act(actor.id, { type: 'feed' })
    store.act(actor.id, { type: 'share', id: items[1].id })
    // This case needs a verified cursor. Under CPU load the socket can open
    // before Web Crypto finishes, correctly taking the full snapshot path
    // covered by the late integrity check test. Observe the real digest.
    const digest = t.mock.method(crypto.subtle, 'digest')
    async function verifiedAuth(user, snapshot) {
      const auth = sessionAuth(user.id, snapshot.worldCursor, snapshot.world)
      await digest.mock.calls.at(-1).result
      return auth
    }
    const a = await join(actor, initial, await verifiedAuth(actor, initial))
    assert.equal(a.events[0], 'worldDelta')
    assert.equal(a.deltas[0].from, 1)
    assert.equal(a.deltas[0].items.length, 1)
    assert.equal(a.world.items[0], initial.world.items[0])
    assert.equal(a.world.items[0].authorName, oldName)
    assert.equal(a.players.get(actor.id).name, 'Полярная звезда')
    assert.deepEqual(a.world, { ...store.world(), online: 1 })
    assert.equal(a.packed, false)

    const current = await snapshot(guest)
    const b = await join(guest, current, await verifiedAuth(guest, current), 'polling')
    assert.equal(b.events[0], 'worldDelta')
    assert.equal(b.deltas[0].items.length, 0)
    assert.equal(b.world.items, current.world.items)
    const ack = await a.socket.emitWithAck('act', { type: 'share', id: items[2].id })
    assert.ok(ack.ok)
    await join(actor, initial)
    while (b.world.items.length < 3) await once(b.socket, 'worldDelta')
    assert.deepEqual(b.world, { ...store.world(), online: 2 })
    assert.ok(b.deltas.every((d) => d.from >= 2))
    assert.ok(a.deltas.slice(1).every((d) => d.from >= 2))
    b.socket.disconnect()
    await a.socket.emitWithAck('act', { type: 'feed' })
    await b.open()
    assert.equal(b.events[0], 'world')
    assert.deepEqual(b.world, { ...store.world(), online: 2 })
    b.socket.emit('syncWorld')
    assert.deepEqual((await once(b.socket, 'world'))[0], b.world)
  },
)

test(
  'roster packing respects negotiated WebSocket compression and counts UTF-8 bytes',
  { timeout: 10000 },
  async (t) => {
    const { store, snapshot, join } = await fixture(t)
    const user = store.login().result
    // At 200 default accounts packing would drop below the WebSocket
    // compression threshold. The larger JSON compresses to fewer bytes.
    for (let i = 1; i < 200; i++) store.login()
    const initial = await snapshot(user)
    for (const [transport, deflate, packed] of [
      ['websocket', true, false],
      ['websocket', false, true],
      ['polling', true, true],
    ]) {
      const tab = await join(user, initial, undefined, transport, deflate)
      const actual = tab.socket.io.engine.transport
      assert.equal(actual.name, transport)
      if (transport === 'websocket')
        assert.equal(actual.ws.extensions.includes('permessage-deflate'), deflate)
      assert.equal(tab.packed, packed)
      assert.deepEqual([...tab.players.values()], json(store.players()))
      tab.socket.close()
    }
    // Cyrillic profiles put the packet above 32 KiB while its JS length stays below.
    for (let i = 200; i < 230; i++) {
      const { id } = store.login().result
      store.act(id, { type: 'profile', name: 'Северная ель ' + i })
    }
    const packet = '42' + JSON.stringify(['players', packRoster(store.players())])
    assert.ok(packet.length < 32 * 1024 && Buffer.byteLength(packet) >= 32 * 1024)
    const larger = await join(user, initial)
    assert.equal(larger.packed, true)
    assert.deepEqual([...larger.players.values()], json(store.players()))
  },
)

test(
  'a large roster is optional, bad cursors and mismatched author metadata force a snapshot',
  { timeout: 10000 },
  async (t) => {
    const { store, snapshot, join } = await fixture(t)
    const user = store.login().result
    const { id } = user
    for (let i = 1; i < 300; i++) store.login()
    store.act(id, { type: 'share', id: store.me(id).items[0].id })
    const initial = await snapshot(user)
    const { worldCursor } = initial
    const fixed = await join(user, initial)
    assert.equal(fixed.packed, true)
    assert.deepEqual([...fixed.players.values()], json(store.players()))
    const old = await join(user, initial, { liveTree: true, playerId: id })
    assert.equal(old.events[0], 'world')
    assert.equal(old.packed, false)
    // Same ids, different saved author. Replace the stale copy on screen.
    const changed = initial.world.items.map((item) => ({ ...item, authorName: 'Archived name' }))
    const mismatched = await join(user, {
      world: { ...initial.world, items: changed },
      worldCursor,
    })
    assert.equal(mismatched.events[0], 'world')
    assert.deepEqual(mismatched.world, { ...store.world(), online: 1 })
    mismatched.socket.close()
    const restored = await join(user, {
      world: { ...initial.world, items: changed },
      worldCursor: { ...worldCursor, tag: tag(changed) },
    })
    assert.equal(restored.events[0], 'world')
    assert.deepEqual(restored.world, { ...store.world(), online: 1 })
    for (const bad of [{ from: 7 }, { height: 9999 }, { tag: 123 }, { contribution: -1 }]) {
      const tab = await join(user, initial, {
        liveTree: true,
        roster: rosterVersion + 1,
        playerId: id,
        worldCursor: { ...worldCursor, ...bad },
      })
      assert.equal(tab.events[0], 'world')
      assert.equal(tab.packed, false)
      assert.deepEqual(tab.world, { ...store.world(), online: 1 })
      tab.socket.close()
    }
    const ack = await old.socket.emitWithAck('act', { type: 'profile', name: 'Свежий ник' })
    assert.ok(ack.ok)
    while (fixed.players.get(id).name !== 'Свежий ник') await once(fixed.socket, 'updates')
    assert.deepEqual(fixed.players.get(id), json(store.player(id)))
  },
)

test('a late roster does not push a free reward back by its download time', () => {
  for (const skew of [64000, -64000]) {
    const header = clockSample(120000 + skew - 90, 120000, 170)
    const compare = (delay, drift = 0, age = 9000) =>
      clockSample(120000 + skew + age - delay, 120000 + age + drift, 170 + age, header).offset
    assert.equal(compare(3800), skew - 90)
    assert.equal(compare(15), skew - 15)
    assert.equal(compare(450, 3600000), skew - 450 - 3600000)
    assert.equal(compare(1300, 0, 120000), skew - 1300)
  }
})

test(
  'live clients negotiate compact suffixes without changing snapshots for earlier tabs',
  { timeout: 8000 },
  async (t) => {
    const { store, snapshot, join } = await fixture(t)
    const user = store.login().result
    const items = store.me(user.id).items
    const share = (i) => store.act(user.id, { type: 'share', id: items[i].id })
    share(0)
    const initial = await snapshot(user)
    share(1)
    share(2)
    const { worldCursor } = initial
    const compat = { liveTree: true, playerId: user.id, worldCursor }
    const modern = await join(user, initial)
    assert(modern.deltas[0].items.every(Array.isArray))
    assert.equal(modern.deltas[0].items.length, 2)
    assert.equal(modern.world.items[0], initial.world.items[0])
    for (const auth of [compat, { ...compat, worldRows: 2 }]) {
      const old = await join(user, initial, auth)
      assert.equal(old.deltas[0].items.length, 2)
      assert(old.deltas[0].items.every((o) => o.id && !Array.isArray(o)))
      assert.deepEqual(old.world, modern.world)
    }
    assert.deepEqual(modern.world, { ...store.world(), online: 1 })
  },
)
