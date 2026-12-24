import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createArcadeRanks } from '../server/arcade-ranks.mjs'
import { recordLabel } from '../src/games/arcadeProgress.js'

test('empty boards ignore missing or invalid records and reject unknown tabs', () => {
  const ranks = createArcadeRanks()
  ranks.seed('guest')
  for (const normal of [null, 0, -1, 0.1, '12', NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])
    ranks.seed('bad', { match: { normal } })
  assert.deepEqual(ranks.page('match', false, 'guest', 90), {
    rows: [],
    mine: null,
    total: 0,
    offset: 0,
    limit: 10,
    revision: 0,
  })
  assert.throws(() => ranks.page('__proto__', true, 'guest'), RangeError)
  assert.throws(() => ranks.page('match', 'false', 'guest'), RangeError)
})

test('snowballs and gifts reward higher scores, match rewards fewer moves', () => {
  const ranks = createArcadeRanks()
  for (const kind of ['snow', 'catch', 'match']) {
    const low = kind === 'catch' ? 39 : 8
    for (const [id, normal] of [
      ['c', low],
      ['b', low + 1],
      ['a', low + 1],
    ])
      ranks.seed(id, { [kind]: { normal, medal: low } })
    const { rows } = ranks.page(kind, false, 'c')
    assert.deepEqual(
      rows.map(({ id, rank }) => [id, rank]),
      kind === 'match'
        ? [
            ['c', 1],
            ['a', 2],
            ['b', 2],
          ]
        : [
            ['a', 1],
            ['b', 1],
            ['c', 3],
          ],
    )
    assert.deepEqual(ranks.page(kind, true, 'c').mine, { id: 'c', rank: 1, value: low, index: 2 })
  }
})

test('times tie by displayed hundredths even at decimal rounding boundaries', () => {
  const ranks = createArcadeRanks()
  for (const kind of ['memory', 'snake', 'lights']) {
    const label = (value) => recordLabel(kind, value, (_, en) => en)
    assert.equal(label(1004), label(1005))
    assert.notEqual(label(1005), label(1006))
    ranks.seed('b', { [kind]: { medal: 1004 } })
    ranks.seed('a', { [kind]: { medal: 1005 } })
    ranks.seed('c', { [kind]: { medal: 1006 } })
    const first = ranks.page(kind, true, 'b')
    assert.deepEqual(first.rows, [
      { id: 'a', rank: 1, value: 1005 },
      { id: 'b', rank: 1, value: 1004 },
      { id: 'c', rank: 3, value: 1006 },
    ])
    ranks.update('b', { [kind]: { medal: 1003 } })
    const next = ranks.page(kind, true, 'b')
    assert.equal(next.revision, first.revision + 1)
    assert.deepEqual(next.mine, { id: 'b', rank: 1, value: 1003, index: 1 })
    assert.equal(first.mine.value, 1004)
  }
})

test('a full account update invalidates only improved tabs and isolates returned rows', () => {
  const ranks = createArcadeRanks()
  const records = { match: { normal: 9, medal: 8 }, catch: { normal: 40 } }
  ranks.seed('a', records)
  ranks.seed('b', { match: { normal: 7 }, catch: { normal: 41 } })
  const before = ranks.page('match', false, 'a')
  const medal = ranks.page('match', true, 'a')
  const gifts = ranks.page('catch', false, 'a')
  records.match.normal = 6
  ranks.update('a', records)
  ranks.update('a', records)
  ranks.update('a', { match: { normal: 8 }, catch: { normal: 39 } })
  assert.deepEqual(ranks.page('match', true, 'a'), medal)
  assert.deepEqual(ranks.page('catch', false, 'a'), gifts)
  const after = ranks.page('match', false, 'a')
  assert.equal(after.revision, before.revision + 1)
  assert.equal(after.total, 2)
  assert.deepEqual(before.mine, { id: 'a', rank: 2, value: 9, index: 1 })
  assert.deepEqual(after.mine, { id: 'a', rank: 1, value: 6, index: 0 })
  after.rows[0].value = 99
  after.mine.rank = 99
  assert.deepEqual(ranks.page('match', false, 'a').rows[0], { id: 'a', rank: 1, value: 6 })
  assert.equal(ranks.page('match', false, 'a').mine.rank, 1)
})

test('513 viewers find their own page across ties before and after a burst of improvements', () => {
  const ranks = createArcadeRanks()
  const player = (i) => String(i).padStart(3, '0')
  const page = (i, offset) => ranks.page('catch', true, player(i), offset)
  for (let i = 512; i >= 0; i--) ranks.seed(player(i), { catch: { medal: 39 } })
  for (let i = 0; i < 513; i++) {
    const { rows, mine, offset } = page(i, 'me')
    assert.equal(offset, i - (i % 10))
    assert.equal(rows[i % 10].id, player(i))
    assert.deepEqual(mine, { id: player(i), index: i, rank: 1, value: 39 })
  }
  for (let i = 512; i >= 0; i -= 2) ranks.update(player(i), { catch: { medal: 40 } })
  for (let i = 0; i < 513; i++) {
    const { rows, mine, total, offset } = page(i, 'me')
    const index = Math.floor(i / 2) + (i % 2 ? 257 : 0)
    assert.equal(total, 513)
    assert.equal(mine.index, index)
    assert.equal(mine.rank, i % 2 ? 258 : 1)
    assert.equal(rows[index - offset].id, player(i))
  }
  assert.equal(page(999, 'me').offset, 0)
  assert.equal(page(999, -10).offset, 0)
  assert.equal(page(999, 19).offset, 10)
  const last = page(0, Number.MAX_SAFE_INTEGER)
  assert.equal(last.offset, 510)
  assert.equal(last.rows.length, 3)
  assert.deepEqual(last.mine, { id: '000', rank: 1, value: 40, index: 0 })
})
