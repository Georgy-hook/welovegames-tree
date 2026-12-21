import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { io } from 'socket.io-client'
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
  assert.equal(s.world().items[0].x, 0.55)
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

test('gene sale requires consent, payment and an unused offer, with refunds on cancellation and timeout', (t) => {
  const { s, a, b, c, advance } = setup(t)
  const offer = { type: 'offer', target: b, price: 151 }
  assert.throws(() => s.act(a, offer), /SYRINGE/)
  s.act(a, { type: 'buy', key: 'syringe' })
  s.act(a, offer)
  const id = s.me(b).offers[0].id
  for (const pid of [a, c]) assert.throws(() => s.act(pid, { type: 'accept', id }), /OFFER/)
  assert.throws(() => s.act(c, { type: 'decline', id }), /OFFER/)
  assert.throws(() => s.act(b, { type: 'accept', id, price: 0 }), /COINS/)
  assert.equal(s.me(a).coins, 75)
  s.act(b, { type: 'decline', id })
  assert.equal(s.me(a).syringes, 1)
  s.act(a, offer)
  s.act(a, { type: 'decline', id: s.me(a).offers[0].id })
  s.act(a, offer)
  advance(hour)
  s.cleanup()
  assert.equal(s.me(a).syringes, 1)
  assert.equal(s.me(b).offers.length, 0)
  s.act(a, { ...offer, price: 20 })
  const sale = s.me(b).offers[0]
  s.act(b, { type: 'accept', id: sale.id })
  assert.throws(() => s.act(b, { type: 'accept', id: sale.id }), /OFFER/)
  assert.equal(s.me(a).coins, 95)
  assert.equal(s.me(b).coins, 130)
  assert.equal(s.me(b).species, sale.species)
  assert.equal(s.me(b).secondary, sale.color === s.me(b).color ? null : sale.color)
})

test('guest persistence and Twitch identity survive restart without saved OAuth credentials', (t) => {
  const work = fileURLToPath(new URL('../work/', import.meta.url))
  mkdirSync(work, { recursive: true })
  const dir = mkdtempSync(join(work, 'tree-server-'))
  const path = join(dir, 'db.sqlite')
  t.after(() => {
    for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(path + suffix, { force: true })
    rmdirSync(dir)
  })
  let s = createStore(path)
  const a = s.login().result
  const b = s.login().result
  s.act(a.id, { type: 'profile', name: 'Сова' })
  assert.throws(() => s.act(b.id, { type: 'profile', name: 'сова' }), /NAME_TAKEN/)
  s.act(a.id, { type: 'feed' })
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
  assert.ok(!s.hasTwitchSession(identity.id))
  const next = s.login(null, identity).result
  assert.equal(next.id, b.id)
  assert.equal(s.me(next.id).name, 'Друг')
  assert.equal(s.me(next.id).twitchName, identity.name)
  s.logoutTwitch(identity.id)
  assert.ok(!s.session(next.token))
  s.close()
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
    const next = once(b.socket, 'chat')
    await a.act({ type: 'chat', text: 'Зима' })
    assert.equal((await next)[0].text, 'Зима')
    const invalid = await a.act({ type: 'profile', name: 'Ёлка', avatar: 'data:image/png;base64,ABCD' })
    assert.equal(invalid.error, 'AVATAR')
    const avatar =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
    const profile = await a.act({ type: 'profile', name: 'Ёлка', avatar })
    assert.ok(profile.ok)
    assert.equal((await fetch(url + profile.me.avatar)).headers.get('content-type'), 'image/webp')
    await a.act({ type: 'buy', key: 'syringe' })
    const pending = once(b.socket, 'state')
    await a.act({ type: 'offer', target: b.me.id, price: 17 })
    const [{ me }] = await pending
    const data = { type: 'accept', id: me.offers[0].id }
    const sold = await Promise.all([b.act(data), c.act(data)])
    assert.equal(sold.filter((x) => x.ok).length, 1)
    assert.equal(g.store.me(b.me.id).coins, 133)
    const end = once(b.socket, 'disconnect')
    await post('logout', { Cookie: b.Cookie })
    await end
    assert.notEqual((await (await post('session', { Cookie: b.Cookie })).json()).me.id, b.me.id)
  },
)
