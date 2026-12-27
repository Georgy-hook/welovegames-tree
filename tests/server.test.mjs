import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { io } from 'socket.io-client'
import { DatabaseSync } from 'node:sqlite'
import { treeLimit } from '../shared/ornaments.mjs'
import { graftPreview } from '../shared/genes.mjs'
import { DEFAULT_TINSEL, tinsels } from '../shared/tinsels.mjs'
import { inside } from '../src/tree/perches.js'
import { arrange } from '../src/tree/layout.js'
import { growth } from '../src/tree/growth.js'
import { createStore } from '../server/store.mjs'
import { createGameServer } from '../server/app.mjs'

const hour = 3600000
function setup(t) {
  let time = 1750000000000
  const s = createStore(
    ':memory:',
    [],
    () => false,
    () => time,
  )
  const [a, b, c] = Array.from({ length: 3 }, () => s.login().result.id)
  t.after(() => s.close())
  return {
    s,
    a,
    b,
    c,
    advance: (ms) => {
      time += ms
    },
  }
}

test('hourly, growth, purchases, request retries and balances', (t) => {
  const { s, a, advance } = setup(t)
  assert.equal(s.me(a).items.length, 3)
  assert.equal(s.me(a).coins, 150)
  assert.equal(s.me(a).height, 110)
  const claim = { type: 'hourly', requestId: 'gift' }
  const gift = s.act(a, claim).result
  assert.deepEqual(s.act(a, claim).result, gift)
  assert.throws(() => s.act(a, { type: 'hourly' }), /COOLDOWN/)
  advance(hour)
  s.act(a, claim)
  assert.equal(s.me(a).items.length, 5)
  for (let i = 0; i < 3; i++) s.act(a, { type: 'feed' })
  assert.throws(() => s.act(a, { type: 'feed' }), /FOOD/)
  assert.equal(s.world().height, 140)
  assert.equal(s.me(a).contribution, 3)
  const buy = { type: 'buy', key: 'food', requestId: 'id1' }
  s.act(a, buy)
  s.act(a, buy)
  assert.equal(s.me(a).food, 1)
  assert.equal(s.me(a).coins, 125)
  const { id } = s.act(a, { type: 'buy', key: 'toy1' }).result
  assert.throws(() => s.act(a, { type: 'buy', key: 'toy8', price: 0 }), /COINS/)
  assert.throws(() => s.act(a, { type: 'buy', key: '__proto__' }), /ITEM/)
  s.act(a, { type: 'sell', id })
  assert.throws(() => s.act(a, { type: 'sell', id }), /ITEM/)
  assert.equal(s.me(a).coins, 109)
  s.reward(a, 15)
  assert.equal(s.me(a).coins, 124)
})

test('placement, world copy and ownership transfer cannot duplicate an item', (t) => {
  const { s, a, b, advance } = setup(t)
  const id = s.me(a).items[0].id
  for (const x of [0, 1, null, NaN, '0.5'])
    assert.throws(() => s.act(a, { type: 'place', id, x, y: 0.5 }), /INVALID/)
  s.act(a, { type: 'place', id, x: 0.55, y: 0.42 })
  assert.equal(s.tree(a).items.length, 1)
  s.act(a, { type: 'feed' })
  assert.equal(s.tree(a).items[0].placedHeight, 110)
  assert.equal(s.tree(a).height, 120)
  s.act(a, { type: 'remove', id })
  assert.ok(!('placedHeight' in s.me(a).items[0]))
  s.act(a, { type: 'place', id, x: 0.55, y: 0.42 })
  assert.equal(s.tree(a).items[0].placedHeight, 120)
  s.act(b, { type: 'feed' })
  assert.ok(!('coins' in s.tree(a)))
  s.act(a, { type: 'share', id })
  assert.ok(inside(s.world().items[0]))
  s.act(a, { type: 'feed' })
  assert.equal(s.world().items[0].placedHeight, 130)
  assert.equal(s.world().height, 140)
  s.act(b, { type: 'share', id: s.me(b).items[0].id })
  const copy = s.world().items[1]
  assert.equal(copy.placedHeight, 140)
  assert.ok(copy.y >= 0.14 && copy.y <= 0.9 && Math.abs(copy.x - 0.5) <= 0.075 + 0.44 * copy.y)
  s.act(a, { type: 'give', id, target: b })
  assert.equal(s.tree(a).items.length, 0)
  assert.equal(s.me(b).items.at(-1).x, null)
  assert.ok(!('placedHeight' in s.me(b).items.at(-1)))
  assert.throws(() => s.act(b, { type: 'share', id }), /SHARED/)
  assert.throws(() => s.act(a, { type: 'give', id, target: b }), /ITEM/)
  for (const i of s.me(a).items) s.act(a, { type: 'give', id: i.id, target: b })
  assert.throws(() => s.act(b, { type: 'steal', target: a }), /EMPTY/)
  const stolen = s.act(a, { type: 'steal', target: b }).result
  assert.equal(s.me(b).items.length, 5)
  assert.throws(() => s.act(a, { type: 'steal', target: b }), /COOLDOWN/)
  assert.throws(() => s.act(a, { type: 'give', id: stolen.id, target: b }), /COOLDOWN/)
  advance(3 * hour)
  assert.equal(s.me(a).giftsLeft, 3)
  s.act(a, { type: 'give', id: stolen.id, target: b })
  s.act(a, { type: 'steal', target: b })
  s.act(a, { type: 'vote', target: b })
  assert.throws(() => s.act(a, { type: 'vote', target: b }), /VOTED/)
  assert.throws(() => s.act(a, { type: 'vote', target: a }), /TARGET/)
  assert.equal(s.me(b).votes, 1)
})

test('only the recipient can use or discard a gift and no legacy sale can bypass inventory', (t) => {
  const { s, a, b, c } = setup(t)
  s.act(a, { type: 'buy', key: 'syringe' })
  assert.throws(() => s.act(a, { type: 'offer', target: b, price: 0 }), /INVALID/)
  s.act(a, { type: 'sendGene', to: b })
  const [vial] = s.me(b).geneVials
  const { id } = vial
  for (const type of ['accept', 'decline']) assert.throws(() => s.act(b, { type, id }), /INVALID/)
  const graft = { type: 'graft', id, trait: 'all', preview: graftPreview(s.me(b), vial, 'all') }
  for (const pid of [a, c]) {
    assert.throws(() => s.act(pid, graft), /GENE_MISSING/)
    assert.throws(() => s.act(pid, { type: 'discardGene', id }), /GENE_MISSING/)
  }
  assert.throws(() => s.act(b, { ...graft, price: 0 }), /INVALID/)
  s.act(b, graft)
  assert.throws(() => s.act(b, graft), /GENE_MISSING/)
  assert.equal(s.me(a).coins, 75)
  assert.equal(s.me(b).coins, 150)
  assert.equal(s.me(b).species, vial.species)
  assert.equal(s.me(b).secondary, vial.color === s.me(b).color ? null : vial.color)
})

function databaseFile(t) {
  const work = fileURLToPath(new URL('../work/qa-server/', import.meta.url))
  mkdirSync(work, { recursive: true })
  const dir = mkdtempSync(join(work, 'tree-server-'))
  const path = join(dir, 'db.sqlite')
  t.after(() => {
    for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(path + suffix, { force: true })
    rmdirSync(dir)
  })
  return path
}

test('old tinsel layouts gain a free strand and keep private purchases and saved pins across restarts', (t) => {
  const path = databaseFile(t)
  let s = createStore(path)
  const { id } = s.login().result
  const shape = { turns: 3, phase: 130, sag: 56, pins: [{ slot: 56, x: 52, y: 37 }] }
  s.act(id, { type: 'tinsel', ...shape })
  const balance = s.me(id).coins
  s.close()
  const db = new DatabaseSync(path)
  db.prepare(
    "UPDATE players SET data=json_remove(data,'$.tinsels','$.tinselKey','$.tinselHidden') WHERE id=?",
  ).run(id)
  db.close()
  s = createStore(path)
  assert.equal(s.me(id).coins, balance)
  assert.equal(s.me(id).tinselKey, DEFAULT_TINSEL)
  assert.deepEqual(s.me(id).tinsels, [DEFAULT_TINSEL])
  assert.deepEqual(s.tree(id).tinsel, shape)
  assert.equal(s.tree(id).tinselKey, DEFAULT_TINSEL)
  const { key, price } = tinsels.find((entry) => entry.price > 0)
  s.reward(id, price)
  s.act(id, { type: 'buyTinsel', key, price })
  s.act(id, { type: 'equipTinsel', key })
  s.act(id, { type: 'hideTinsel' })
  s.close()
  s = createStore(path)
  assert.equal(s.me(id).coins, balance)
  assert.equal(s.me(id).tinselKey, key)
  assert.deepEqual(s.me(id).tinsels, [DEFAULT_TINSEL, key])
  assert.equal(s.me(id).tinselHidden, true)
  assert.equal(s.tree(id).tinsel, undefined)
  assert.equal(s.tree(id).tinselKey, undefined)
  s.act(id, { type: 'equipTinsel', key })
  assert.deepEqual(s.tree(id).tinsel, shape)
  assert.equal(s.tree(id).tinselKey, key)
  s.close()
})

test('legacy reservations refund once without a graft and new inventory survives restarts', (t) => {
  const path = databaseFile(t)
  let s = createStore(path)
  const { id } = s.login().result
  const donor = s.login().result.id
  const spare = s.login().result.id
  for (let i = 0; i < 2; i++) s.act(donor, { type: 'buy', key: 'syringe' })
  const { seed, items } = s.me(id)
  s.close()
  const db = new DatabaseSync(path)
  db.prepare(
    "UPDATE players SET data=json_set(json_remove(data,'$.crown','$.grafts'),'$.color','green','$.secondary','blue') WHERE id=?",
  ).run(id)
  db.prepare("UPDATE players SET data=json_set(data,'$.syringes',0,'$.color','orange') WHERE id=?").run(
    donor,
  )
  db.exec(
    'CREATE TABLE offers(id TEXT PRIMARY KEY, seller TEXT, buyer TEXT, expires INTEGER, data TEXT)',
  )
  const reserve = db.prepare('INSERT INTO offers VALUES(?,?,?,?,?)')
  reserve.run('old', donor, spare, Date.now() - 1, '{}')
  reserve.run('pending', donor, id, Date.now() + hour, '{}')
  db.close()
  s = createStore(path)
  assert.equal(s.me(donor).syringes, 2)
  assert.equal(s.me(id).grafts, 1)
  assert.equal(s.tree(id).grafts, 1)
  assert.equal(s.tree(id).crown, undefined)
  assert.deepEqual(s.me(id).geneHistory, [])
  assert.deepEqual(s.me(id).geneVials, [])
  assert.throws(() => s.act(id, { type: 'accept', id: 'pending' }), /INVALID/)
  s.act(donor, { type: 'sendGene', to: id })
  const [vial] = s.me(id).geneVials
  s.act(id, {
    type: 'graft',
    id: vial.id,
    trait: 'color',
    preview: graftPreview(s.me(id), vial, 'color'),
  })
  s.act(spare, { type: 'buy', key: 'syringe' })
  s.act(spare, { type: 'sendGene', to: id })
  s.act(id, { type: 'friend', to: donor, added: true })
  const trim = { turns: 3, phase: 137, sag: 40, pins: [{ slot: 170, x: 42, y: 70 }] }
  s.act(id, { type: 'tinsel', ...trim })
  const before = s.me(id)
  s.close()
  s = createStore(path, [], undefined, undefined, () => 0)
  assert.equal(s.me(donor).syringes, 1)
  assert.deepEqual(s.me(id), before)
  assert.equal(s.me(id).coins, 150)
  assert.equal(s.me(id).grafts, 2)
  assert.equal(s.me(id).secondary, 'orange')
  assert.equal(s.tree(id).seed, seed)
  assert.equal(s.tree(id).crown, undefined)
  assert.equal(s.tree(id).tips, undefined)
  assert.deepEqual(s.tree(id).tinsel, trim)
  assert.deepEqual(s.me(id).items, items)
  for (let i = 0; i < 3; i++) {
    const color = s.me(id).color
    s.act(id, { type: 'feed' })
    assert.notEqual(s.me(id).color, color)
    assert.notEqual(s.me(id).color, 'orange')
    assert.equal(s.me(id).secondary, 'orange')
    assert.equal(s.me(id).species, before.species)
    assert.equal(s.me(id).grafts, 2)
  }
  s.close()
})

test('guest persistence and Twitch identity survive restart without saved OAuth credentials', (t) => {
  const path = databaseFile(t)
  let s = createStore(path)
  const a = s.login().result
  const b = s.login().result
  s.act(a.id, { type: 'profile', name: 'Сова' })
  assert.throws(() => s.act(b.id, { type: 'profile', name: 'сова' }), /NAME_TAKEN/)
  s.act(a.id, { type: 'feed' })
  const { id } = s.me(a.id).items[0]
  s.act(a.id, { type: 'place', id, x: 0.5, y: 0.5, shape: 'facet' })
  s.act(a.id, { type: 'share', id })
  const identity = { id: '123', name: 'Streamer', avatar: '' }
  const user = s.login(b.token, identity).result
  assert.equal(user.id, b.id)
  assert.ok(!s.session(b.token))
  assert.ok(s.hasTwitchSession(identity.id))
  s.act(user.id, { type: 'profile', name: 'Друг' })
  s.close()
  s = createStore(path)
  assert.equal(s.session(a.token), a.id)
  assert.equal(s.world().height, 120)
  assert.equal(s.me(a.id).height, 120)
  assert.equal(s.world().items[0].shape, 'facet')
  assert.equal(s.world().items[0].authorId, a.id)
  assert.equal(s.world().items[0].authorName, 'Сова')
  assert.equal(s.tree(a.id).items[0].shape, 'facet')
  assert.ok(!s.hasTwitchSession(identity.id))
  const next = s.login(null, identity).result
  assert.equal(next.id, b.id)
  assert.equal(s.me(next.id).name, 'Друг')
  assert.equal(s.me(next.id).twitchName, identity.name)
  s.logoutTwitch(identity.id)
  assert.ok(!s.session(next.token))
  s.close()
})

test('a reconnect cannot carry a buffered feed into another account', { timeout: 5000 }, async (t) => {
  const app = createGameServer({ dbPath: ':memory:', twitch: () => false })
  t.after(() => app.close())
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  async function login() {
    const res = await fetch(url + '/api/session', { method: 'POST' })
    const { me } = await res.json()
    return { me, cookie: res.headers.get('set-cookie').split(';')[0] }
  }
  const a = await login()
  const b = await login()
  const socket = io(url, {
    transports: ['websocket'],
    auth: { playerId: a.me.id, worldStats: true },
    extraHeaders: { Cookie: a.cookie },
    reconnection: false,
  })
  t.after(() => socket.close())
  assert.equal((await once(socket, 'state'))[0].me.id, a.me.id)
  socket.disconnect()
  socket.emit('act', { type: 'feed', requestId: 'buffered' })
  socket.io.opts.extraHeaders.Cookie = b.cookie
  const result = Promise.race([
    once(socket, 'connect_error').then(([error]) => error.message),
    once(socket, 'connect').then(() => 'connected'),
  ])
  socket.connect()
  assert.equal(await result, 'SESSION')
  assert.equal(app.store.me(b.me.id).food, b.me.food)
})

test(
  'real HTTP and socket clients, private updates, race, avatar, logout',
  { timeout: 10000 },
  async (t) => {
    const g = createGameServer({ dbPath: ':memory:', twitch: () => false })
    const clients = []
    t.after(async () => {
      for (const socket of clients) socket.close()
      await g.close()
    })
    g.server.listen(0, '127.0.0.1')
    await once(g.server, 'listening')
    const url = 'http://127.0.0.1:' + g.server.address().port
    const post = (route, headers) => fetch(url + '/api/' + route, { method: 'POST', headers })
    assert.equal((await post('session', { Origin: 'https://example.org' })).status, 403)
    async function connect(headers = {}) {
      const response = await post('session', headers)
      const { me } = await response.json()
      const Cookie = response.headers.get('set-cookie')?.split(';')[0] ?? headers.Cookie
      const socket = io(url, { extraHeaders: { Cookie }, forceNew: true, transports: ['websocket'] })
      clients.push(socket)
      await once(socket, 'state')
      return { socket, me, Cookie, act: (a) => socket.timeout(2000).emitWithAck('act', a) }
    }
    const a = await connect()
    const b = await connect()
    const c = await connect({ Cookie: b.Cookie })
    let liveWorld
    a.socket.on('world', (world) => {
      liveWorld = world
    })
    const update = once(a.socket, 'state')
    const feed = await a.act({ type: 'feed' })
    assert.ok(feed.ok)
    assert.equal(feed.me, undefined)
    assert.equal((await update)[0].me.height, 120)
    assert.equal(liveWorld.height, 120)
    assert.equal((await a.act({ type: 'feed', includeMe: true })).me.height, 130)
    const id = a.me.items[0].id
    assert.ok((await a.act({ type: 'place', id, x: 0.5, y: 0.5, shape: 'heart' })).ok)
    assert.ok((await a.act({ type: 'share', id })).ok)
    assert.equal(liveWorld.items[0].shape, 'heart')
    assert.equal(liveWorld.items[0].authorId, a.me.id)
    assert.equal(liveWorld.items[0].authorName, a.me.name)
    const guest = await (await fetch(url + '/api/tree/' + a.me.id)).json()
    assert.equal(guest.items[0].shape, 'heart')
    const next = once(b.socket, 'chat')
    await a.act({ type: 'chat', text: 'Зима' })
    assert.equal((await next)[0].text, 'Зима')
    const compact = await (await post('session?compact=1', { Cookie: b.Cookie })).json()
    const full = await (await post('session', { Cookie: b.Cookie })).json()
    assert.deepEqual(compact.players, [full.players.find((p) => p.id === b.me.id)])
    assert.ok(Number.isSafeInteger(compact.serverTime))
    assert.ok(full.serverTime >= compact.serverTime)
    assert.equal(full.players.length, 2)
    assert.equal(full.chat.length, 1)
    assert.deepEqual(compact.chat, [])
    assert.deepEqual(compact.me, full.me)
    assert.deepEqual(compact.world, full.world)
    const tab = io(url, {
      extraHeaders: { Cookie: b.Cookie },
      forceNew: true,
      transports: ['websocket'],
    })
    clients.push(tab)
    const [players, state] = await Promise.all([once(tab, 'players'), once(tab, 'state')])
    assert.deepEqual(players[0], full.players)
    assert.deepEqual(state[0].chat, full.chat)
    tab.close()
    const invalid = await a.act({ type: 'profile', name: 'Ёлка', avatar: 'data:image/png;base64,ABCD' })
    assert.equal(invalid.error, 'AVATAR')
    const avatar =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
    const profile = await a.act({ type: 'profile', name: 'Ёлка', avatar })
    assert.ok(profile.ok)
    assert.equal((await fetch(url + profile.me.avatar)).headers.get('content-type'), 'image/webp')
    await a.act({ type: 'buy', key: 'syringe' })
    const pending = once(b.socket, 'state')
    await a.act({ type: 'sendGene', to: b.me.id })
    const [{ me }] = await pending
    const [vial] = me.geneVials
    const data = { type: 'graft', id: vial.id, trait: 'all', preview: graftPreview(me, vial, 'all') }
    const applied = await Promise.all([b.act(data), c.act(data)])
    assert.equal(applied.filter((x) => x.ok).length, 1)
    assert.equal(g.store.me(b.me.id).coins, 150)
    assert.equal(g.store.me(b.me.id).geneHistory.length, 1)
    const end = once(b.socket, 'disconnect')
    await post('logout', { Cookie: b.Cookie })
    await end
    assert.notEqual((await (await post('session', { Cookie: b.Cookie })).json()).me.id, b.me.id)
  },
)
test('topper collection migrates without disturbing progress, validates and survives a restart', (t) => {
  const path = databaseFile(t)
  let s = createStore(path)
  const { id, token } = s.login().result
  assert.deepEqual(s.me(id).toppers, ['gold'])
  assert.equal(s.player(id).topper, 'gold')
  s.act(id, { type: 'feed' })
  const before = s.me(id)
  s.close()
  const legacy = new DatabaseSync(path)
  legacy.exec("UPDATE players SET data=json_remove(data,'$.topper','$.toppers')")
  legacy.close()

  s = createStore(path)
  assert.equal(s.session(token), id)
  assert.deepEqual(s.me(id), before)
  assert.throws(() => s.act(id, { type: 'buyTopper', key: 'ice', price: 0 }), /COINS/)
  assert.throws(() => s.act(id, { type: 'equipTopper', key: 'ice' }), /ITEM/)
  assert.throws(() => s.act(id, { type: 'buyTopper', key: '__proto__' }), /ITEM/)
  assert.throws(() => s.act(id, { type: 'buy', key: 'ice' }), /ITEM/)
  s.reward(id, 1070)
  const purchase = { type: 'buyTopper', key: 'crown', price: 0, requestId: 'same' }
  const events = s.act(id, purchase)
  assert.deepEqual([...events.publicIds], [id])
  s.act(id, purchase)
  assert.throws(() => s.act(id, { type: 'buyTopper', key: 'crown' }), /ITEM/)
  assert.equal(s.me(id).coins, 20)
  assert.deepEqual(s.me(id).items, before.items)
  assert.equal(s.tree(id).topper, 'crown')
  assert.ok(!('toppers' in s.tree(id)))
  assert.deepEqual(s.me(id).toppers, ['gold', 'crown'])
  s.act(id, { type: 'equipTopper', key: 'gold' })
  assert.equal(s.player(id).topper, 'gold')
  s.close()
  s = createStore(path)
  assert.equal(s.me(id).topper, 'gold')
  s.act(id, { type: 'equipTopper', key: 'crown' })
  assert.equal(s.me(id).coins, 20)
  assert.equal(s.player(id).topper, 'crown')
  s.close()
})

test('gift sources prioritize Twitch by tier, keep starter designs unique, respect disabled mode', (t) => {
  const original = process.env.TWITCH_EMOTES
  t.after(() => {
    if (original === undefined) delete process.env.TWITCH_EMOTES
    else process.env.TWITCH_EMOTES = original
  })
  process.env.TWITCH_EMOTES = '1'
  const extras = [
    { key: 'twitch_1', name: 'wlgCup', rarity: 'common', price: 36 },
    { key: 'twitch_2', name: 'Kappa', rarity: 'rare', price: 70 },
    {
      key: 'twitch_anim_2',
      name: 'Kappa',
      rarity: 'epic',
      price: 120,
      animated: true,
      staticImage: 'test',
    },
    { key: 'twitch_3', name: 'Snow', rarity: 'legendary', price: 180 },
  ]
  const path = databaseFile(t)
  const rolls = [59, 94, 60, 0, 87, 0, 88, 0, 97, 0, 98, 0, 99, 95]
  const s = createStore(path, extras, undefined, undefined, () => rolls.shift())
  const id = s.login().result.id
  const starter = s.me(id).items
  assert.equal(starter[0].key, 'twitch_1')
  assert.deepEqual(
    new Set(starter.map((i) => extras.find((c) => c.key === i.key).name)),
    new Set(['wlgCup', 'Kappa', 'Snow']),
  )
  assert.equal(s.act(id, { type: 'hourly' }).result.key, 'twitch_1')
  s.reward(id, 300)
  for (const key of ['twitch_2', 'twitch_2', 'twitch_anim_2', 'twitch_anim_2', 'twitch_3', 'toy8']) {
    assert.equal(s.act(id, { type: 'buy', key: 'box' }).result.key, key)
  }
  assert.equal(rolls.length, 0)
  s.close()
  process.env.TWITCH_EMOTES = '0'
  const local = createStore(path)
  const guest = local.login().result.id
  const keys = local.me(guest).items.map((i) => i.key)
  assert.equal(new Set(keys).size, 3)
  assert.ok(keys.every((key) => key.startsWith('toy')))
  assert.ok(local.act(guest, { type: 'hourly' }).result.key.startsWith('toy'))
  assert.ok(local.act(guest, { type: 'buy', key: 'box' }).result.key.startsWith('toy'))
  assert.throws(() => local.act(guest, { type: 'buy', key: 'twitch_1' }), /ITEM/)
  assert.ok(
    local.catalog
      .filter((c) => c.key.startsWith('twitch_'))
      .every((c) => c.hidden && !c.animated && !c.staticImage),
  )
  local.close()
})

test('only changed public cards are broadcast, chat replay is idempotent', (t) => {
  const { s, a, b } = setup(t)
  assert.equal(s.act(a, { type: 'hourly' }).publicIds.size, 0)
  assert.deepEqual([...s.act(a, { type: 'vote', target: b }).publicIds], [b])
  const message = { type: 'chat', text: 'Зима', requestId: 'send_once' }
  s.act(a, message)
  assert.equal(s.act(a, message).message, undefined)
  assert.equal(s.chat().length, 1)
  for (let i = 0; i < 55; i++) s.act(a, { type: 'chat', text: String(i) })
  assert.equal(s.chat().length, 50)
  assert.equal(s.chat()[0].text, '5')
})

test('upgrading overfull legacy trees keeps private ornaments and anonymous shared copies', (t) => {
  const path = databaseFile(t)
  const original = createStore(path)
  const { id } = original.login().result
  const [first, second] = original.me(id).items
  original.act(id, { type: 'share', id: first.id })
  const [copy] = original.world().items
  delete copy.authorId
  delete copy.authorName
  original.close()
  const legacy = {
    height: 110,
    contribution: 150,
    items: Array.from({ length: 150 }, (_, i) => ({ ...copy, id: 'legacy-' + i })),
  }
  const db = new DatabaseSync(path)
  db.prepare("UPDATE kv SET data=? WHERE key='world'").run(JSON.stringify(legacy))
  const player = JSON.parse(db.prepare('SELECT data FROM players WHERE id=?').get(id).data)
  const hanging = Array.from({ length: treeLimit(player.height) + 1 }, (_, i) => ({
    ...copy,
    id: 'my-old-' + i,
    shared: false,
  }))
  player.items.push(...hanging)
  db.prepare('UPDATE players SET data=? WHERE id=?').run(JSON.stringify(player), id)
  db.close()
  const store = createStore(path)
  try {
    assert.deepEqual(store.tree(id).items, hanging)
    const place = { type: 'place', id: second.id, x: 0.5, y: 0.25 }
    assert.throws(() => store.act(id, place), /TREE_FULL/)
    store.act(id, { type: 'remove', id: hanging[0].id })
    assert.deepEqual(store.tree(id).items, hanging.slice(1))
    assert.throws(() => store.act(id, place), /TREE_FULL/)
    assert.deepEqual(store.world(), legacy)
    assert.throws(() => store.act(id, { type: 'share', id: second.id }), /WORLD_FULL/)
    assert.deepEqual(store.world(), legacy)
    assert.equal(store.me(id).items[1].shared, false)
    // Releasing an old, formerly duplicated hook must leave every other
    // ornament where the player saw it during the move.
    const me = store.me(id)
    const moving = arrange(me.items, me.height, hanging[1], growth(me))
    const { x, y } = moving.suggest()
    store.act(id, { type: 'place', id: hanging[1].id, x, y })
    const final = store.me(id)
    const after = arrange(final.items, final.height, null, growth(final))
    assert.deepEqual(
      after.positions.slice(1).map((p) => p.point),
      moving.positions.map((p) => p.point),
    )
    assert.equal(after.positions[0].point.x, x)
    assert.equal(after.positions[0].point.y, y)
    store.act(id, { type: 'feed' })
    assert.deepEqual(store.world().items, legacy.items)
  } finally {
    store.close()
  }
})

test(
  'two socket clients racing for the last shared hook commit only one contribution',
  { timeout: 9000 },
  async (t) => {
    const app = createGameServer({ dbPath: ':memory:', twitch: () => false })
    const sockets = []
    t.after(async () => {
      for (const socket of sockets) socket.close()
      await app.close()
    })
    const { store } = app
    const limit = treeLimit(store.world().height)
    const filler = store.login().result.id
    store.reward(filler, 32 * limit)
    for (let i = 0; i < limit - 1; i++) {
      const { id } = store.act(filler, { type: 'buy', key: 'toy1' }).result
      store.act(filler, { type: 'share', id })
    }
    const before = store.world()
    app.server.listen(0, '127.0.0.1')
    await once(app.server, 'listening')
    const url = 'http://127.0.0.1:' + app.server.address().port
    async function connect() {
      const response = await fetch(url + '/api/session', { method: 'POST' })
      const { world } = await response.json()
      assert.deepEqual(world.items, before.items)
      const socket = io(url, {
        transports: ['websocket'],
        extraHeaders: { Cookie: response.headers.get('set-cookie').split(';')[0] },
      })
      sockets.push(socket)
      const [{ me }] = await once(socket, 'state')
      const payload = { type: 'share', id: me.items[0].id, requestId: 'last-hook' }
      return { me, send: () => socket.timeout(2000).emitWithAck('act', payload) }
    }
    const players = await Promise.all([connect(), connect()])
    const replies = await Promise.all(players.map((p) => p.send()))
    assert.equal(replies.filter((r) => r.ok).length, 1)
    assert.equal(replies.find((r) => !r.ok).error, 'WORLD_FULL')
    const winner = players[replies.findIndex((r) => r.ok)]
    const loser = players[replies.findIndex((r) => !r.ok)]
    const after = store.world()
    assert.equal(after.items.length, limit)
    assert.equal(after.contribution, before.contribution + 1)
    assert.deepEqual(after.items.slice(0, -1), before.items)
    assert.equal(after.items.at(-1).authorId, winner.me.id)
    assert.equal(store.me(winner.me.id).contribution, 1)
    assert.equal(store.me(winner.me.id).items[0].shared, true)
    assert.deepEqual(store.me(loser.me.id), loser.me)
    assert.equal((await winner.send()).ok, true)
    assert.equal((await loser.send()).error, 'WORLD_FULL')
    assert.deepEqual(store.world(), after)
  },
)

test('requests with a reused ID must describe the same action and cannot move funds twice', (t) => {
  const { s, a, b, c, advance } = setup(t)
  const buy = { type: 'buy', key: 'food', requestId: 'same-buy' }
  s.act(a, buy)
  assert.equal(
    s.act(a, { requestId: 'same-buy', includeMe: true, key: 'food', type: 'buy' }).result,
    undefined,
  )
  assert.throws(() => s.act(a, { ...buy, key: 'box' }), /INVALID/)
  assert.throws(() => s.act(a, { type: 'hourly', requestId: buy.requestId }), /INVALID/)
  assert.equal(s.me(a).coins, 125)
  const gift = { type: 'give', requestId: 'gift', target: b, id: s.me(a).items[0].id }
  s.act(a, gift)
  assert.equal(s.act(a, gift).ids.size, 0)
  assert.throws(() => s.act(a, { ...gift, target: c }), /INVALID/)
  assert.equal(s.me(a).giftsLeft, 2)
  advance(60000)
  s.act(a, buy)
  assert.equal(s.me(a).coins, 100)
})

test('gene gifts do not expire and discarding one does not reopen the spam window', (t) => {
  const { s, a, b, c, advance } = setup(t)
  const send = { type: 'sendGene', to: b }
  for (let i = 0; i < 3; i++) {
    if (i === 2) s.reward(a, 75)
    s.act(a, { type: 'buy', key: 'syringe' })
  }
  s.act(a, send)
  s.act(a, { type: 'sendGene', to: c })
  const [vial] = s.me(b).geneVials
  const kept = s.me(c).geneVials
  assert.throws(() => s.act(a, send), /GENE_DUPLICATE/)
  const discard = { type: 'discardGene', id: vial.id, requestId: 'discard' }
  s.act(b, discard)
  assert.deepEqual(s.me(b).geneVials, [])
  advance(hour - 1)
  assert.throws(() => s.act(a, send), /GENE_RATE/)
  assert.equal(s.me(a).syringes, 1)
  advance(1)
  s.act(a, send)
  assert.equal(s.me(a).syringes, 0)
  assert.throws(() => s.act(b, discard), /GENE_MISSING/)
  assert.notEqual(s.me(b).geneVials[0].id, vial.id)
  advance(48 * hour)
  s.cleanup()
  assert.equal(s.me(a).syringes, 0)
  assert.deepEqual(s.me(c).geneVials, kept)
})

test('gift availability refreshes an idle player and restarts the full window', (t) => {
  const { s, a, b, advance } = setup(t)
  for (const { id } of s.me(a).items) s.act(a, { type: 'give', id, target: b })
  assert.equal(s.me(a).giftsLeft, 0)
  advance(3 * hour)
  const update = s.settle()
  assert.deepEqual([...update.ids], [a])
  assert.equal(s.me(a, update).giftsLeft, 3)
  assert.equal(s.me(a, update).giftsReset, 0)
  assert.equal(s.settle(), undefined)
  const { id } = s.act(a, { type: 'hourly' }).result
  s.act(a, { type: 'give', id, target: b })
  assert.equal(s.me(a).giftsLeft, 2)
})

test('public revisions track visible changes, including theft or sale, and persist across restart', (t) => {
  const path = databaseFile(t)
  let s = createStore(path)
  const a = s.login().result.id,
    b = s.login().result.id
  let revision = s.player(a).treeRevision
  assert.ok(Number.isInteger(revision))
  function changed(actor, action) {
    const events = s.act(actor, action)
    assert.ok(events.publicIds.has(a), action.type)
    assert.ok(s.player(a).treeRevision > revision)
    revision = s.player(a).treeRevision
    assert.equal(s.tree(a).treeRevision, revision)
    assert.equal(s.me(a).treeRevision, revision)
  }
  s.act(a, { type: 'buy', key: 'food' })
  assert.equal(s.player(a).treeRevision, revision)
  const items = s.me(a).items
  changed(a, { type: 'profile', name: 'Пингвин' })
  changed(a, { type: 'feed' })
  changed(b, { type: 'vote', target: a })
  for (const [i, { id }] of items.entries())
    changed(a, { type: 'place', id, x: 0.5, y: 0.28 + i * 0.24 })
  changed(a, { type: 'remove', id: items[0].id })
  changed(a, { type: 'place', id: items[0].id, x: 0.55, y: 0.26 })
  changed(a, { type: 'sell', id: items[0].id })
  changed(a, { type: 'give', id: items[1].id, target: b })
  changed(b, { type: 'steal', target: a })
  assert.equal(s.tree(a).items.length, 0)
  s.close()
  s = createStore(path)
  assert.equal(s.tree(a).treeRevision, revision)
  s.close()
})

test('joined emoji are accepted but invisible-only text and bidi overrides are rejected', (t) => {
  const { s, a } = setup(t)
  const text = 'Зима 👩🏽‍🚀 👨‍👩‍👧‍👦'
  assert.equal(s.act(a, { type: 'chat', text }).message.text, text)
  for (const value of ['\u2800\u2800', '\u3164\u3164', '\u202eabc', '\u0300\u0300', 'a\u200db']) {
    assert.throws(() => s.act(a, { type: 'chat', text: value }), /INVALID/)
    assert.throws(() => s.act(a, { type: 'profile', name: value }), /INVALID/)
  }
})
test('sharing after growth uses the current world height and preserves the original hook', (t) => {
  const { s, a } = setup(t)
  const { id } = s.me(a).items[0]
  s.act(a, { type: 'place', id, x: 0.55, y: 0.25 })
  for (let i = 0; i < 3; i++) s.act(a, { type: 'feed' })
  const original = s.tree(a).items[0]
  s.act(a, { type: 'share', id })
  const copy = s.world().items[0]
  assert.equal(copy.placedHeight, 140)
  assert.ok(inside(copy))
  assert.equal(copy.key, original.key)
  assert.deepEqual(s.tree(a).items[0], { ...original, shared: true })
})
test('invalid rewards and balance overflow cannot corrupt an account or block a free graft', (t) => {
  const { s, a, b } = setup(t)
  for (const amount of [-1, 0, 1.1, NaN, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => s.reward(a, amount), /INVALID/)
    assert.equal(s.me(a).coins, 150)
  }
  s.act(a, { type: 'buy', key: 'syringe' })
  s.act(a, { type: 'sendGene', to: b })
  s.reward(a, Number.MAX_SAFE_INTEGER - 75)
  const [vial] = s.me(b).geneVials
  s.act(b, { type: 'graft', id: vial.id, trait: 'all', preview: graftPreview(s.me(b), vial, 'all') })
  assert.equal(s.me(a).coins, Number.MAX_SAFE_INTEGER)
  assert.equal(s.me(b).coins, 150)
  assert.equal(s.me(b).geneVials.length, 0)
})

test(
  'mixed clients get the same world after counters, new ornaments and missed messages',
  { timeout: 9000 },
  async (t) => {
    const app = createGameServer({ dbPath: ':memory:', twitch: () => false })
    const clients = []
    t.after(async () => {
      clients.forEach((s) => s.close())
      await app.close()
    })
    app.server.listen(0, '127.0.0.1')
    await once(app.server, 'listening')
    const url = 'http://127.0.0.1:' + app.server.address().port
    async function connect(worldStats) {
      const response = await fetch(url + '/api/session', { method: 'POST' })
      const { me } = await response.json()
      const socket = io(url, {
        transports: ['websocket'],
        auth: { worldStats },
        extraHeaders: { Cookie: response.headers.get('set-cookie').split(';')[0] },
      })
      clients.push(socket)
      const snapshots = [],
        counters = []
      socket.on('world', (next) => snapshots.push(next))
      socket.on('worldStats', (next) => counters.push(next))
      await once(socket, 'state')
      return { socket, snapshots, counters, me }
    }
    const viewer = await connect(true)
    const old = await connect(false)
    const player = await connect(true)
    const act = async (payload) => {
      const ack = await player.socket.timeout(2000).emitWithAck('act', payload)
      assert.equal(ack.ok, true, ack.error)
    }
    const waitFor = async (socket, event, ready) => {
      while (!ready()) await once(socket, event)
    }
    await act({ type: 'feed' })
    await waitFor(viewer.socket, 'worldStats', () => viewer.counters.at(-1)?.height === 120)
    await waitFor(old.socket, 'world', () => old.snapshots.at(-1)?.height === 120)
    assert.equal(viewer.snapshots.length, 1)
    assert.deepEqual(viewer.counters.at(-1), { height: 120, contribution: 1, online: 3 })
    assert.equal(old.counters.length, 0)
    async function share({ id }, y) {
      await act({ type: 'place', id, x: 0.5, y })
      await act({ type: 'share', id })
    }
    await share(player.me.items[0], 0.35)
    await waitFor(viewer.socket, 'world', () => viewer.snapshots.at(-1)?.items.length === 1)
    await waitFor(old.socket, 'world', () => old.snapshots.at(-1)?.items.length === 1)
    assert.deepEqual(viewer.snapshots.at(-1), old.snapshots.at(-1))
    viewer.socket.disconnect()
    await share(player.me.items[1], 0.7)
    await waitFor(old.socket, 'world', () => old.snapshots.at(-1)?.items.length === 2)
    viewer.socket.connect()
    await once(viewer.socket, 'state')
    assert.deepEqual(viewer.snapshots.at(-1), { ...app.store.world(), online: 3 })
  },
)
