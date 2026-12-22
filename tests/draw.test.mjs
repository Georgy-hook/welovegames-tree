import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createStore } from '../server/store.mjs'
import { DRAW } from '../shared/draw.mjs'
import { BAG_CAPACITY } from '../shared/limits.mjs'
import { ticketSymbols } from '../src/scratchSurface.js'

const hour = 3_600_000
const start = 1_800_000_123_456
const claim = { type: 'hourlyCoins' }
const draw = { type: 'lottery' }

function setup(t, now, percent) {
  const s = createStore(':memory:', [], undefined, now, percent)
  t.after(() => s.close())
  return s
}

test('coins, draw and original gift each have a rolling hour per player, with no catch-up', (t) => {
  let time = start
  const s = setup(
    t,
    () => time,
    () => 99,
  )
  const a = s.login().result.id
  const b = s.login().result.id
  const before = s.me(a)
  const request = { ...claim, requestId: 'coins', coins: 9999, target: b }
  assert.deepEqual(s.act(a, request).result, { coins: 50 })
  assert.deepEqual(s.act(a, request).result, { coins: 50 })
  assert.throws(() => s.act(a, { ...draw, requestId: 'coins' }), /INVALID/)
  assert.equal(s.me(b).coins, before.coins)
  assert.deepEqual(s.act(b, request).result, { coins: 50 })
  assert.equal(s.me(b).coins, before.coins + 50)

  time += 5000
  assert.deepEqual(s.act(a, draw).result, { kind: 'miss', coins: 0, at: time })
  time += 5000
  s.act(a, { type: 'hourly' })
  const me = s.me(a)
  assert.equal(me.coins, before.coins + 50)
  assert.equal(me.items.length, before.items.length + 1)
  assert.equal(me.coinsAt, start + hour)
  assert.equal(me.lotteryAt, start + 5000 + hour)
  assert.equal(me.giftAt, time + hour)

  time = me.coinsAt - 1
  assert.throws(() => s.act(a, claim), /COOLDOWN/)
  time++
  s.act(a, claim)
  time = me.lotteryAt - 1
  assert.throws(() => s.act(a, draw), /COOLDOWN/)
  time++
  s.act(a, draw)
  assert.throws(() => s.act(a, { type: 'hourly' }), /COOLDOWN/)
  time += 9 * hour
  s.act(a, claim)
  s.act(a, draw)
  assert.equal(s.me(a).coins, before.coins + 150)
  assert.equal(s.me(a).coinsAt, time + hour)
  assert.equal(s.me(a).lotteryAt, time + hour)
  for (const action of [claim, draw]) assert.throws(() => s.act(a, action), /COOLDOWN/)
})

test('all 100 rolls retain their payouts and ignore client-selected rewards', (t) => {
  let n = 0
  const s = setup(
    t,
    () => start + n * hour,
    () => n,
  )
  const { id } = s.login().result
  const counts = { coins: 0, gift: 0, jackpot: 0, miss: 0 }
  for (; n < 100; n++) {
    const before = s.me(id)
    const events = s.act(id, { ...draw, coins: 9999, kind: 'jackpot', roll: 11, key: 'toy1', at: 0 })
    const result = events.result
    const me = s.me(id)
    const kind = n < 8 ? 'coins' : n < 11 ? 'gift' : n === 11 ? 'jackpot' : 'miss'
    const coins = kind === 'coins' ? 100 : kind === 'jackpot' ? 500 : 0
    assert.deepEqual(
      Object.keys(result).sort(),
      kind === 'gift' ? ['at', 'coins', 'item', 'kind'] : ['at', 'coins', 'kind'],
    )
    assert.equal(result.kind, kind)
    assert.equal(result.coins, coins)
    assert.equal(result.at, start + n * hour)
    assert.equal(me.lotteryAt, result.at + hour)
    assert.deepEqual(me.lastDraw, result)
    const symbols = ticketSymbols(result)
    assert.equal(symbols.length, 3)
    if (kind === 'miss') {
      assert.equal(new Set(symbols).size, 3)
      assert.equal(new Set(ticketSymbols(result, true)).size, 3)
      assert.ok(!ticketSymbols(result, true).includes('gift'))
    } else {
      const symbol = { coins: 'coin', gift: 'gift', jackpot: 'draw/pouch' }[kind]
      assert.deepEqual(symbols, [symbol, symbol, symbol])
    }
    assert.equal(me.coins, before.coins + coins)
    assert.equal(events.publicIds.size, 0)
    if (kind === 'gift') {
      const { id, key } = result.item
      const entry = s.catalog.find((e) => e.key === key)
      assert.ok(['rare', 'epic', 'legendary'].includes(entry.rarity))
      assert.ok(!before.items.some((i) => i.id === id))
      assert.deepEqual(me.items, [...before.items, { id, key, x: null, y: null, shared: false }])
    } else {
      assert.equal(result.item, undefined)
      assert.deepEqual(me.items, before.items)
    }
    counts[kind]++
  }
  assert.deepEqual(counts, { coins: 8, gift: 3, jackpot: 1, miss: 88 })
  for (const prize of Object.values(DRAW)) assert.deepEqual(Object.keys(prize), ['coins'])
  for (const card of [s.player(id), s.players()[0], s.tree(id)]) {
    for (const key of ['coins', 'coinsAt', 'lotteryAt', 'lastDraw']) assert.ok(!(key in card))
  }
})

test('legacy accounts keep receipts across restart and convert only full-bag gifts to coins', (t) => {
  const original = process.env.TWITCH_EMOTES
  const dir = mkdtempSync(join(tmpdir(), 'wlg-draw-'))
  const path = join(dir, 'game.sqlite')
  let time = start
  const extras = [
    { key: 'twitch_1', name: 'Common', rarity: 'common' },
    { key: 'twitch_2', name: 'Star', rarity: 'epic' },
    { key: 'twitch_3', name: 'Hidden', rarity: 'rare', hidden: true },
  ]
  const now = () => time
  const open = () => createStore(path, extras, undefined, now, () => 8)
  let s
  t.after(() => {
    if (original === undefined) delete process.env.TWITCH_EMOTES
    else process.env.TWITCH_EMOTES = original
    s?.close()
    for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(path + suffix, { force: true })
    rmdirSync(dir)
  })
  process.env.TWITCH_EMOTES = '1'
  s = open()
  const { id, token } = s.login().result
  s.act(id, { type: 'hourly' })
  const [sample] = s.me(id).items
  s.close()
  const items = Array.from({ length: BAG_CAPACITY - 1 }, (_, i) => ({ ...sample, id: String(i) }))
  const db = new DatabaseSync(path)
  try {
    db.prepare(
      `UPDATE players SET data=json_set(
      json_remove(data,'$.coinsAt','$.lotteryAt','$.lastDraw'),'$.items',json(?),'$.coins',0
    ) WHERE id=?`,
    ).run(JSON.stringify(items), id)
  } finally {
    db.close()
  }
  s = open()
  const user = s.me(id)
  assert.equal(user.giftAt, start + hour)
  assert.equal(user.coinsAt, 0)
  assert.equal(user.lotteryAt, 0)
  assert.equal(user.lastDraw, null)
  const request = { ...draw, requestId: 'ticket' }
  const gift = s.act(id, request).result
  assert.equal(gift.item.key, 'twitch_2')
  assert.equal(s.me(id).coins, 0)
  assert.equal(s.me(id).items.length, BAG_CAPACITY)
  s.act(id, claim)
  const after = s.me(id)
  s.close()
  s = open()
  assert.equal(s.session(token), id)
  assert.deepEqual(s.act(id, request).result, gift)
  assert.throws(() => s.act(id, draw), /COOLDOWN/)
  assert.throws(() => s.act(id, claim), /COOLDOWN/)
  assert.deepEqual(s.me(id), after)
  time += hour
  const converted = s.act(id, draw).result
  assert.deepEqual(converted, { kind: 'gift', coins: 100, at: time })
  assert.deepEqual(ticketSymbols(converted, true), ['coin', 'coin', 'coin'])
  assert.deepEqual(s.me(id).lastDraw, converted)
  assert.equal(s.me(id).coins, after.coins + 100)
  assert.deepEqual(s.me(id).items, after.items)
})
