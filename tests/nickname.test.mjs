import assert from 'node:assert/strict'
import test from 'node:test'
import { lstatSync, mkdirSync, mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { nicknameInfo, limitNickname } from '../shared/nickname.mjs'
import { createStore } from '../server/store.mjs'

test('nickname input counts normalized Unicode code points and keeps grapheme boundaries', () => {
  const full = '🌲'.repeat(16)
  assert.equal(limitNickname(full + 'X'), full)
  assert.equal(limitNickname('Зима '), 'Зима ')
  assert.equal(limitNickname('Я'.repeat(15) + '👩🏽‍🚀'), 'Я'.repeat(15))
  assert.equal(limitNickname('Я'.repeat(12) + '👩🏽‍🚀!'), 'Я'.repeat(12) + '👩🏽‍🚀')
  assert.equal(nicknameInfo('  Ａ   е\u0308 ').normalized, 'A ё')
  assert.equal(nicknameInfo('  Ａ   е\u0308 ').length, 3)
  assert.equal(nicknameInfo('е\u0308').valid, false)
  assert.equal(nicknameInfo('Я'.repeat(14) + 'ﬃ').valid, false)
  assert.equal(nicknameInfo('👩🏽‍🚀').valid, true)
  for (const value of ['   ', 'А', '\u2800\u2800', 'a\u200Db', 'a\u202eb', '\ud800b'])
    assert.equal(nicknameInfo(value).valid, false)
})

test('the server rejects overflow without truncating, checks normalized availability and keeps chat limits', (t) => {
  const store = createStore(':memory:')
  t.after(() => store.close())
  const { id } = store.login().result
  const other = store.login().result.id
  const full = '🌲'.repeat(16)
  const profile = (name) => ({ type: 'profile', name })
  const before = store.me(id)
  for (const name of [full + 'Z', 'Я'.repeat(14) + 'ﬃ', '', 'A', 42, null, ['Снег']])
    assert.throws(() => store.act(id, profile(name)), /INVALID/)
  assert.deepEqual(store.me(id), before)
  store.act(id, profile(full))
  assert.equal(store.player(id).name, full)
  store.act(id, profile('  Ａ   е\u0308  '))
  assert.equal(store.player(id).name, 'A ё')
  assert.throws(() => store.act(other, profile('a Ё')), /NAME_TAKEN/)
  assert.equal(store.me(other).registered, false)
  const chat = (text) => store.act(id, { type: 'chat', text }).message.text
  assert.equal(chat('  🌲  '), '🌲')
  assert.equal(chat('Я'.repeat(200)).length, 200)
  assert.throws(() => chat('Я'.repeat(201)), /INVALID/)
})

test('legacy players can update a photo and shorten their name without automatic truncation', (t) => {
  const work = fileURLToPath(new URL('../work/', import.meta.url))
  mkdirSync(work, { recursive: true })
  assert.ok(!lstatSync(work).isSymbolicLink())
  const dir = mkdtempSync(join(work, 'nickname-'))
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
  const { id } = store.login().result
  store.act(id, { type: 'profile', name: 'Зима' })
  store.close()
  store = null
  const name = 'Я'.repeat(24)
  db = new DatabaseSync(path)
  db.prepare("UPDATE players SET nickname=?,data=json_set(data,'$.name',?) WHERE id=?").run(
    name.toLowerCase(),
    name,
    id,
  )
  db.close()
  store = createStore(path)
  const photo = Buffer.from('new avatar')
  store.act(id, { type: 'profile', name, avatar: 'upload' }, photo)
  assert.deepEqual(Buffer.from(store.avatar(id)), photo)
  assert.equal(store.me(id).name, name)
  assert.equal(nicknameInfo(name, name).valid, true)
  assert.equal(limitNickname(name + 'Z', name), name)
  assert.equal(limitNickname('ЯZ' + name.slice(1), name), name)
  assert.equal(limitNickname('Ф'.repeat(17), name), 'Ф'.repeat(16))
  const full = 'Ёлочка'.padEnd(16, 'я')
  assert.equal(limitNickname('Ёл' + 'x' + full.slice(2), '', full), full)
  let current = name
  while (current.length > 16) {
    const edited = limitNickname(current.slice(1), name, current)
    assert.equal(edited.length, current.length - 1)
    assert.equal(nicknameInfo(edited, name).valid, edited.length <= 16)
    current = edited
  }
  assert.throws(() => store.act(id, { type: 'profile', name: name.slice(1), avatar: '' }), /INVALID/)
  assert.deepEqual(Buffer.from(store.avatar(id)), photo)
  store.act(id, { type: 'profile', name: current })
  assert.equal(store.me(id).name, current)
  assert.throws(() => store.act(id, { type: 'profile', name }), /INVALID/)
})

test('Twitch keeps its display name across avatar changes, custom renames and re-login', (t) => {
  const store = createStore(':memory:')
  t.after(() => store.close())
  const user = { id: '934', name: 'Ａ' + 'Winter'.repeat(4) }
  const { id } = store.login(null, user).result
  store.act(id, { type: 'profile', avatar: 'upload' }, Buffer.from('portrait'))
  store.act(id, { type: 'profile', name: user.name.normalize('NFKC'), avatar: '' })
  assert.equal(store.me(id).name, user.name)
  assert.throws(() => store.act(id, { type: 'profile', name: 'Z'.repeat(17) }), /INVALID/)
  store.act(id, { type: 'profile', name: 'Ёлочка' })
  assert.equal(store.login(null, user).result.id, id)
  assert.equal(store.me(id).name, 'Ёлочка')
  assert.equal(store.me(id).twitchName, user.name)
})
