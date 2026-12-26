import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { io } from 'socket.io-client'
import { createStore } from '../server/store.mjs'
import { createGameServer } from '../server/app.mjs'
import { byId, cosmetics, slots } from '../shared/cosmetics.mjs'
import { discoveryKeys } from '../shared/discoveries.mjs'

const blank = Object.fromEntries(slots.map((slot) => [slot, '']))
const paid = cosmetics.filter((c) => c.price > 0)
const first = paid[0]
const pieces = slots.map(
  (slot) => paid.find((c) => c.slot === slot) ?? cosmetics.find((c) => c.slot === slot),
)
const style = Object.fromEntries(pieces.map((c) => [c.slot, c.id]))
const purchase = pieces.filter((c) => c.price > 0).map((c) => c.id)
const cost = pieces.reduce((sum, c) => sum + c.price, 0)
const outfit = { type: 'profile', style, purchase }
const single = { type: 'profile', style: { [first.slot]: first.id }, purchase: [first.id] }

test('Ducky is earned from the whole album and is never listed as a purchase or medal reward', () => {
  const reward = byId.get('d10')
  assert.equal(reward.slot, 'badge')
  assert.equal(reward.discoveries, discoveryKeys.length)
  assert.ok(!Object.hasOwn(reward, 'price') && !Object.hasOwn(reward, 'medals'))
  assert.ok(reward.ru && reward.en)
  assert.equal(reward.image, '/guide/duck.webp')
  assert.ok(existsSync(new URL('../public' + reward.image, import.meta.url)))
})

function setup(t) {
  const s = createStore(':memory:')
  t.after(() => s.close())
  const { id, token } = s.login().result
  return { s, id, token }
}

test('a guest buys a full outfit once, shares only equipped slots and keeps progress on Twitch login', (t) => {
  const { s, id, token } = setup(t)
  assert.deepEqual(s.me(id).style, blank)
  assert.deepEqual(s.me(id).unlocked, [])
  s.reward(id, cost)
  const receipt = s.act(id, { ...outfit, price: 0, coins: 999999, requestId: 'checkout' })
  assert.deepEqual(receipt.result, { spent: cost, purchased: purchase })
  assert.deepEqual([...receipt.publicIds], [id])
  assert.equal(s.me(id).registered, false)
  assert.equal(s.me(id).coins, 150)
  assert.deepEqual(s.act(id, { ...outfit, requestId: 'checkout' }).result, receipt.result)
  const repeat = s.act(id, outfit)
  assert.deepEqual(repeat.result, { spent: 0, purchased: [] })
  assert.equal(repeat.publicIds.size, 0)
  assert.equal(s.me(id).coins, 150)
  for (const view of [s.player(id), s.players()[0], s.tree(id)]) {
    assert.deepEqual(view.style, style)
    assert.ok(!('unlocked' in view))
    view.style.frame = 'client edit'
  }
  assert.deepEqual(s.player(id).style, style)
  s.act(id, { type: 'profile', style: { frame: '' } })
  assert.deepEqual(s.me(id).style, { ...style, frame: '' })
  s.act(id, { type: 'profile', style: { frame: style.frame } })
  assert.equal(s.act(id, { type: 'hourly' }).publicIds.size, 0)
  const twitch = s.login(token, { id: '123', name: 'RealName', avatar: 'https://example.test/twitch' })
  assert.equal(twitch.result.id, id)
  assert.equal(s.player(id).twitchName, 'RealName')
  assert.equal(s.player(id).avatar, '')
  assert.deepEqual(s.me(id).style, style)
  assert.deepEqual(s.me(id).unlocked, purchase)
  s.act(id, { type: 'profile', name: 'Лис', style: blank, twitchName: 'FakeName' })
  assert.equal(s.player(id).avatar, 'https://example.test/twitch')
  assert.equal(s.player(id).twitchName, 'RealName')
  assert.equal(s.player(id).name, 'Лис')
})

test('rejected combinations cannot change money, name, owned collection or photo', (t) => {
  const { s, id } = setup(t)
  const avatar = Buffer.from('original')
  s.act(id, { type: 'profile', avatar: 'upload' }, avatar)
  assert.equal(s.me(id).registered, false)
  const before = s.me(id)
  const taken = s.me(s.login().result.id).name
  const wrong = slots.find((slot) => slot !== first.slot)
  for (const [data, error] of [
    [{ ...outfit, name: taken }, /NAME_TAKEN/],
    [{ ...outfit, price: -1 }, /COINS/],
    [{ ...single, purchase: [] }, /ITEM/],
    [{ ...single, purchase: [first.id, first.id] }, /INVALID/],
    [{ ...single, purchase: 'yes' }, /INVALID/],
    [{ ...single, style: { [wrong]: first.id } }, /ITEM/],
    [{ ...single, style: { [first.slot]: '' } }, /INVALID/],
    [{ ...single, style: { [first.slot]: 42 } }, /INVALID/],
    [{ ...single, style: { [first.slot]: 'missing' } }, /ITEM/],
    [{ ...single, style: { other: 'x' } }, /INVALID/],
    [{ ...single, style: JSON.parse('{"__proto__":""}') }, /INVALID/],
    [{ ...single, style: null }, /INVALID/],
    [{ ...single, style: [] }, /INVALID/],
    [{ ...single, style: undefined }, /INVALID/],
  ]) {
    assert.throws(() => s.act(id, { name: 'Новый ник', avatar: '', ...data }), error)
    assert.deepEqual(s.me(id), before)
    assert.deepEqual(Buffer.from(s.avatar(id)), avatar)
  }
  s.reward(id, cost)
  assert.throws(() => s.act(id, { ...outfit, avatar: 'malformed' }), /AVATAR/)
  assert.equal(s.me(id).coins, 150 + cost)
  assert.deepEqual(s.me(id).unlocked, [])
  const free = Object.fromEntries(cosmetics.filter((c) => c.price === 0).map((c) => [c.slot, c.id]))
  assert.deepEqual(s.act(id, { type: 'profile', style: free }).result, { spent: 0, purchased: [] })
  assert.deepEqual(s.me(id).style, { ...blank, ...free })
  assert.equal(s.me(id).registered, false)
  assert.deepEqual(s.me(id).unlocked, [])
})

test('legacy guest migrates without losing photo, purchases survive restart and Twitch linking', (t) => {
  const work = fileURLToPath(new URL('../work/qa-server/', import.meta.url))
  mkdirSync(work, { recursive: true })
  const dir = mkdtempSync(join(work, 'cosmetics-'))
  const path = join(dir, 'test.sqlite')
  let s = createStore(path)
  t.after(() => {
    s.close()
    for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(path + suffix, { force: true })
    rmdirSync(dir)
  })
  const { id, token } = s.login().result
  s.act(id, { type: 'profile', avatar: 'upload' }, Buffer.from('photo'))
  s.act(id, { type: 'feed' })
  const before = s.me(id)
  s.close()
  const db = new DatabaseSync(path)
  db.exec("UPDATE players SET data=json_remove(data,'$.style','$.unlocked')")
  db.close()
  s = createStore(path)
  assert.equal(s.session(token), id)
  assert.deepEqual(s.me(id), before)
  s.reward(id, cost)
  s.act(id, single)
  assert.equal(s.act(id, outfit).result.spent, cost - first.price)
  s.close()
  s = createStore(path)
  assert.equal(s.me(id).coins, 150)
  assert.deepEqual(new Set(s.me(id).unlocked), new Set(purchase))
  assert.deepEqual(s.player(id).style, style)
  s.login(token, { id: '989', name: 'Linked', avatar: 'https://example.test/photo' })
  assert.equal(s.me(id).avatar, before.avatar)
  s.act(id, { type: 'profile', style: { portrait: '' } })
  assert.equal(s.player(id).avatar, before.avatar)
})

test('Twitch supplies a missing photo and refreshes it without undoing a player choice', (t) => {
  const s = createStore(':memory:')
  t.after(() => s.close())
  const { id, token } = s.login().result
  const user = { id: '123', name: 'TwitchFox', avatar: 'https://static-cdn.jtvnw.net/fox.png' }
  s.act(id, { type: 'profile', name: 'Лисёнок' })
  s.login(token, user)
  assert.equal(s.me(id).name, 'Лисёнок')
  assert.equal(s.me(id).avatar, user.avatar)
  const updated = { ...user, avatar: 'https://static-cdn.jtvnw.net/winter.png' }
  s.login(null, updated)
  assert.equal(s.me(id).avatar, updated.avatar)
  s.act(id, { type: 'profile', avatar: '' })
  s.login(null, user)
  assert.equal(s.me(id).avatar, '')
  s.act(id, { type: 'profile', avatar: 'upload' }, Buffer.from('local'))
  const upload = s.me(id).avatar
  s.login(null, updated)
  assert.equal(s.me(id).avatar, upload)
})

test(
  'two tabs serialize profile uploads and only pay once, hidden photo stays accessible to its owner',
  { timeout: 10000 },
  async (t) => {
    const game = createGameServer({ dbPath: ':memory:', twitch: () => false })
    const clients = []
    t.after(async () => {
      for (const socket of clients) socket.close()
      await game.close()
    })
    game.server.listen(0, '127.0.0.1')
    await once(game.server, 'listening')
    const url = 'http://127.0.0.1:' + game.server.address().port
    const res = await fetch(url + '/api/session', { method: 'POST' })
    const Cookie = res.headers.get('set-cookie').split(';')[0]
    const { me } = await res.json()
    game.store.reward(me.id, cost)
    async function tab() {
      const socket = io(url, { extraHeaders: { Cookie }, forceNew: true, transports: ['websocket'] })
      clients.push(socket)
      await once(socket, 'state')
      return (data) => socket.timeout(2500).emitWithAck('act', data)
    }
    const [a, b] = await Promise.all([tab(), tab()])
    const avatar =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
    const [upload, remove] = await Promise.all([
      a({ type: 'profile', avatar }),
      a({ type: 'profile', avatar: '' }),
    ])
    assert.ok(upload.me.avatar)
    assert.equal(remove.me.avatar, '')
    assert.equal(game.store.me(me.id).avatar, '')
    const update = new Promise((resolve) => {
      clients[1].on('updates', (rows) => {
        const publicCard = rows.find((p) => p.id === me.id && p.style.portrait === style.portrait)
        if (publicCard) resolve(publicCard)
      })
    })
    const receipts = await Promise.all([a({ ...outfit, avatar }), b(outfit)])
    assert.equal(
      receipts.reduce((sum, r) => sum + r.result.spent, 0),
      cost,
    )
    const user = game.store.me(me.id)
    assert.equal(user.coins, 150)
    assert.ok(user.avatar)
    assert.equal((await fetch(url + user.avatar)).status, 404)
    const owner = await fetch(url + user.avatar, { headers: { Cookie } })
    assert.equal(owner.status, 200)
    assert.equal(owner.headers.get('cache-control'), 'no-store')
    const other = await fetch(url + '/api/session', { method: 'POST' })
    const visitor = other.headers.get('set-cookie').split(';')[0]
    assert.equal((await fetch(url + user.avatar, { headers: { Cookie: visitor } })).status, 404)
    const tree = await (await fetch(url + '/api/tree/' + me.id)).json()
    assert.equal(tree.avatar, '')
    assert.deepEqual(tree.style, style)
    assert.ok(!('unlocked' in tree))
    const card = await update
    assert.deepEqual(card.style, style)
    assert.equal(card.avatar, '')
    assert.ok(!('unlocked' in card))
  },
)
