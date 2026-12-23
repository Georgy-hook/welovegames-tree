import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { createStore } from '../server/store.mjs'

test('feeds update the same large world row, including replay, rollback and a digit boundary', () => {
  const root = fileURLToPath(new URL('../work/', import.meta.url))
  mkdirSync(root, { recursive: true })
  const dir = mkdtempSync(join(root, 'server-wave-'))
  const path = join(dir, 'game.sqlite')
  const store = createStore(path)
  const db = new DatabaseSync(path)
  try {
    const { id } = store.login().result
    const items = Array.from({ length: 150 }, (_, i) => ({
      id: 'shared-' + i,
      key: 'toy1',
      x: 0.5,
      y: i / 150,
      shared: true,
      placedHeight: 4110,
      authorId: id,
      authorName: 'Ёлка ⭐ ' + i,
    }))
    const initial = { height: 8590, contribution: 998, items }
    db.prepare("INSERT INTO kv(key,data) VALUES('world',?)").run(JSON.stringify(initial))
    const row = db.prepare("SELECT rowid, data FROM kv WHERE key='world'")
    const { rowid } = row.get()
    const tag = store.world(true).itemsTag
    function checkWorld(n) {
      const saved = row.get()
      assert.equal(saved.rowid, rowid)
      const expected = { height: 8590 + 10 * n, contribution: 998 + n, items }
      assert.deepEqual(JSON.parse(saved.data), expected)
      assert.deepEqual(store.world(), expected)
      assert.equal(store.world(true).itemsTag, tag)
      assert.equal(store.me(id).food, 3 - n)
    }
    const feed = { type: 'feed', requestId: 'growth' }
    store.act(id, feed)
    checkWorld(1)
    store.act(id, feed)
    // Force receipt serialization to fail after the world write.
    assert.throws(() => store.act(id, { type: 'feed', requestId: 'next', key: 1n }), TypeError)
    checkWorld(1)
    store.act(id, { type: 'feed', requestId: 'next' })
    checkWorld(2)
  } finally {
    db.close()
    store.close()
    for (const suffix of ['', '-wal', '-shm']) rmSync(path + suffix, { force: true })
    rmdirSync(dir)
  }
})
