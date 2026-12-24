// node scripts/bench-ranks.mjs — real loopback clients and isolated in-memory SQLite.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { kinds } from '../shared/arcade.mjs'
import { withNetwork } from './arcade-clients.mjs'
import { toggle } from './arcade-strategy.mjs'

const failure = Promise.withResolvers()
async function wait(promise, stage) {
  const timer = setTimeout(() => failure.reject(Error('Timeout: ' + stage)), 30000)
  try {
    return await Promise.race([promise, failure.promise])
  } finally {
    clearTimeout(timer)
  }
}

const elapsed = (start) => Math.round(performance.now() - start)
const page = (socket, kind = 'lights', medal = false) =>
  socket.timeout(10000).emitWithAck('game:ranks', kind, medal, 0)
const empty = { rows: [], mine: null, total: 0, offset: 0, limit: 10, revision: 0 }

// Stop one tap short so that every transaction in a wave starts from the same barrier.
async function prepare({ socket }, request, medal) {
  socket.emit('game:start', 'lights', request, medal)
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

// Derive standings independently from the authenticated IDs and actual result packets.
function standings(players) {
  const entries = players.map(({ id, value }) => ({ id, value, time: +(value / 1000).toFixed(2) }))
  entries.sort((a, b) => a.time - b.time || (a.id < b.id ? -1 : 1))
  const rows = entries.map(({ id, value, time }) => ({
    id,
    value,
    rank: 1 + entries.findIndex((entry) => entry.time === time),
  }))
  const mine = new Map(rows.map((row, index) => [row.id, { ...row, index }]))
  return { rows: rows.slice(0, 10), mine, ties: rows.length - new Set(rows.map((r) => r.rank)).size }
}

async function wave(players, request) {
  const taps = await Promise.all(players.map((p) => prepare(p, request, false)))
  if (request === 1) await sleep(8000) // Leave headroom for 300 genuine improvements in wave two.
  let first, last
  const replies = players.map(async ({ socket }) => {
    const args = await once(socket, 'game:ranks:changed')
    first ??= performance.now()
    assert.deepEqual(args, ['lights', false])
    const reply = await page(socket)
    last = elapsed(first)
    return reply
  })
  const wins = players.map(async (p) => {
    const [game] = await once(p.socket, 'game')
    assert.equal(game.result, 'win')
    assert.equal(game.personal.better, true)
    p.value = game.personal.best
  })
  const start = performance.now()
  for (const tap of taps) tap()
  const [resultsMs, pages] = await Promise.all([
    Promise.all(wins).then(() => elapsed(start)),
    Promise.all(replies),
  ])
  const { rows, mine, ties } = standings(players)
  const revision = request * players.length
  for (const [i, p] of players.entries()) {
    assert.equal(p.events.length, request)
    assert.deepEqual(pages[i], {
      rows,
      mine: mine.get(p.id),
      total: players.length,
      offset: 0,
      limit: 10,
      revision,
    })
  }
  console.log({
    wave: request,
    improvements: wins.length,
    ties,
    resultsMs,
    firstNoticeMs: Math.round(first - start),
    refreshAllMs: last,
    notifications: players.reduce((n, p) => n + p.events.length, 0) - (request - 1) * players.length,
    refreshRequests: replies.length,
    replies: pages.length,
    replyJsonBytes: pages.reduce((n, p) => n + Buffer.byteLength(JSON.stringify(p)), 0),
  })
  return { rows, mine }
}

async function run(players, connectMs) {
  console.log('300 loopback WebSockets, SQLite :memory:, lights normal × 2, first hold 8s', {
    connectMs,
  })
  const opening = performance.now()
  await Promise.all(
    players.map(async (p) => {
      p.socket.auth(({ playerId }) => (p.id = playerId))
      p.events = []
      p.socket.on('game:ranks:changed', (...args) => p.events.push(args))
      assert.deepEqual(await page(p.socket), empty)
    }),
  )
  assert.equal(new Set(players.map((p) => p.id)).size, players.length)
  console.log({ initialRequests: players.length, openAllMs: elapsed(opening) })
  await wait(wave(players, 1), 'first wins')
  const { rows, mine } = await wait(wave(players, 2), 'improvements')

  const tabs = kinds.flatMap((kind) => [
    [kind, false],
    [kind, true],
  ])
  const start = performance.now()
  await Promise.all(
    players.map(async (p, i) => {
      const [kind, medal] = tabs[i % tabs.length]
      const reply = await page(p.socket, kind, medal)
      const normal = kind === 'lights' && !medal
      assert.deepEqual(
        reply,
        normal ? { ...empty, rows, mine: mine.get(p.id), total: 300, revision: 600 } : empty,
      )
      p.follows = kind === 'lights' && medal && i < 144
      if (i >= 144) p.socket.emit('game:ranks:leave')
      await p.socket.timeout(10000).emitWithAck('game:balance') // Ordered barrier after leave.
    }),
  )
  const switchMs = elapsed(start)
  const tap = await wait(prepare(players[0], 3, true), 'medal round')
  const result = once(players[0].socket, 'game')
  const followers = players.filter((p) => p.follows)
  const notices = followers.map(({ socket }) => once(socket, 'game:ranks:changed'))
  tap()
  const [win] = await wait(result, 'medal win')
  assert.equal(win.badge, true)
  await wait(Promise.all(notices), 'medal subscribers')
  await Promise.all(players.map(({ socket }) => socket.timeout(10000).emitWithAck('game:balance')))
  for (const [i, p] of players.entries()) {
    const expected = [
      ['lights', false],
      ['lights', false],
    ]
    if (p.follows) expected.push(['lights', true])
    assert.deepEqual(p.events, expected)
    if (i < 144) p.socket.emit('game:ranks:leave')
  }
  console.log({
    tabs: tabs.length,
    switchMs,
    leftBeforeMedal: 156,
    medalNotifications: notices.length,
    unexpected: 0,
  })
}

await withNetwork(300, run, failure.reject, wait)
