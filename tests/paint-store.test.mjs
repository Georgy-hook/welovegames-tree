import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { lstatSync, mkdirSync, mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import sharp from 'sharp'
import { createStore } from '../server/store.mjs'
import {
  PAINT_PRICE,
  PAINT_SIZE,
  PAINT_WIDTH,
  PAINT_MAX,
  isPaint,
  paintShapes,
  isSurface,
} from '../shared/paint.mjs'
import { HOUR } from '../shared/draw.mjs'
import { BAG_CAPACITY } from '../shared/limits.mjs'
import { applyWorldDelta, packWorldDelta, worldDelta } from '../shared/live-tree.mjs'

const asset = fileURLToPath(new URL('../public/art/toy1.webp', import.meta.url))
const picture = await sharp(asset).resize(PAINT_SIZE, PAINT_SIZE).webp().toBuffer()
const action = (requestId = 'make-one', shape = 'round') => ({
  type: 'paint',
  requestId,
  shape,
  price: PAINT_PRICE,
  image: 'data:image/webp;base64,' + picture.toString('base64'),
})
const setup = (t, now) => {
  const s = createStore(':memory:', [], undefined, now)
  t.after(() => s.close())
  return s
}
const purchase = async (s, id, a = action()) => s.act(id, a, await s.preparePaint(id, a))
const resource = (item) => item.key.slice(6)

test('paint receipts are private for 24 hours, bind the original drawing and cannot debit twice', async (t) => {
  let time = 100_000
  const s = setup(t, () => time)
  const { id } = s.login().result
  const other = s.login().result.id
  const a = action()
  assert.equal(PAINT_PRICE, 450)
  assert.equal(paintShapes.length, 6)
  assert.ok(a.image.length <= PAINT_MAX)
  assert.equal(s.paintReceipt(id, a.requestId), null)
  await assert.rejects(purchase(s, id), /COINS/)
  assert.equal(s.me(id).coins, 150)
  s.reward(id, PAINT_PRICE - 150)
  const before = s.me(id)
  for (const [changes, reason] of [
    [{ price: 0 }, /PAINT_PRICE/],
    [{ price: '450' }, /PAINT_PRICE/],
    [{ price: undefined }, /PAINT_PRICE/],
    [{ shape: 'classic' }, /INVALID/],
    [{ yaw: -1 }, /INVALID/],
    [{ yaw: 360 }, /INVALID/],
    [{ yaw: 0.1 }, /INVALID/],
    [{ yaw: '1' }, /INVALID/],
    [{ shape: undefined }, /INVALID/],
    [{ shape: 'invalid' }, /INVALID/],
    [{ requestId: undefined }, /INVALID/],
    [{ requestId: 'bad id' }, /INVALID/],
    [{ image: '' }, /PAINT/],
    [{ image: 'a'.repeat(PAINT_MAX + 1) }, /PAINT/],
  ])
    await assert.rejects(purchase(s, id, { ...a, ...changes }), reason)
  assert.deepEqual(s.me(id), before)
  assert.throws(() => s.act(id, a, picture), /PAINT/)
  const [first, second] = await Promise.all([s.preparePaint(id, a), s.preparePaint(id, a)])
  for (const forged of [
    { ...a, shape: 'star' },
    { ...a, image: a.image + 'A' },
    { ...a, requestId: 'other-id' },
  ])
    assert.throws(() => s.act(id, forged, first), /PAINT/)
  assert.throws(() => s.act(other, a, first), /PAINT/)
  const made = s.act(id, a, first)
  const item = made.result
  assert.ok(isPaint(item.key))
  assert.notEqual(resource(item), item.id)
  assert.deepEqual(item, { id: item.id, key: item.key, x: null, y: null, shared: false, shape: 'round' })
  assert.equal(made.public, false)
  assert.equal(s.me(id).coins, 0)
  assert.equal(s.me(id).items.length, before.items.length + 1)
  assert.deepEqual(s.me(id).items.at(-1), item)
  assert.equal(s.paintReceipt(other, a.requestId), null)
  assert.equal(s.paintReceipt(id, a.requestId).id, item.id)
  assert.deepEqual(s.act(id, a, second).result, item)
  assert.equal((await purchase(s, id, { ...a, includeMe: true })).ids.size, 0)
  for (const changed of [
    { ...a, shape: 'star' },
    { ...a, image: 'bogus' },
    { ...a, yaw: 90 },
  ]) {
    await assert.rejects(purchase(s, id, changed), /INVALID/)
    assert.throws(() => s.act(id, changed, first), /INVALID/)
  }
  assert.throws(() => s.act(id, { type: 'hourly', requestId: a.requestId }), /INVALID/)
  s.act(id, { type: 'hourly', requestId: 'free' })
  assert.equal(s.paintReceipt(id, 'free'), null)
  assert.equal(
    s.catalog.some((row) => isPaint(row.key)),
    false,
  )
  assert.throws(() => s.act(id, { type: 'buy', key: item.key }), /ITEM/)
  time += 24 * HOUR - 1
  s.cleanup()
  assert.deepEqual((await purchase(s, id, a)).result, item)
  assert.equal(s.me(id).coins, 0)
  time++
  assert.equal(s.paintReceipt(id, a.requestId), null)
  s.cleanup()
  await assert.rejects(purchase(s, id, a), /COINS/)
  assert.ok(s.hasPainting(resource(item)))
})

test('personal artwork can be moved and gifted, never stolen; a shared copy survives sale', async (t) => {
  const s = setup(t)
  const { id, token } = s.login().result
  const recipient = s.login().result.id
  const thief = s.login().result.id
  s.reward(id, 2 * PAINT_PRICE)
  const a = (await purchase(s, id, action('gift', 'heart'))).result
  const b = (await purchase(s, id, action('keep', 'heart'))).result
  assert.notEqual(a.id, b.id)
  assert.notEqual(a.key, b.key)
  const resourceA = s.painting(resource(a))
  assert.ok(resourceA.length > 0)
  assert.equal(s.login(token, { id: '96', name: 'Artist', avatar: '' }).result.id, id)
  const place = (toy, x = 0.5, y = 0.25) => ({ type: 'place', id: toy.id, x, y })
  s.act(id, place(a))
  s.act(id, { ...place(a, 0.5, 0.7), shape: 'star' })
  assert.equal(s.tree(id).items[0].shape, 'star')
  s.act(id, { type: 'give', id: a.id, target: recipient })
  assert.deepEqual(s.tree(id).items, [])
  const gift = s.me(recipient).items.at(-1)
  assert.deepEqual(gift, { ...a, shape: 'star' })
  s.act(recipient, place(gift))
  let loose
  for (const toy of s.me(recipient).items) {
    if (isPaint(toy.key)) continue
    if (!loose) loose = toy
    else s.act(recipient, { type: 'sell', id: toy.id })
  }
  assert.equal(s.act(thief, { type: 'steal', target: recipient }).result.id, loose.id)
  assert.throws(() => s.act(id, { type: 'steal', target: recipient }), /EMPTY/)
  assert.equal(s.me(id).stealAt, 0)
  const initial = s.world()
  s.act(recipient, { type: 'share', id: a.id })
  s.act(id, { type: 'share', id: s.me(id).items[0].id })
  const shared = s.world()
  const copy = shared.items[0]
  assert.equal(copy.key, a.key)
  assert.equal(copy.authorId, recipient)
  assert.equal(copy.shape, 'star')
  assert.notEqual(copy.id, a.id)
  assert.throws(() => s.act(recipient, { type: 'share', id: a.id }), /SHARED/)
  const packet = packWorldDelta(worldDelta(shared, 0))
  assert.ok(Array.isArray(packet.items[0]))
  assert.deepEqual(applyWorldDelta(initial, packet), shared)
  s.act(recipient, { ...place(a), shape: 'classic' })
  assert.equal(s.world().items[0].shape, 'star')
  const coins = s.me(recipient).coins
  s.act(recipient, { type: 'sell', id: a.id })
  assert.equal(s.me(recipient).coins, coins + 225)
  assert.deepEqual(s.painting(resource(a)), resourceA)
  assert.deepEqual(s.world(), shared)
  const sale = { type: 'sell', id: b.id, requestId: 'sold' }
  s.act(id, sale)
  assert.equal(s.act(id, sale).ids.size, 0)
  assert.equal(s.painting(resource(b)), undefined)
  assert.equal(s.me(id).coins, 375)
  assert.deepEqual(s.painting(resource(a)), resourceA)
  assert.equal(s.paintReceipt(id, 'keep').key, b.key)
  assert.equal((await purchase(s, id, action('keep', 'heart'))).ids.size, 0)
  assert.equal(s.hasPainting(resource(b)), false)
  assert.doesNotMatch(
    JSON.stringify([s.me(id), s.players(), s.catalog, s.world(), s.tree(id), packet]),
    /data:image|;base64,/,
  )
})

test('SQLite commits image, price, inventory and receipt as one unit; artwork survives a restart', async (t) => {
  const work = fileURLToPath(new URL('../work/', import.meta.url))
  mkdirSync(work, { recursive: true })
  assert.ok(!lstatSync(work).isSymbolicLink())
  const dir = mkdtempSync(join(work, 'paint-store-'))
  const path = join(dir, 'test.sqlite')
  let store, db
  t.after(() => {
    if (db?.isOpen) db.close()
    store?.close()
    assert.ok(!lstatSync(dir).isSymbolicLink())
    for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(path + suffix, { force: true })
    rmdirSync(dir)
  })
  store = createStore(path)
  const { id, token } = store.login().result
  store.reward(id, PAINT_PRICE - 150)
  const before = store.me(id)
  const a = action('restart', 'facet')
  const staged = await store.preparePaint(id, a)
  db = new DatabaseSync(path)
  const count = () => db.prepare('SELECT count(*) AS n FROM paintings').get().n
  db.exec("CREATE TRIGGER stop BEFORE INSERT ON requests BEGIN SELECT RAISE(ABORT,'no receipt'); END")
  assert.throws(() => store.act(id, a, staged), /no receipt/)
  assert.equal(count(), 0)
  assert.deepEqual(store.me(id), before)
  assert.equal(store.paintReceipt(id, a.requestId), null)
  db.exec('DROP TRIGGER stop')
  store.act(id, { type: 'buy', key: 'food' })
  assert.throws(() => store.act(id, a, staged), /COINS/)
  assert.equal(count(), 0)
  store.reward(id, 25)
  const bag = Array.from({ length: BAG_CAPACITY }, (_, i) => ({ ...before.items[0], id: 't' + i }))
  const update = db.prepare("UPDATE players SET data=json_set(data,'$.items',json(?)) WHERE id=?")
  update.run(JSON.stringify(bag), id)
  assert.throws(() => store.act(id, a, staged), /LIMIT/)
  await assert.rejects(purchase(store, id, a), /LIMIT/)
  assert.equal(store.me(id).coins, PAINT_PRICE)
  assert.equal(count(), 0)
  update.run(JSON.stringify(before.items), id)
  const toy = store.act(id, a, staged).result
  assert.equal(count(), 1)
  const image = store.painting(resource(toy))
  const row = db.prepare('SELECT typeof(image) AS type FROM paintings').get()
  assert.equal(row.type, 'blob')
  const receipt = db.prepare('SELECT result FROM requests WHERE id=?').get(a.requestId)
  assert.ok(receipt.result.length < 500)
  assert.doesNotMatch(receipt.result, /data:image|base64/)
  store.act(id, { type: 'place', id: toy.id, x: 0.5, y: 0.5 })
  store.close()
  store = createStore(path)
  assert.equal(store.session(token), id)
  assert.equal(store.me(id).coins, 0)
  assert.deepEqual(store.paintReceipt(id, a.requestId), toy)
  assert.deepEqual(store.painting(resource(toy)), image)
  assert.equal(store.tree(id).items[0].key, toy.key)
  assert.equal((await purchase(store, id, a)).ids.size, 0)
  store.act(id, { type: 'sell', id: toy.id })
  assert.equal(count(), 0)
})

test('only a confirmed 2:1 glass canvas can receive a surface key and a surface receipt', async (t) => {
  const s = setup(t)
  const { id } = s.login().result
  s.reward(id, 2 * PAINT_PRICE - 150)
  const square = action('old', 'violet')
  const wide = await sharp(picture)
    .extend({ left: PAINT_WIDTH - PAINT_SIZE, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp()
    .toBuffer()
  const wrap = {
    ...action('new', 'facet'),
    image: 'data:image/webp;base64,' + wide.toString('base64'),
    surface: true,
  }
  for (const surface of [0, 1, 'true', 'false', null, [], {}]) {
    await assert.rejects(purchase(s, id, { ...wrap, surface }), /INVALID/)
    assert.equal(s.paintReceipt(id, wrap.requestId), null)
  }
  for (const a of [
    { ...wrap, surface: false },
    { ...wrap, surface: undefined },
    { ...square, surface: true },
  ]) {
    await assert.rejects(purchase(s, id, a), /PAINT/)
  }
  const [prepared, legacy] = await Promise.all([s.preparePaint(id, wrap), s.preparePaint(id, square)])
  assert.throws(() => s.act(id, { ...wrap, surface: false }, prepared), /PAINT/)
  assert.throws(() => s.act(id, { ...square, surface: true }, legacy), /PAINT/)
  assert.throws(() => s.act(id, square, prepared), /PAINT/)
  assert.throws(() => s.act(id, wrap, legacy), /PAINT/)
  assert.equal(s.me(id).coins, 2 * PAINT_PRICE)
  const old = s.act(id, square, legacy).result
  const made = s.act(id, wrap, prepared).result
  assert.ok(isSurface(made.key))
  assert.equal(isSurface(old.key), false)
  assert.equal(Object.hasOwn(made, 'surface'), false)
  assert.deepEqual((await purchase(s, id, { ...square, surface: false })).result, old)
  assert.deepEqual((await purchase(s, id, wrap)).result, made)
  for (const a of [
    { ...square, surface: true },
    { ...wrap, surface: false },
    { ...wrap, surface: undefined },
    { ...square, requestId: wrap.requestId },
  ]) {
    await assert.rejects(purchase(s, id, a), /INVALID/)
    assert.throws(() => s.act(id, a, prepared), /INVALID/)
  }
  assert.equal(s.me(id).coins, 0)
  assert.deepEqual(s.paintReceipt(id, 'old'), old)
  assert.deepEqual(s.paintReceipt(id, 'new'), made)
  const receiver = s.login().result.id
  for (const toy of s.me(receiver).items) s.act(receiver, { type: 'sell', id: toy.id })
  const bytes = s.painting(resource(made))
  const place = { type: 'place', id: made.id, x: 0.5, y: 0.5 }
  s.act(id, place)
  s.act(id, { type: 'give', id: made.id, target: receiver })
  assert.deepEqual(s.me(receiver).items, [made])
  assert.equal(s.paintReceipt(receiver, 'new'), null)
  assert.throws(() => s.act(id, { type: 'steal', target: receiver }), /EMPTY/)
  s.act(receiver, { ...place, shape: 'heart' })
  assert.equal(s.tree(receiver).items[0].key, made.key)
  const initial = s.world()
  s.act(receiver, { type: 'share', id: made.id })
  s.act(id, { type: 'share', id: old.id })
  const shared = s.world()
  const packet = packWorldDelta(worldDelta(shared, 0))
  assert.ok(packet.items.every(Array.isArray))
  assert.deepEqual(applyWorldDelta(initial, packet), shared)
  assert.deepEqual(
    shared.items.map((item) => item.key),
    [made.key, old.key],
  )
  assert.equal(shared.items[0].authorId, receiver)
  assert.equal(shared.items[0].shape, 'heart')
  assert.doesNotMatch(JSON.stringify(packet), /data:image|;base64,|"surface"/)
  const before = s.me(receiver).coins
  s.act(receiver, { type: 'sell', id: made.id })
  assert.equal(s.me(receiver).coins, before + 225)
  assert.deepEqual(s.painting(resource(made)), bytes)
})

test('The selected front is private in the bag, survives a lost receipt and is applied at first placement', async (t) => {
  const s = setup(t)
  const { id } = s.login().result
  s.reward(id, PAINT_PRICE - 150)
  const a = { ...action(), yaw: 87 }
  const toy = (await purchase(s, id, a)).result
  assert.equal(s.paintReceipt(id, a.requestId).bagYaw, 87)
  assert.deepEqual((await purchase(s, id, a)).result, toy)
  await assert.rejects(purchase(s, id, { ...a, yaw: 88 }), /INVALID/)
  assert.deepEqual(s.turnAngles(id), [])
  assert.equal(s.me(id).items.at(-1).bagYaw, 87)
  const placed = s.act(id, { type: 'place', id: toy.id, x: 0.5, y: 0.55 })
  assert.deepEqual(placed.turn, [id, toy.id, 87])
  assert.deepEqual(s.turnAngles(id), [[toy.id, 87]])
  assert.equal('bagYaw' in s.tree(id).items[0], false)
})
