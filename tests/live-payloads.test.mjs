import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { io } from 'socket.io-client'
import { createGameServer } from '../server/app.mjs'
import { compressBurst } from '../server/bursts.mjs'
import { burstLimit, expandBurst, expandWorld } from '../shared/bursts.mjs'
import { bagPacket, listenState } from '../shared/bag-delta.mjs'
import { AUCTION_ALERT_LIMIT, auctionPreview } from '../shared/geneAuction.mjs'
import { listenPlayers, packWorldDelta, worldDelta } from '../shared/live-tree.mjs'
import { packTurns, readTurn } from '../shared/turn-rows.mjs'
import { listenWorld, sessionAuth } from '../src/session.js'
import { turnSession } from '../src/tree/turnSession.js'
import { bindTurnLayer } from '../src/tree/useTreeTurns.js'
import { glassLayer } from '../src/tree/glassLayer.js'

const wire = (v) => JSON.parse(JSON.stringify(v))
const empty = { items: [], height: 110, contribution: 0, online: 300 }
const ornaments = Array.from({ length: 150 }, (_, i) => ({
  id: 'toy-' + i,
  key: 'toy1',
  x: 0.5,
  y: 0.6,
  shared: true,
  placedHeight: 1500,
  authorId: 'player-' + i,
  authorName: 'Чат 🎁 ' + i,
  shape: 'star',
}))
const tree = { ...empty, items: ornaments, height: 6000, contribution: 750 }

test('a public burst handles UTF-8 bytes, overlapping objects, short updates and recovery', () => {
  const packed = packWorldDelta(worldDelta(tree, 0))
  const compressed = compressBurst(packed)
  assert.equal(typeof compressed, 'string')
  assert.ok(compressed.length < JSON.stringify(packed).length / 2)
  assert.deepEqual(expandWorld(compressed), packed)
  const roster = ornaments.map(({ authorId, authorName }) => ({ id: authorId, name: authorName }))
  assert.deepEqual(expandBurst(compressBurst(roster)), roster)
  for (const rows of [roster.slice(0, 7), Array(601).fill('row'), Array(16).fill('Я'.repeat(1600))])
    assert.equal(compressBurst(rows), rows)
  const same = worldDelta(tree, ornaments.length)
  assert.deepEqual(expandWorld(compressBurst(same)), same)
  for (const extra of [{ lab: { revision: 1 } }, { genome: { species: 'fir' } }, { future: 1 }]) {
    const packet = { ...same, ...extra }
    assert.equal(compressBurst(packet), packet)
  }
  for (const invalid of [
    'x',
    '2:!!!',
    burstLimit + 1 + ':AA',
    '1' + compressed.slice(compressed.indexOf(':')),
    compressed.slice(0, -12),
    [0, null, 0, 0],
  ])
    assert.equal(expandWorld(invalid), null)
  const socket = new EventEmitter()
  let shown,
    worldSyncs = 0,
    playerSyncs = 0
  socket.on('syncWorld', () => worldSyncs++)
  socket.on('syncPlayers', () => playerSyncs++)
  listenPlayers(socket, () => {})
  socket.emit('players', [], 1)
  listenWorld(socket, { ...empty, items: ornaments.slice(0, 4) }, (w) => (shown = w))
  socket.emit('worldDelta', compressed)
  assert.deepEqual(shown, tree)
  assert.equal(shown.items[0], ornaments[0])
  const previous = shown.items
  const counters = compressBurst({ ...same, height: 6010, contribution: 751 })
  assert.ok(Array.isArray(counters))
  socket.emit('worldDelta', counters)
  assert.equal(shown.items, previous)
  assert.equal(shown.height, 6010)
  socket.emit('worldDelta', [150, 'wrong', 6020, 752, 300])
  for (let i = 0; i < 2; i++) {
    socket.emit('worldDelta', '3:broken')
    socket.emit('updates', '3:broken', 2)
  }
  assert.equal(shown.height, 6010)
  assert.equal(worldSyncs, 1)
  assert.equal(playerSyncs, 1)
  socket.emit('world', tree)
  socket.emit('worldDelta', counters)
  assert.equal(shown.height, 6010)
})

test('inventory wire preserves references and repairs a gap only once across large, empty and legacy bags', () => {
  const s = new EventEmitter()
  let active,
    requests = 0
  listenState(s, ({ me }) => (active = me))
  s.on('syncBag', () => requests++)
  const base = {
    id: 'artist',
    coins: 40,
    items: Array.from({ length: 500 }, (_, i) => ({ id: 'i' + i, key: 'toy1', shared: false })),
  }
  s.emit('state', wire({ me: base }))
  const initial = active.items
  const feed = { ...wire(base), coins: 41 }
  const compact = bagPacket(active, feed, 1)
  assert.equal(compact.bag, 1)
  assert.ok(!('items' in compact.me))
  s.emit('state', wire(compact))
  assert.equal(active.items, initial)
  let seq = 1
  for (const mutate of [
    (items) => (items[100].bagYaw = 174),
    (items) => delete items[100].bagYaw,
    (items) => items.splice(0, 1),
    (items) => items.splice(12, 0, { id: 'new', key: 'custom' }),
    (items) => items.pop(),
    (items) => (items[55].shared = true),
  ]) {
    const changed = wire(active)
    mutate(changed.items)
    const packet = bagPacket(active, changed, ++seq)
    assert.ok(packet.bag.length <= 4)
    s.emit('state', wire(packet))
    assert.deepEqual(active, changed)
  }
  assert.equal(requests, 0)
  assert.equal(active.items[200], initial[200])
  const last = active
  for (const bad of [seq + 2, seq + 1, [seq + 1, 0, 1]])
    s.emit('state', { me: { id: 'artist' }, bag: bad })
  assert.equal(active, last)
  assert.equal(requests, 1)
  const bare = { id: 'artist', items: [] }
  s.emit('state', wire({ me: bare }))
  assert.deepEqual(active, bare)
  s.emit('state', wire(bagPacket(bare, base, 1)))
  assert.deepEqual(active, base)
  s.emit('state', { me: { id: 'artist' }, bag: [2, -1, 1] })
  assert.equal(requests, 2)
  s.emit('state', { me: base })
  s.emit('state', { me: { id: 'somebody-else' }, bag: 1 })
  assert.equal(requests, 3)
  assert.equal(active, base)
})

test('private lists survive empty bags, replacement, removal, lost packets and account changes', () => {
  const socket = new EventEmitter()
  let active,
    requests = 0
  socket.on('syncBag', () => requests++)
  listenState(socket, ({ me }) => (active = me))
  const base = {
    id: 'owner',
    items: [],
    friends: Array.from({ length: 100 }, (_, i) => 'friend-' + i),
    geneVials: Array.from({ length: 30 }, (_, i) => ({
      id: 'vial-' + i,
      from: 'sender-' + i,
      name: 'Ёлка ' + i,
      color: 'blue',
      species: 'fir',
      crown: 'bell',
      tips: 'ruby',
      createdAt: 123,
    })),
  }
  base.geneHistory = base.geneVials.slice(0, 3).map((v) => ({ ...v, trait: 'tips', appliedAt: 456 }))
  socket.emit('state', wire({ me: base }))
  const initial = active
  const turn = { ...wire(base), angle: 42 }
  const small = wire(bagPacket(base, turn, 1))
  assert.deepEqual(small, { me: { id: 'owner', angle: 42 }, bag: 1 })
  socket.emit('state', small)
  for (const key of ['friends', 'geneVials', 'geneHistory']) assert.equal(active[key], initial[key])
  const changed = wire(turn)
  changed.items.push({ id: 'new' })
  changed.friends[99] = 'new-friend'
  changed.geneHistory[1].trait = 'color'
  const update = wire(bagPacket(turn, changed, 2))
  assert.ok(!('geneVials' in update.me))
  socket.emit('state', update)
  assert.deepEqual(active, changed)
  assert.equal(active.geneVials, initial.geneVials)
  const clear = { ...changed, items: [], friends: [], geneVials: [], geneHistory: [] }
  const removal = wire(bagPacket(changed, clear, 3))
  socket.emit('state', removal)
  assert.deepEqual(active, clear)
  assert.equal(requests, 0)
  for (const n of [5, 6]) socket.emit('state', wire(bagPacket(base, turn, n)))
  assert.equal(requests, 1)
  assert.deepEqual(active, clear)
  socket.emit('state', wire({ me: base }))
  socket.emit('state', small)
  assert.deepEqual(active, turn)
  socket.emit('state', { me: { id: 'owner', friends: null }, bag: 2 })
  assert.equal(requests, 2)
  const other = { id: 'other', items: [] }
  socket.emit('state', wire(bagPacket(turn, other, 2)))
  assert.deepEqual(active, other)
})

test('auction alerts reuse unchanged rows, evict old entries and recover a lost update', () => {
  const socket = new EventEmitter()
  let active,
    requests = 0
  socket.on('syncBag', () => requests++)
  listenState(socket, ({ me }) => (active = me))
  const empty = { id: 'owner', items: [] }
  const alerts = Array.from({ length: AUCTION_ALERT_LIMIT }, (_, i) => ({
    id: 'alert-' + i,
    lotId: 'lot-' + i,
    kind: 'auctionOutbid',
    amount: 31,
    at: 1000,
    expires: 2000,
    name: 'Ёлка ' + i,
    read: false,
    closed: false,
  }))
  const full = { ...empty, auctionAlerts: alerts }
  socket.emit('state', wire({ me: empty }))
  function send(before, me, seq) {
    const packet = wire(bagPacket(wire(before), wire(me), seq))
    socket.emit('state', packet)
    assert.deepEqual(active, me)
    return packet
  }
  send(empty, full, 1)
  const initial = active.auctionAlerts
  assert.equal(send(full, full, 2).me.auctionAlerts, undefined)
  assert.equal(active.auctionAlerts, initial)
  const updated = wire(full)
  updated.auctionAlerts.pop()
  updated.auctionAlerts.unshift({ ...alerts[0], id: 'latest', lotId: 'latest-lot' })
  updated.auctionAlerts[2].closed = true
  const insertion = send(full, updated, 3)
  assert.equal(active.auctionAlerts[1], initial[0])
  assert.equal(initial[1].closed, false)
  assert.equal(JSON.stringify(insertion).match(/auctionOutbid/g).length, 1)
  const read = wire(updated)
  for (const row of read.auctionAlerts.slice(1)) row.read = true
  const flags = send(updated, read, 4)
  assert.ok(JSON.stringify(flags).length < JSON.stringify(read).length / 8)
  assert.equal(active.auctionAlerts[0].read, false)
  send(read, empty, 5)
  assert.ok(!('auctionAlerts' in active))
  for (let i = 0; i < 2; i++) socket.emit('state', { me: { id: 'owner', auctionAlerts: [0] }, bag: 6 })
  assert.equal(requests, 1)
  assert.deepEqual(active, empty)
  socket.emit('state', wire({ me: full }))
  send(full, updated, 1)
  socket.emit('state', wire(bagPacket(updated, read, 3)))
  assert.equal(requests, 2)
  assert.deepEqual(active, updated)
  socket.emit('state', wire({ me: read }))
  assert.deepEqual(active, read)
  socket.emit('state', wire({ me: { id: 'new-account', items: [] } }))
  assert.ok(!active.auctionAlerts)
})

test('a late world snapshot repairs compact angles while unpublished ornaments use full IDs', (t) => {
  const positions = new Map([['toy-0', 0]])
  const rows = packTurns(
    [
      ['toy-0', 0],
      ['toy-1', 179],
    ],
    positions,
  )
  assert.deepEqual(rows, [0, ['toy-1', 179]])
  assert.deepEqual(
    rows.map((row) => readTurn(row, ornaments)),
    [
      ['toy-0', 0],
      ['toy-1', 179],
    ],
  )
  assert.equal(readTurn(361, []), null)
  const s = Object.assign(new EventEmitter(), {
    connected: true,
    timeout() {
      return this
    },
  })
  let watching = 0,
    syncs = 0
  s.on('syncWorld', () => syncs++)
  s.on('turn:watch', (id, reply) => {
    if (!id) return
    watching++
    reply(null, { ok: true, angles: watching === 1 ? [42] : [0, 539] })
  })
  listenWorld(s, { ...empty, items: ornaments.slice(0, 1) }, () => {})
  const view = turnSession(s, 'world', { change() {}, failed: assert.fail })
  t.after(view.dispose)
  assert.equal(view.angle('toy-0'), 42)
  s.emit('worldDelta', '3:broken')
  s.emit('turn:delta', 'world', [13, 539])
  assert.equal(view.angle('toy-0'), 42)
  assert.equal(view.angle('toy-1'), 0)
  assert.equal(syncs, 1)
  assert.equal(watching, 1)
  s.emit('world', tree)
  assert.equal(watching, 2)
  assert.equal(view.angle('toy-0'), 0)
  assert.equal(view.angle('toy-1'), 179)
  s.emit('turn:delta', 'world', [360])
  assert.equal(view.angle('toy-1'), 0)
})

test('the 3D layer takes fractional turns without rewriting CSS and restores the fallback on context loss', () => {
  const writes = [],
    drawn = []
  let update
  const node = {
    dataset: { ornament: 'ball', projected: '' },
    style: { setProperty: (name, value) => writes.push([name, value]), removeProperty() {} },
    removeAttribute(key) {
      if (key === 'data-projected') delete this.dataset.projected
    },
  }
  const layer = bindTurnLayer(
    { querySelectorAll: () => [node] },
    { turn: (rows) => drawn.push(rows[0][1]) },
    {
      subscribe(fn) {
        update = fn
      },
      angle: () => 0,
    },
  )
  layer.collect(null)
  for (const a of [12.1, 12.4, 206.75]) update([['ball', a]])
  assert.deepEqual(drawn, [12.1, 12.4, 206.75])
  assert.deepEqual(writes, [])
  glassLayer({}).clear(node)
  assert.deepEqual(writes, [['--glass-yaw', '207deg']])
  update([['ball', 220]])
  assert.deepEqual(writes.at(-1), ['--glass-yaw', '220deg'])
})

test(
  'each tab keeps its own bag sequence and old sockets still receive complete inventories and angles',
  { timeout: 8000 },
  async (t) => {
    const game = createGameServer({ dbPath: ':memory:', twitch: () => false })
    const sockets = []
    t.after(async () => {
      for (const socket of sockets) socket.close()
      await game.close()
    })
    const user = game.store.login().result
    const { id } = user
    game.store.act(id, { type: 'share', id: game.store.me(id).items[0].id })
    const copy = game.store.world().items[0].id
    game.server.listen(0, '127.0.0.1')
    await once(game.server, 'listening')
    const url = 'http://127.0.0.1:' + game.server.address().port
    async function tab(old = false, account = user, version = 1) {
      const s = io(url, {
        extraHeaders: { Cookie: 'wlgtree=' + account.token },
        auth: old ? { liveTree: true, playerId: account.id, bagRows: version } : sessionAuth(account.id),
        transports: ['websocket'],
        autoConnect: false,
        forceNew: true,
      })
      sockets.push(s)
      const viewer = { s, notices: [] }
      s.on('notice', (...args) => viewer.notices.push(args))
      s.on('state', (p) => (viewer.raw = p))
      listenState(s, ({ me }) => (viewer.me = me))
      s.connect()
      await once(s, 'state')
      assert.equal(viewer.raw.twitchEnabled, false)
      assert.deepEqual(viewer.me, wire(game.store.me(account.id)))
      return viewer
    }
    const a = await tab(),
      b = await tab(),
      old = await tab(true)
    for (const viewer of [a, b, old]) await viewer.s.emitWithAck('turn:watch', 'world')
    const angle = [once(b.s, 'turn:delta'), once(old.s, 'turn:delta')]
    assert.ok((await a.s.emitWithAck('turn:set', 'world', copy, 83)).ok)
    assert.deepEqual(await Promise.all(angle), [
      ['world', [83]],
      ['world', [[copy, 83]]],
    ])
    async function act(payload) {
      const updates = [a, b, old].map(({ s }) => once(s, 'state'))
      assert.ok((await a.s.emitWithAck('act', payload)).ok)
      await Promise.all(updates)
      for (const viewer of [a, b, old]) assert.deepEqual(viewer.me, wire(game.store.me(id)))
      assert.equal(old.raw.bag, undefined)
      assert.ok(Array.isArray(old.raw.me.items))
    }
    await act({ type: 'feed' })
    assert.equal(a.raw.bag, 1)
    assert.equal(b.raw.bag, 1)
    for (const key of ['friends', 'geneVials', 'geneHistory']) {
      assert.equal(a.raw.me[key], undefined)
      assert.deepEqual(old.raw.me[key], [])
    }
    const friend = game.store.login().result.id
    await act({ type: 'friend', to: friend, added: true })
    assert.deepEqual(a.raw.me.friends, [friend])
    a.s.emit('syncBag')
    await once(a.s, 'state')
    assert.ok(a.raw.me.items)
    assert.deepEqual(a.raw.me.friends, [friend])
    await act({ type: 'buy', key: 'toy1' })
    assert.equal(a.raw.bag[0], 1)
    assert.equal(b.raw.bag[0], 3)
    assert.equal(b.raw.me.friends, undefined)
    await act({ type: 'friend', to: friend, added: false })
    assert.deepEqual(b.raw.me.friends, [])
    await act({ type: 'buy', key: 'syringe' })
    await act({ type: 'auctionList', price: 30, preview: auctionPreview(a.me), requestId: 'list' })
    const [lot] = game.store.auction()
    const v2 = await tab(true, user, 2)
    const buyer = await tab(false, game.store.login().result)
    const updates = [a, b, old, v2].map(({ s }) => once(s, 'state'))
    assert.ok(
      (
        await buyer.s.emitWithAck('act', {
          type: 'auctionBuy',
          id: lot.id,
          price: lot.price,
          previous: lot.bid,
          preview: auctionPreview(buyer.me, lot),
          requestId: 'buy',
        })
      ).ok,
    )
    await Promise.all(updates)
    for (const legacy of [old, v2]) {
      assert.deepEqual(legacy.notices, [['auctionSold', 30]])
      assert.equal(legacy.me.auctionAlerts, undefined)
    }
    assert.ok(v2.raw.bag)
    for (const peer of [a, b, buyer]) assert.deepEqual(peer.notices, [])
    assert.equal(buyer.me.auctionAlerts, undefined)
    const rejoined = await tab()
    const [sale] = rejoined.me.auctionAlerts
    assert.equal(sale.kind, 'auctionSold')
    assert.equal(sale.name, buyer.me.name)
    assert.equal(sale.read, false)
    assert.equal(sale.lotId, lot.id)
    const reads = [a, b, rejoined].map(({ s }) => once(s, 'state'))
    assert.ok((await b.s.emitWithAck('act', { type: 'readAuction', id: sale.id, through: true })).ok)
    await Promise.all(reads)
    for (const peer of [a, b, rejoined]) {
      assert.deepEqual(peer.me.auctionAlerts, [{ ...sale, read: true }])
      assert.deepEqual(peer.notices, [])
      assert.doesNotMatch(JSON.stringify(peer.raw), /auctionSold/)
    }
    a.s.emit('syncBag')
    await once(a.s, 'state')
    assert.deepEqual(a.raw.me.auctionAlerts, b.me.auctionAlerts)
  },
)
