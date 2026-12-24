import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { io } from 'socket.io-client'
import { createGameServer } from '../server/app.mjs'
import { toggle } from '../scripts/arcade-strategy.mjs'

async function start(dbPath = ':memory:') {
  const app = createGameServer({ dbPath, twitch: () => false })
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  const sockets = []
  async function connect({ id, token } = app.store.login().result) {
    const socket = io(url, {
      auth: { playerId: id },
      extraHeaders: { Cookie: 'wlgtree=' + token },
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
    })
    sockets.push(socket)
    const changes = []
    socket.on('game:ranks:changed', (...args) => changes.push(args))
    const [{ me }] = await once(socket, 'state')
    assert.equal(me.id, id)
    return {
      id,
      socket,
      changes,
      ranks: (kind = 'lights', medal = false, offset = 0) =>
        socket.timeout(4000).emitWithAck('game:ranks', kind, medal, offset),
    }
  }
  async function close() {
    for (const socket of sockets) socket.close()
    await app.close()
  }
  return { connect, close, store: app.store }
}

// Play from public snapshots. Pause just before winning so both final taps can
// be sent together even if the two sockets cleared earlier levels at different times.
async function prepareWin({ socket }) {
  socket.emit('game:start', 'lights', 1, false)
  for (;;) {
    const [game] = await once(socket, 'game')
    assert.equal(game.result, undefined)
    if (game.blocked) continue
    const cell = toggle(game)
    await sleep(100)
    const tap = () => socket.emit('game:move', game.id, cell, game.turn)
    if (game.level === 3 && game.distance === 1) return tap
    tap()
  }
}

test('wins refresh only the subscribed tab and survive restart', { timeout: 20000 }, async (t) => {
  const work = fileURLToPath(new URL('../work/', import.meta.url))
  mkdirSync(work, { recursive: true })
  const dir = mkdtempSync(join(work, 'arcade-ranks-'))
  const path = join(dir, 'db.sqlite')
  let server
  t.after(async () => {
    await server?.close()
    for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(path + suffix, { force: true })
    rmdirSync(dir)
  })
  server = await start(path)
  const { store, connect } = server
  const account = store.login().result
  const a = await connect(account)
  const b = await connect()
  const viewer = await connect()
  const switched = await connect()
  const left = await connect()
  const mark = { kind: 'lights', medal: false, value: 1000 }

  // Overflow fails the wallet check after the personal best was calculated.
  const empty = await viewer.ranks()
  assert.throws(() => store.settleGame(a.id, Number.MAX_SAFE_INTEGER, mark), /INVALID/)
  assert.deepEqual(await viewer.ranks(), empty)
  assert.equal(store.me(a.id).arcade, undefined)

  for (let i = 0; i < 10; i++) store.settleGame(store.login().result.id, 0, mark)
  const before = await viewer.ranks()
  assert.equal(before.total, 10)
  assert.equal(before.mine, null)
  await switched.ranks()
  await switched.ranks('lights', true)
  await left.ranks()
  left.socket.emit('game:ranks:leave')
  await left.socket.timeout(4000).emitWithAck('game:balance')

  const taps = await Promise.all([prepareWin(a), prepareWin(b)])
  const results = [once(a.socket, 'game'), once(b.socket, 'game')]
  const changed = once(viewer.socket, 'game:ranks:changed')
  for (const tap of taps) tap()
  const [[win], [other]] = await Promise.all(results)
  for (const result of [win, other]) {
    assert.equal(result.result, 'win')
    assert.equal(result.personal.better, true)
    assert.ok(result.personal.best > mark.value)
  }
  await changed
  await sleep(100) // Allow a second, unbatched notification from the simultaneous wins to surface.
  // Flush packets on each connection before asserting absence of notifications.
  for (const tab of [viewer, switched, left, a, b])
    await tab.socket.timeout(4000).emitWithAck('game:balance')
  assert.deepEqual(viewer.changes, [['lights', false]])
  for (const tab of [switched, left, a, b]) assert.deepEqual(tab.changes, [])

  const mine = await a.ranks('lights', false, 'me')
  assert.equal(mine.total, 12)
  assert.equal(mine.offset, 10)
  assert.equal(mine.revision, before.revision + 2)
  const index = mine.rows.findIndex((entry) => entry.id === a.id)
  assert.ok(index >= 0)
  assert.deepEqual(mine.mine, { ...mine.rows[index], index: 10 + index })
  assert.equal(mine.mine.value, win.personal.best)
  assert.equal(mine.rows.find((entry) => entry.id === b.id).value, other.personal.best)
  const publicPage = await viewer.ranks('lights', false, 999)
  assert.deepEqual(publicPage, { ...mine, mine: null })
  for (const entry of publicPage.rows)
    assert.deepEqual(Object.keys(entry).sort(), ['id', 'rank', 'value'])
  assert.equal((await switched.ranks('lights', true)).total, 0)
  assert.equal(store.settleGame(a.id, 0, { ...mark, value: win.personal.best }).result.better, false)
  assert.deepEqual(await a.ranks('lights', false, 'me'), mine)

  await server.close()
  server = null
  server = await start(path)
  const reopened = await server.connect(account)
  const restored = await reopened.ranks('lights', false, 'me')
  assert.deepEqual(restored.rows, mine.rows)
  assert.deepEqual(restored.mine, mine.mine)
  assert.equal(restored.offset, 10)
  assert.equal(restored.total, 12)
})

test('rank requests validate input and share limits across tabs', { timeout: 10000 }, async (t) => {
  const server = await start()
  t.after(server.close)
  const account = server.store.login().result
  const first = await server.connect(account)
  const second = await server.connect(account)
  for (const args of [
    ['__proto__', true, 0],
    ['snow', 1, 0],
    ['snow', false, -1],
    ['snow', true, 1.5],
    ['snow', false, { id: account.id }],
  ])
    assert.deepEqual(await first.ranks(...args), { error: 'INVALID' })

  const replies = await Promise.all(
    Array.from({ length: 36 }, (_, i) => (i % 2 ? first : second).ranks()),
  )
  assert.ok(replies.some((reply) => reply.error === 'RATE'))
  assert.ok(replies.some((reply) => reply.total === 0))
  const unrelated = await server.connect()
  assert.equal((await unrelated.ranks()).total, 0)
  assert.ok(first.socket.connected && second.socket.connected)
})
