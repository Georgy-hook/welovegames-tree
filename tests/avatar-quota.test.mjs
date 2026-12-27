import assert from 'node:assert/strict'
import { once } from 'node:events'
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, rmdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { io } from 'socket.io-client'
import { createGameServer } from '../server/app.mjs'
import { createStore } from '../server/store.mjs'
import { AVATAR_LIMIT, AVATAR_MAX_BYTES, AVATAR_SIDE, AVATAR_WINDOW } from '../shared/avatar.mjs'
import { cosmetics } from '../shared/cosmetics.mjs'

const photos = ['moon', 'book', 'coin', 'menu', 'avatar', 'chat'].map((name) =>
  readFileSync(new URL('../public/hud/' + name + '.webp', import.meta.url)),
)
const profile = { type: 'profile' }
const upload = { ...profile, avatar: 'upload' }
const full = { message: 'AVATAR_LIMIT' }
const start = Date.UTC(2026, 11, 31, 23, 59, 58)

test('Only distinct commits use slots, each released exactly 24 hours after its own upload', (t) => {
  assert.equal(AVATAR_LIMIT, 5)
  assert.equal(AVATAR_WINDOW, 24 * 60 * 60 * 1000)
  let time = start
  const store = createStore(':memory:', [], undefined, () => time)
  t.after(() => store.close())
  const { id } = store.login().result
  const other = store.login().result.id
  assert.ok(!('avatarResets' in store.me(id)))
  assert.throws(() => store.act(id, upload), { message: 'AVATAR' })
  assert.throws(() => store.act(id, upload, Buffer.alloc(0)), { message: 'AVATAR' })
  const deadlines = []
  for (let i = 0; i < AVATAR_LIMIT; i++) {
    time = start + i * 1000
    store.act(id, { ...upload, requestId: 'photo-' + i }, photos[i])
    deadlines.push(time + AVATAR_WINDOW)
    assert.deepEqual(store.me(id).avatarResets, deadlines)
  }
  const saved = store.me(id)
  // Replay an *older* successful request after newer commits. Comparing
  // with the current photo alone would reject it or restore the old one.
  store.act(id, { ...upload, requestId: 'photo-0' }, photos[0])
  assert.throws(
    () => store.act(id, { ...upload, requestId: 'photo-0', avatar: 'different' }, photos[5]),
    { message: 'INVALID' },
  )
  assert.deepEqual(store.me(id), saved)
  const current = photos[AVATAR_LIMIT - 1]
  assert.deepEqual(Buffer.from(store.avatar(id)), current)
  store.act(id, { ...upload, name: 'Frost' }, Buffer.from(current))
  assert.equal(store.me(id).name, 'Frost')
  assert.equal(store.me(id).avatar, saved.avatar)
  assert.deepEqual(store.me(id).avatarResets, deadlines)
  for (const card of [store.player(id), store.tree(id), ...store.players()])
    assert.ok(!('avatarResets' in card))
  store.act(other, { ...upload, requestId: 'photo-0' }, photos[0])
  assert.deepEqual(store.me(other).avatarResets, [time + AVATAR_WINDOW])

  time = deadlines[0] - 1
  assert.throws(() => store.act(id, upload, photos[5]), full)
  assert.deepEqual(store.me(id).avatarResets, deadlines)
  time++
  assert.deepEqual(store.me(id).avatarResets, deadlines.slice(1))
  store.act(id, upload, photos[5])
  assert.deepEqual(store.me(id).avatarResets, [...deadlines.slice(1), time + AVATAR_WINDOW])
  assert.throws(() => store.act(id, upload, current), full)
  time += AVATAR_WINDOW
  assert.ok(!('avatarResets' in store.me(id)))
  assert.deepEqual(Buffer.from(store.avatar(id)), photos[5])
})

test('A rejected photo rolls back the entire checkout, but style and nickname edits remain available', (t) => {
  const store = createStore(':memory:')
  t.after(() => store.close())
  const { id } = store.login().result
  const portrait = cosmetics.find((c) => c.slot === 'portrait' && c.price > 0)
  const outfit = {
    ...profile,
    style: { portrait: portrait.id },
    purchase: [portrait.id],
    name: 'Snowfall',
  }
  store.reward(id, portrait.price)
  const taken = store.me(store.login().result.id).name
  assert.throws(() => store.act(id, { ...upload, name: taken }, photos[0]), { message: 'NAME_TAKEN' })
  for (const photo of photos.slice(0, AVATAR_LIMIT)) store.act(id, upload, photo)
  const before = store.me(id)
  assert.throws(() => store.act(id, { ...upload, ...outfit }, photos[5]), full)
  assert.deepEqual(store.me(id), before)
  assert.deepEqual(Buffer.from(store.avatar(id)), photos[4])
  assert.equal(store.act(id, outfit).result.spent, portrait.price)
  assert.equal(store.me(id).name, outfit.name)
  assert.equal(store.player(id).avatar, '')
  store.act(id, { ...profile, style: { portrait: '' } })
  assert.equal(store.player(id).avatar, before.avatar)
  assert.deepEqual(store.me(id).avatarResets, before.avatarResets)
})

test('Twitch refresh, removal and restart preserve the same private upload history', (t) => {
  const work = fileURLToPath(new URL('../work/', import.meta.url))
  mkdirSync(work, { recursive: true })
  assert.ok(!lstatSync(work).isSymbolicLink())
  const dir = mkdtempSync(join(work, 'avatar-quota-'))
  const path = join(dir, 'test.sqlite')
  const open = () => createStore(path, [], undefined, () => start)
  let store
  t.after(() => {
    store?.close()
    assert.ok(!lstatSync(dir).isSymbolicLink())
    for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(path + suffix, { force: true })
    rmdirSync(dir)
  })
  const twitch = { id: '347', name: 'Winter', avatar: 'https://static-cdn.jtvnw.net/winter.png' }
  store = open()
  const { id } = store.login(null, twitch).result
  const fresh = { ...twitch, avatar: 'https://static-cdn.jtvnw.net/frost.png' }
  assert.equal(store.login(null, fresh).result.id, id)
  assert.equal(store.me(id).avatar, fresh.avatar)
  assert.ok(!('avatarResets' in store.me(id)))
  for (const photo of photos.slice(0, AVATAR_LIMIT - 1)) store.act(id, upload, photo)
  const last = { ...upload, requestId: 'last-upload' }
  store.act(id, last, photos[4])
  const before = store.me(id)
  store.close()
  store = null
  store = open()
  assert.equal(store.login(null, twitch).result.id, id)
  assert.equal(store.me(id).avatar, before.avatar)
  assert.deepEqual(Buffer.from(store.avatar(id)), photos[4])
  store.act(id, { ...profile, avatar: '' })
  assert.equal(store.avatar(id), undefined)
  assert.equal(store.login(null, fresh).result.id, id)
  // A delayed retry must never resurrect the photo the user removed.
  store.act(id, last, photos[4])
  assert.equal(store.avatar(id), undefined)
  assert.equal(store.me(id).avatar, '')
  assert.deepEqual(store.me(id).avatarResets, before.avatarResets)
  assert.throws(() => store.act(id, upload, photos[4]), full)
})

async function setup(t) {
  const game = createGameServer({ dbPath: ':memory:', twitch: () => false })
  const sockets = []
  t.after(async () => {
    for (const socket of sockets) socket.close()
    await game.close()
  })
  game.server.listen(0, '127.0.0.1')
  await once(game.server, 'listening')
  const url = 'http://127.0.0.1:' + game.server.address().port
  const session = await fetch(url + '/api/session', { method: 'POST' })
  const Cookie = session.headers.get('set-cookie').split(';')[0]
  const { me } = await session.json()
  async function tab() {
    const socket = io(url, { extraHeaders: { Cookie }, forceNew: true, transports: ['websocket'] })
    sockets.push(socket)
    await once(socket, 'state')
    return (photo, requestId, extra) => {
      const avatar = 'data:image/webp;base64,' + photo.toString('base64')
      return socket.timeout(3000).emitWithAck('act', { ...profile, avatar, requestId, ...extra })
    }
  }
  return { store: game.store, url, me, tab }
}

test(
  'Byte and side limits reject large or elongated uploads without consuming a slot',
  { timeout: 10000 },
  async (t) => {
    const { store, me, tab } = await setup(t)
    const submit = await tab()
    const large = readFileSync(new URL('../public/art/draw/stall.webp', import.meta.url))
    assert.ok(large.length > AVATAR_MAX_BYTES)
    assert.throws(() => store.act(me.id, upload, large), { message: 'AVATAR' })
    const invalid = { ok: false, error: 'AVATAR' }
    assert.deepEqual(await submit(large, 'oversize'), invalid)
    // Either side can exceed 512 even if the image fits the pixel budget.
    for (const name of ['hud/green', 'art/panel-2x']) {
      const photo = readFileSync(new URL('../public/' + name + '.webp', import.meta.url))
      const { width, height } = await sharp(photo).metadata()
      assert.ok(photo.length <= AVATAR_MAX_BYTES && width * height <= 512 ** 2)
      assert.ok(Math.max(width, height) > 512)
      assert.deepEqual(await submit(photo, 'side-' + width), invalid)
    }
    assert.ok(!('avatarResets' in store.me(me.id)))
    assert.equal(store.avatar(me.id), undefined)
    const saved = await submit(photos[4], 'valid')
    assert.equal(saved.me.avatarResets.length, 1)
  },
)

test(
  'Two sockets competing for the last slot commit exactly one photo and can retry its receipt',
  { timeout: 10000 },
  async (t) => {
    const { store, url, me, tab } = await setup(t)
    for (const photo of photos.slice(0, AVATAR_LIMIT - 1)) store.act(me.id, upload, photo)
    const tabs = await Promise.all([tab(), tab()])
    const send = (i) => tabs[i](photos[4 + i], 'race-' + i, { name: 'Frost' + i })
    const results = await Promise.all([send(0), send(1)])
    const winner = results.findIndex((r) => r.ok)
    assert.notEqual(winner, -1)
    assert.deepEqual(results[1 - winner], { ok: false, error: 'AVATAR_LIMIT' })
    const saved = results[winner].me
    assert.equal(saved.avatarResets.length, AVATAR_LIMIT)
    assert.equal(store.me(me.id).name, 'Frost' + winner)
    assert.equal((await send(winner)).me.avatar, saved.avatar)
    const duplicate = await tabs[1 - winner](photos[4 + winner], 'same-crop')
    assert.equal(duplicate.me.avatar, saved.avatar)
    assert.deepEqual(store.me(me.id).avatarResets, saved.avatarResets)
    const response = await fetch(url + saved.avatar)
    assert.equal(response.headers.get('content-type'), 'image/webp')
    const bytes = Buffer.from(await response.arrayBuffer())
    assert.ok(bytes.length > 0 && bytes.length <= AVATAR_MAX_BYTES)
    assert.deepEqual(bytes, Buffer.from(store.avatar(me.id)))
    const { format, width, height } = await sharp(bytes).metadata()
    assert.deepEqual([format, width, height], ['webp', AVATAR_SIDE, AVATAR_SIDE])
  },
)
