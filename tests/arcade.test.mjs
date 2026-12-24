import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join as pathJoin } from 'node:path'
import { nextReward, rewardChange, payoutDeadlines } from '../src/games/arcadeProgress.js'
import { attachGames } from '../server/games.mjs'
import { createStore } from '../server/store.mjs'

function setup(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 })
  const store = createStore(':memory:')
  t.after(() => store.close())
  return arcadeServer(t, store)
}

function arcadeServer(t, store) {
  const io = new EventEmitter()
  const tabs = new Set()
  const settlements = []
  attachGames(io, {
    player: store.player,
    restorePayments: store.restorePayments,
    settle(id, coins, mark, payments) {
      const events = store.settleGame(id, coins, mark, payments)
      settlements.push(events)
      return events.result
    },
  })
  function join(pid = store.login().result.id, arcadeTab) {
    const s = new EventEmitter()
    s.data = { playerId: pid }
    s.handshake = { auth: { arcadeTab } }
    s.me = () => store.me(pid)
    s.frames = []
    s.wallets = []
    s.on('game', (g) => {
      s.state = structuredClone(g)
      s.frames.push(s.state)
    })
    s.on('game:wallet', (entries) => s.wallets.push(structuredClone(entries)))
    // Mirror Socket.IO's room broadcast, excluding the sender.
    s.to = (room) => ({
      emit(event, data) {
        for (const other of tabs)
          if (other !== s && other.data.playerId === room) other.emit(event, data)
      },
    })
    tabs.add(s)
    s.on('disconnect', () => tabs.delete(s))
    io.emit('connection', s)
    s.move = (cell, turn = s.state.turn) => s.emit('game:move', s.state.id, cell, turn)
    s.balance = () => {
      const replies = []
      s.emit('game:balance', (entries) => replies.push(entries))
      assert.equal(replies.length, 1)
      return replies[0]
    }
    return s
  }
  return { store, join, settlements, tick: (ms) => t.mock.timers.tick(ms) }
}

// Identity shuffle makes a full round reproducible without reading the deck.
function memoryRounds(t, tick) {
  t.mock.method(crypto, 'randomInt', (max) => max - 1)
  let request = 0
  return (s, medal = false, delay = 100, result = 'win') => {
    s.emit('game:start', 'memory', ++request, medal)
    for (let i = 0; i < 8; i++) {
      s.move(i)
      tick(delay)
      s.move(i + 8)
    }
    assert.equal(s.state.result, result)
    return s.state
  }
}

test('Only the owning tab can act, retry or leave, even with identical request numbers', (t) => {
  const { join, tick, settlements } = setup(t)
  const a = join(),
    b = join(a.me().id)
  for (const medal of [1, 0, 'true', 'false', {}, [], null]) a.emit('game:start', 'memory', 1, medal)
  assert.equal(a.frames.length, 0)
  a.emit('game:start', 'memory', 1, true)
  const { id } = a.state
  a.move(0)
  a.emit('game:start', 'memory', 1, true)
  assert.equal(a.state.id, id)
  assert.equal(a.state.first, 0)
  a.emit('game:start', 'memory', 1, false)
  a.emit('game:start', 'snow', 1, true)
  a.emit('game:start', 'memory', 0, true)
  b.emit('game:start', 'memory', 1, false)
  assert.equal(b.state.result, 'busy')
  b.emit('game:leave', 1)
  b.emit('game:move', id, 1, 0)
  tick(100)
  assert.equal(a.frames.length, 3)
  a.emit('game:leave', 1)
  a.emit('game:start', 'memory', 1, true)
  a.emit('game:start', 'snow', 0, false)
  assert.equal(a.frames.length, 3)
  b.emit('game:start', 'memory', 2, false)
  const current = b.state.id
  assert.ok(current && current !== id)
  a.emit('disconnect')
  b.emit('game:leave', 1)
  b.emit('game:move', id, 0, 0)
  b.move(1, 9)
  b.move(2)
  assert.equal(b.state.id, current)
  assert.equal(b.state.first, 2)
  b.emit('disconnect')
  tick(60_000)
  assert.equal(settlements.length, 0)
})

test('A capped medal still updates private bests, and only expired payouts free wallet space', (t) => {
  const { join, tick, settlements } = setup(t)
  const a = join(),
    b = join(a.me().id),
    outsider = join()
  const win = memoryRounds(t, tick)
  const start = a.me().coins
  assert.deepEqual(b.balance(), [])
  const first = win(a)
  const paidAt = Date.now()
  assert.deepEqual(first.wallet, [[300_000, 30]])
  assert.equal(first.walletAt, Date.now())
  let observed
  b.emit('game:balance', (entries, at) => {
    observed = [entries, at]
  })
  assert.deepEqual(observed, [first.wallet, first.walletAt])
  assert.deepEqual(b.wallets, [first.wallet])
  assert.deepEqual(a.wallets, [])
  // Stale input cannot charge the account or send a second final packet.
  a.emit('game:move', first.id, 15, 7)
  a.emit('game:start', 'memory', first.request, false)
  assert.equal(a.state, first)
  assert.equal(a.frames.filter((g) => g.result).length, 1)
  for (let i = 1; i < 5; i++) assert.equal(win(a).coins, 30)
  assert.equal(a.me().coins, start + 150)
  assert.equal(b.wallets.length, 5)
  const capped = win(b, true, 120)
  assert.equal(capped.coins, 0)
  assert.equal(capped.capped, true)
  assert.equal(capped.badge, true)
  assert.deepEqual(capped.personal, { better: true, first: true, value: 960, best: 960, medals: 1 })
  assert.deepEqual([...settlements.at(-1).ids], [a.me().id])
  assert.equal(settlements.at(-1).public, false)
  assert.equal(win(b, true, 90).personal.best, 720)
  assert.deepEqual(a.me().arcade, { memory: { normal: 800, medal: 720 } })
  assert.equal(a.me().coins, start + 150)
  assert.deepEqual(a.wallets, [])
  assert.deepEqual(outsider.wallets, [])
  assert.deepEqual(outsider.balance(), [])
  tick(paidAt + 299_999 - Date.now())
  const before = a.balance()
  assert.deepEqual(
    before,
    [1, 801, 1601, 2401, 3201].map((ms) => [ms, 30]),
  )
  assert.deepEqual(a.wallets, [])
  tick(1)
  a.emit('game:balance')
  assert.deepEqual(a.wallets, [[800, 1600, 2400, 3200].map((ms) => [ms, 30])])
  assert.deepEqual(b.balance(), a.wallets[0])
  assert.equal(win(b, true, 90).coins, 30)
  assert.equal(a.me().coins, start + 180)
  assert.equal(a.wallets.at(-1).length, 5)
  tick(300_000)
  assert.deepEqual(a.balance(), [])
  assert.deepEqual(b.balance(), [])
})

test('Duel victory, personal medal threshold and opponent records are independent', (t) => {
  const { join, tick } = setup(t)
  const a = join(),
    b = join()
  function play(request, hits) {
    a.emit('game:start', 'snow', request, true)
    b.emit('game:start', 'snow', request, false)
    for (let i = 0; i < 12; i++) {
      tick(a.state.remaining)
      assert.equal(a.state.target, b.state.target)
      assert.equal(a.state.turn, i + 1)
      tick(100)
      const shooter = i < hits ? a : b
      shooter.move(shooter.state.target)
    }
    assert.equal(a.state.mine, hits)
    assert.equal(b.state.mine, 12 - hits)
    assert.equal(b.state.badge, false)
  }
  play(1, 7)
  assert.equal(a.state.result, 'win')
  assert.equal(a.state.coins, 22)
  assert.equal(a.state.badge, false)
  assert.equal(a.state.personal, undefined)
  assert.equal(a.me().arcade?.snow, undefined)
  play(2, 8)
  assert.equal(a.state.badge, true)
  assert.equal(a.state.personal.best, 8)
  assert.equal(b.state.personal, undefined)
  play(3, 5)
  assert.equal(b.state.personal.best, 7)
  play(4, 6)
  for (const s of [a, b]) {
    assert.equal(s.state.result, 'draw')
    assert.equal(s.state.coins, 12)
    assert.equal(s.state.personal, undefined)
  }
  assert.deepEqual(a.me().arcade, { snow: { medal: 8 } })
  assert.deepEqual(b.me().arcade, { snow: { normal: 7 } })

  // 68 coins already paid. Two perfect wins leave just 18 for the next victory.
  play(5, 12)
  play(6, 12)
  play(7, 12)
  assert.equal(a.state.coins, 18)
  assert.equal(a.state.capped, true)
  assert.equal(a.state.badge, true)
  assert.deepEqual(a.balance().at(-1), [300_000, 18])
  assert.equal(b.state.coins, 0)
  assert.equal(b.state.capped, false)
})

test('Private bests use the correct direction per game and never overwrite another mode', (t) => {
  const { store, join } = setup(t)
  const s = join()
  const { id, coins } = s.me()
  const records = {}
  const awards = []
  for (const [kind, initial, improved] of [
    ['memory', 9000, 8100],
    ['lights', 13000, 12750],
    ['snake', 40000, 35000],
    ['match', 9, 8],
    ['catch', 40, 42],
    ['snow', 9, 10],
  ]) {
    const save = (medal, value) => store.settleGame(id, 0, { kind, medal, value })
    const normal = save(false, initial).result
    assert.equal(normal.first, true)
    assert.equal(normal.medals, undefined)
    const award = save(true, initial).result
    assert.equal(award.first, true)
    awards.push(award)
    const update = save(true, improved)
    assert.deepEqual(update.result, { first: false, better: true, value: improved, best: improved })
    assert.deepEqual([...update.ids], [id])
    assert.equal(update.publicIds.size, 0)
    for (const value of [improved, initial]) {
      const ignored = save(true, value)
      assert.deepEqual(ignored.result, { first: false, better: false, value, best: improved })
      assert.equal(ignored.ids.size, 0)
    }
    records[kind] = { normal: initial, medal: improved }
  }
  assert.deepEqual(
    awards.map((a) => a.medals),
    [1, 2, 3, 4, 5, 6],
  )
  assert.deepEqual(s.me().arcade, records)
  for (const publicView of [store.player(id), store.tree(id), ...store.players()])
    assert.equal(Object.hasOwn(publicView, 'arcade'), false)
  for (const mark of [
    { kind: 'memory', medal: 1, value: 50 },
    { kind: '__proto__', medal: true, value: 1 },
    { kind: 'catch', medal: false, value: Infinity },
  ])
    assert.throws(() => store.settleGame(id, 10, mark))
  assert.equal(s.me().coins, coins)
  assert.deepEqual(
    awards.map((a) => a.medals),
    [1, 2, 3, 4, 5, 6],
  )
  assert.deepEqual(s.me().arcade, records)
})

test('A rejected settlement spends no wallet space and the next game can still set a record', (t) => {
  const { store, join, tick } = setup(t)
  const a = join(),
    b = join(a.me().id)
  const start = a.me().coins
  const play = memoryRounds(t, tick)
  const error = t.mock.method(console, 'error', () => {})
  const settle = store.settleGame
  // Force the real transaction to roll back even though a valid award was computed.
  t.mock.method(store, 'settleGame', (id, coins, mark) => settle(id, coins, { ...mark, value: -1 }), {
    times: 1,
  })
  const failed = play(a, true, 100, 'failed')
  assert.equal(error.mock.callCount(), 1)
  assert.equal(failed.coins, 0)
  assert.equal(failed.personal, undefined)
  assert.equal(a.me().coins, start)
  assert.equal(a.me().arcade?.memory, undefined)
  assert.deepEqual(b.wallets, [])
  assert.deepEqual(a.balance(), [])
  const next = play(a, true)
  assert.equal(next.personal.first, true)
  assert.equal(a.me().coins, start + 30)
  assert.deepEqual(b.wallets, [[[300_000, 30]]])
})

test('the lobby and in-round gains agree at a partial cap and release payments together', () => {
  const payments = [
    [20, 30],
    [10, 15],
    [10, 15],
    [22, 30],
    [24, 28],
    [26, 30],
  ]
  assert.deepEqual(nextReward(payments, 0), { left: 2, next: 10, refund: 30 })
  assert.equal(rewardChange(5, 5, 2), 2)
  assert.equal(rewardChange(8, 3, 2), 0)
  assert.equal(rewardChange(3, -1, 2), 0)
  assert.equal(rewardChange(1, -1, 2), -1)
  assert.equal(rewardChange(8, 2, 0), 0)
  assert.deepEqual(nextReward(payments, 10), { left: 32, next: 20, refund: 30 })
  assert.deepEqual(nextReward(payments, 26), { left: 150, next: 0, refund: 0 })
})

test('reconnect before heartbeat timeout retires only the same page and player', (t) => {
  const { join, tick, settlements } = setup(t)
  const tab = crypto.randomUUID()
  const original = join(undefined, tab)
  const pid = original.me().id
  original.emit('game:start', 'memory', 1)
  original.move(0)
  const second = join(pid, crypto.randomUUID())
  const unrelated = join(undefined, tab)
  unrelated.emit('game:start', 'memory', 1)
  second.emit('game:start', 'snake', 1)
  assert.equal(second.state.result, 'busy')
  const reconnected = join(pid, tab)
  reconnected.emit('game:start', 'lights', 2)
  assert.equal(reconnected.state.distance, 2)
  original.emit('game:leave', 1)
  original.emit('disconnect')
  reconnected.move(4)
  assert.equal(reconnected.state.taps, 1)
  reconnected.emit('game:leave', 2)
  original.emit('game:start', 'memory', 2)
  second.emit('game:start', 'memory', 2)
  assert.equal(second.state.first, null)
  assert.equal(unrelated.state.first, null)
  tick(1000)
  assert.equal(settlements.length, 0)
})

test('a late first start or disconnect from a previous transport cannot occupy the page', (t) => {
  const { join } = setup(t)
  const tab = crypto.randomUUID()
  const original = join(undefined, tab)
  const pid = original.me().id
  const middle = join(pid, tab)
  const latest = join(pid, tab)
  original.emit('game:start', 'memory', 1)
  middle.emit('disconnect')
  middle.emit('game:start', 'memory', 2)
  assert.deepEqual(original.frames, [])
  assert.deepEqual(middle.frames, [])
  latest.emit('game:start', 'lights', 3)
  assert.equal(latest.state.distance, 2)
  original.emit('disconnect')
  latest.move(0)
  assert.equal(latest.state.taps, 1)
  latest.emit('disconnect')
  latest.emit('game:start', 'memory', 4)
  assert.equal(latest.state.kind, 'lights')
  const other = join(pid, crypto.randomUUID())
  other.emit('game:start', 'memory', 1)
  assert.equal(other.state.first, null)
})

test('restarting the server preserves each payout deadline, earned medals and the exact wallet cap', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 })
  const work = fileURLToPath(new URL('../work/qa-server/', import.meta.url))
  mkdirSync(work, { recursive: true })
  const dir = mkdtempSync(pathJoin(work, 'arcade-'))
  const path = pathJoin(dir, 'rounds.sqlite')
  let store
  t.after(() => {
    store?.close()
    for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(path + suffix, { force: true })
    rmdirSync(dir)
  })
  const boot = () => {
    store?.close()
    store = createStore(path)
    return arcadeServer(t, store)
  }
  const { join, tick } = boot()
  const a = join(),
    b = join()
  const id = a.me().id,
    otherId = b.me().id
  const start = a.me().coins
  const win = memoryRounds(t, tick)
  assert.equal(win(a, true).coins, 30)
  tick(12000)
  for (let i = 0; i < 4; i++) assert.equal(win(a).coins, 30)
  const before = a.balance()
  assert.equal(before.length, 5)
  tick(60000)
  const next = boot()
  const same = next.join(id)
  assert.deepEqual(next.join(otherId).balance(), [])
  assert.equal(same.me().arcade.memory.medal, 800)
  assert.deepEqual(
    same.balance(),
    before.map(([ms, n]) => [ms - 60000, n]),
  )
  assert.equal(same.me().coins, start + 150)
  assert(!('arcadePayments' in same.me()))
  assert(!('arcadePayments' in store.player(id)))
  assert.equal(win(same, true).coins, 0)
  assert.equal(same.balance().length, 5)
  // Restart just as the first entry expires. Only its 30 coins are available.
  tick(same.balance()[0][0])
  const after = boot().join(id)
  assert.equal(after.balance().length, 4)
  assert.equal(win(after).coins, 30)
  assert.equal(win(after).coins, 0)
  assert.equal(after.me().coins, start + 180)
  tick(300000)
  const clear = boot().join(id)
  assert.deepEqual(clear.balance(), [])
  assert.equal(win(clear).coins, 30)
  assert.deepEqual(clear.balance(), [[300000, 30]])
})

test('delayed wallet updates cannot bring expired earnings back into the countdown', () => {
  const earnings = [
    [2000, 30],
    [5000, 10],
    [12300, 32],
  ]
  const delayed = payoutDeadlines(earnings, 8200, 500, 300000, 305000)
  assert.deepEqual(delayed, [[15500, 32]])
  assert.deepEqual(nextReward(delayed, 8200), { left: 118, next: 15500, refund: 32 })
  assert.deepEqual(nextReward(delayed, 15500), { left: 150, next: 0, refund: 0 })
  assert.deepEqual(payoutDeadlines([[500, 10]], 7200, 75, 300000, 299980), [[7625, 10]])
  // Compatibility with old sockets without a server timestamp.
  assert.deepEqual(payoutDeadlines([[500, 10]], 7200, null), [[7700, 10]])
})

test('only the same socket may recover its current board or last result without another payment', (t) => {
  const { join, tick, settlements } = setup(t)
  const owner = join()
  const other = join(owner.me().id)
  const baseline = owner.me().coins
  const win = memoryRounds(t, tick)
  const result = win(owner)
  const n = owner.frames.length
  for (const request of [0, null, '1', 2, 1.1]) {
    owner.emit('game:sync', request)
  }
  other.emit('game:sync', 1)
  assert.equal(other.frames.length, 0)
  assert.equal(owner.frames.length, n)
  owner.emit('game:sync', 1)
  assert.equal(owner.frames.length, n + 1)
  assert.deepEqual(owner.state, result)
  assert.equal(settlements.length, 1)
  assert.equal(owner.me().coins, baseline + 30)
  tick(1000)
  owner.emit('game:start', 'memory', 2)
  const playing = owner.state
  tick(450)
  owner.emit('game:sync', 2)
  assert.equal(owner.state.id, playing.id)
  assert.equal(owner.state.remaining, playing.remaining - 450)
  const before = owner.frames.length
  owner.emit('game:sync', 1)
  owner.emit('game:leave', 2)
  owner.emit('game:sync', 2)
  assert.equal(owner.frames.length, before)
})
