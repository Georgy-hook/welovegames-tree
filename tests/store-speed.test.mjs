import { mkdirSync, mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createStore } from '../server/store.mjs'

test('public snapshots stay isolated and reflect presence, sharing and transfers', (t) => {
  const connected = new Set()
  const s = createStore(':memory:', [], (id) => connected.has(id))
  t.after(() => s.close())
  const a = s.login().result.id,
    b = s.login().result.id
  const { id } = s.me(a).items[0]
  s.act(a, { type: 'place', id, x: 0.5, y: 0.6 })
  const roster = s.players()
  roster[0].style.portrait = 'fake'
  connected.add(a)
  assert.deepEqual(s.players(), [s.player(a), s.player(b)])
  assert.notEqual(s.player(a).style.portrait, 'fake')
  const tree = s.tree(a)
  assert.equal(tree.items.length, 1)
  assert.ok(!('coins' in tree))
  const { x } = tree.items[0]
  assert.ok(x > 0 && x < 1)
  tree.items[0].x = 0
  assert.equal(s.tree(a).items[0].x, x)
  const { worldSnapshot } = s.act(a, { type: 'share', id })
  assert.equal(s.tree(a).items[0].shared, true)
  const expected = s.world()
  worldSnapshot.items[0].shape = 'invalid'
  worldSnapshot.items[0].authorId = b
  s.world().items[0].id = 'changed'
  s.world().items[0].authorName = 'changed'
  assert.deepEqual(s.world(), expected)
  s.act(a, { type: 'give', id, target: b })
  assert.deepEqual(s.tree(a).items, [])
  assert.deepEqual(s.tree(b).items, [])
  assert.deepEqual(s.world(), expected)
})

test('failed receipt serialization rolls back chat and world before publication', (t) => {
  const s = createStore(':memory:')
  t.after(() => s.close())
  const a = s.login().result.id
  const { id } = s.me(a).items[0]
  const before = s.me(a),
    world = s.world()
  // Force a late error after writing kv and player data in the transaction.
  for (const action of [{ type: 'share', id }, { type: 'feed' }, { type: 'chat', text: 'Hi' }]) {
    assert.throws(() => s.act(a, { ...action, requestId: 'retry', key: 1n }), TypeError)
    assert.deepEqual(s.me(a), before)
    assert.deepEqual(s.world(), world)
    assert.deepEqual(s.chat(), [])
  }
  const action = { type: 'feed', requestId: 'retry' }
  s.act(a, action)
  s.act(a, action)
  assert.equal(s.world().height, 120)
  const text = 'Снег "❄" \\ ]},'
  const e = s.act(a, { type: 'chat', text })
  e.message.text = 'changed'
  e.history.length = 0
  assert.equal(s.chat()[0].text, text)
})

test('world and public ornaments see other commits and survive reopening', () => {
  const work = fileURLToPath(new URL('../work/speedstore/', import.meta.url))
  mkdirSync(work, { recursive: true })
  const dir = mkdtempSync(join(work, 'store-'))
  const path = join(dir, 'test.sqlite')
  const writer = createStore(path)
  try {
    const a = writer.login().result.id
    const { id } = writer.me(a).items[0]
    const reader = createStore(path)
    try {
      assert.equal(reader.world().items.length, 0)
      assert.equal(reader.tree(a).items.length, 0)
      writer.act(a, { type: 'place', id, x: 0.5, y: 0.6 })
      writer.act(a, { type: 'share', id })
      assert.equal(reader.tree(a).items[0].shared, true)
      assert.equal(reader.world().items.length, 1)
      assert.equal(reader.world().items[0].authorId, a)
    } finally {
      reader.close()
    }
    writer.act(a, { type: 'feed' })
    for (let i = 0; i < 55; i++) writer.act(a, { type: 'chat', text: '❄ " \\ ]}, ' + i })
    const reopened = createStore(path)
    try {
      assert.equal(reopened.chat().length, 50)
      assert.deepEqual(reopened.chat(), writer.chat())
      assert.deepEqual(reopened.world(), writer.world())
    } finally {
      reopened.close()
    }
  } finally {
    writer.close()
    for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(path + suffix, { force: true })
    rmdirSync(dir)
  }
})
