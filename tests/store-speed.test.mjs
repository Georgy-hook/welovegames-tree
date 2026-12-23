import { mkdirSync, mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { findRoom } from '../server/placement.mjs'
import { createStore } from '../server/store.mjs'
import { WORLD_TREE, treeLimit } from '../shared/ornaments.mjs'
import { growth } from '../src/tree/growth.js'
import { arrange } from '../src/tree/layout.js'

test('shared hook matches fresh geometry across feeds and independent worlds', () => {
  const items = []
  for (const height of [3960, 3960, 3970, 3980, 3990, 3990, 4000, 4000]) {
    const model = growth({ ...WORLD_TREE, height })
    const { x, y } = arrange(items, height, { id: 'copy' }, model).suggest()
    const world = { height, items: Object.freeze([...items]) }
    assert.deepEqual(findRoom(world), { x, y })
    assert.deepEqual(findRoom(world), { x, y })
    items.push(Object.freeze({ id: String(items.length), x, y, placedHeight: height }))
    const first = arrange([], height, { id: 'copy' }, model).suggest()
    assert.deepEqual(findRoom({ height, items: [] }), { x: first.x, y: first.y })
  }
})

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
      const b = reader.login().result.id
      reader.act(b, { type: 'profile', name: 'Снег "❄" \\ ]},' })
      reader.act(b, { type: 'feed' })
      const next = reader.me(b).items[0].id
      reader.act(b, { type: 'share', id: next })
      assert.equal(reader.world().items.length, 2)
      assert.deepEqual(writer.world(), reader.world())
    } finally {
      reader.close()
    }
    writer.act(a, { type: 'feed' })
    const c = writer.login().result.id
    writer.act(c, { type: 'share', id: writer.me(c).items[0].id })
    assert.equal(writer.world().items.length, 3)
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

test('a rush across all stages preserves the least crowded hook for every shared ornament', () => {
  const items = []
  for (let height = 120; items.length < 150 && height <= 4200; height += 10) {
    if (items.length >= treeLimit(height)) continue
    const model = growth({ ...WORLD_TREE, height })
    const { x, y } = arrange(items, height, { id: 'copy' }, model).suggest()
    assert.deepEqual(findRoom({ items, height }), { x, y })
    items.push({ id: String(items.length), x, y, placedHeight: height })
  }
  assert.equal(items.length, 150)
})
