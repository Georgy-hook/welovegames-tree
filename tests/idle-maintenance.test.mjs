import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { io } from 'socket.io-client'
import { createGameServer } from '../server/app.mjs'
import { bagRowsVersion } from '../shared/bag-delta.mjs'
import { auctionPreview, AUCTION_DURATION } from '../shared/geneAuction.mjs'
import { POLL_MS, REVEAL_LEAD_MS } from '../shared/world-lab.mjs'

const start = 1_900_000_000_000
const server = (options) =>
  createGameServer({ dbPath: ':memory:', twitch: () => false, mutagenRoll: () => 0, ...options })

test('one empty hour needs only twelve indexed checks and no SQLite cleanup transaction', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: start })
  const intervals = t.mock.method(globalThis, 'setInterval')
  const game = server()
  const { store } = game
  const sweep = t.mock.method(store, 'cleanupDue')
  const clean = t.mock.method(store, 'cleanup')
  const settle = t.mock.method(store, 'settle')
  const { id } = store.login().result
  for (let i = 0; i < 60; i++) t.mock.timers.tick(60_000)
  assert.equal(intervals.mock.callCount(), 0)
  assert.equal(sweep.mock.callCount(), 12)
  assert.equal(clean.mock.callCount(), 0)
  assert.equal(settle.mock.callCount(), 0)
  // An expired action receipt still gets collected without a new connection.
  store.act(id, { type: 'feed', requestId: 'old-feed' })
  assert.equal(store.cleanupDue(), false)
  t.mock.timers.tick(60_000)
  assert.equal(store.cleanupDue(), true)
  t.mock.timers.tick(240_000)
  assert.equal(clean.mock.callCount(), 1)
  assert.equal(store.cleanupDue(), false)
  await game.close()
  t.mock.timers.tick(300_000)
  assert.equal(clean.mock.callCount(), 1)
})

async function listen(t, game) {
  const tabs = []
  t.after(async () => {
    for (const tab of tabs) tab.close()
    await game.close()
  })
  game.server.listen(0, '127.0.0.1')
  await once(game.server, 'listening')
  return async (account) => {
    const socket = io('http://127.0.0.1:' + game.server.address().port, {
      auth: { liveTree: true, bagRows: bagRowsVersion },
      transports: ['websocket'],
      extraHeaders: { Cookie: 'wlgtree=' + account.token },
      forceNew: true,
      reconnection: false,
    })
    tabs.push(socket)
    const [[world], [{ me }]] = await Promise.all([once(socket, 'world'), once(socket, 'state')])
    return { world, me, socket }
  }
}

test(
  'offline votes and auctions finish on time, the next visit starts from the committed state',
  { timeout: 8000 },
  async (t) => {
    t.mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: start })
    const game = server()
    const connect = await listen(t, game)
    const { store } = game
    const players = Array.from({ length: 3 }, (_, i) => {
      const p = store.login().result
      store.act(p.id, { type: 'profile', name: 'IceLab' + i })
      store.act(p.id, { type: 'feed' })
      store.act(p.id, { type: 'labDonate', round: 1 })
      return p
    })
    for (const { id } of players) store.act(id, { type: 'labVote', key: 'aurora', round: 1 })
    const [seller] = players
    store.act(seller.id, { type: 'buy', key: 'syringe' })
    const { socket, me } = await connect(seller)
    const listed = await socket.emitWithAck('act', {
      type: 'auctionList',
      price: 90,
      preview: auctionPreview(me),
      requestId: 'list',
    })
    assert.ok(listed.ok)
    const shared = await socket.emitWithAck('act', { type: 'share', id: me.items[0].id })
    assert.ok(shared.ok)
    socket.close()
    while (store.player(seller.id).online) await setImmediate()
    const clean = t.mock.method(store, 'cleanup')
    t.mock.timers.tick(POLL_MS - 1)
    assert.equal(store.world().lab.phase, 'vote')
    t.mock.timers.tick(1)
    assert.equal(store.world().lab.revealAt, start + POLL_MS + REVEAL_LEAD_MS)
    assert.equal(store.nextDeadline(), start + AUCTION_DURATION)
    for (let i = POLL_MS; i < AUCTION_DURATION; i += 60_000) t.mock.timers.tick(60_000)
    assert.equal(store.nextDeadline(), Infinity)
    assert.equal(clean.mock.callCount(), 2)
    const back = await connect(seller)
    assert.equal(back.me.syringes, 1)
    assert.equal(back.me.auctionAlerts[0].kind, 'auctionReturned')
    assert.equal(back.world.lab.outcome, 'won')
    assert.equal(back.world.items[0].authorId, seller.id)
    assert.equal(back.world.online, 1)
    const guest = await connect(players[1])
    const presence = once(back.socket, 'worldDelta')
    const roster = once(guest.socket, 'updates')
    t.mock.timers.tick(160)
    assert.equal((await presence)[0].online, 2)
    t.mock.timers.tick(340)
    assert.equal((await roster)[0].length, 2)
  },
)

test('the 15 second session sweep still disconnects expired sockets', { timeout: 8000 }, async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  let time = start
  const game = server({ now: () => time })
  const connect = await listen(t, game)
  const user = game.store.login().result
  const { socket } = await connect(user)
  const clean = t.mock.method(game.store, 'cleanup')
  t.mock.timers.tick(15_000)
  assert.equal(clean.mock.callCount(), 0)
  time += 30 * 86_400_000
  const closed = once(socket, 'disconnect')
  t.mock.timers.tick(15_000)
  await closed
  assert.equal(clean.mock.callCount(), 1)
  assert.equal(game.store.session(user.token), undefined)
})
