// Compare node scripts/bench-turns.mjs --legacy with node scripts/bench-turns.mjs.
// Both runs use live world updates. Only current clients negotiate compact protocols.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { io } from 'socket.io-client'
import { createGameServer } from '../server/app.mjs'
import { listenWorld, sessionAuth } from '../src/session.js'
import { turnSession } from '../src/tree/turnSession.js'

const flags = process.argv.slice(2)
assert.ok(!flags.length || (flags.length === 1 && flags[0] === '--legacy'), 'Expected only [--legacy]')
const legacy = flags.includes('--legacy')
const viewers = 300,
  authors = 150
const app = createGameServer({
  dbPath: ':memory:',
  twitch: () => false,
  percent: () => 99,
  mutagenRoll: () => 99,
})
const { store } = app
const tabs = []
let fault
const fail = (message) => {
  fault ??= new Error(message)
}
async function until(ready, stage) {
  const deadline = performance.now() + 15000
  while (!ready()) {
    if (fault) throw fault
    if (performance.now() > deadline) throw Error('Timeout waiting for ' + stage)
    await sleep(5)
  }
  assert.ifError(fault)
}

// Instrument Engine.IO, below Socket.IO's event and acknowledgement decoders.
// Text message packets have a one-byte '4' prefix. No WebSocket/TCP headers
// or estimated JSON sizes. Match ACK IDs to the real outgoing watch/set calls.
function measure(tab) {
  const engine = tab.socket.io.engine
  const calls = new Map()
  engine.on('packetCreate', ({ type, data }) => {
    if (type !== 'message' || typeof data !== 'string') return
    const event = /^2(\d+)\["turn:(watch|set)"/.exec(data)
    if (event) calls.set(event[1], event[2])
  })
  engine.on('packet', ({ type, data }) => {
    if (type !== 'message' || typeof data !== 'string') return
    if (data.startsWith('2["turn:delta",')) {
      tab.deltaBytes += 1 + Buffer.byteLength(data)
      tab.packets++
      return
    }
    const ack = /^3(\d+)\[/.exec(data)
    if (!ack) return
    const name = calls.get(ack[1])
    if (!name) return
    calls.delete(ack[1])
    if (name === 'watch') {
      tab.watches++
      tab.watchBytes += 1 + Buffer.byteLength(data)
    } else tab.acks++
    if (!JSON.parse(data.slice(1 + ack[1].length))[0]?.ok) fail('Rejected turn:' + name)
  })
}

async function connect(base, user) {
  const socket = io(base, {
    auth: legacy ? { liveTree: true, worldStats: true, playerId: user.id } : sessionAuth(user.id),
    transports: ['websocket'],
    autoConnect: false,
    forceNew: true,
    reconnection: false,
    perMessageDeflate: false,
    timeout: 15000,
    extraHeaders: { Cookie: 'wlgtree=' + user.token, Origin: base },
  })
  const tab = { socket, packets: 0, deltaBytes: 0, watchBytes: 0, watches: 0, acks: 0, rows: 0 }
  tabs.push(tab)
  socket.on('connect_error', (error) => fail(error.message))
  socket.on('disconnect', (reason) => {
    if (!tab.closing) fail('Unexpected disconnect ' + reason)
  })
  listenWorld(socket, { items: [] }, (world) => {
    tab.world = world
  })
  socket.on('state', ({ me }) => {
    if (me?.id === user.id) tab.ready = true
  })
  socket.on('turn:delta', (treeId, rows) => {
    if (treeId !== 'world' || !Array.isArray(rows)) return fail('Invalid delta envelope')
    tab.rows += rows.length
    tab.received = performance.now()
  })
  socket.connect()
  await until(() => tab.ready && tab.world?.items.length === authors, 'world and account')
  measure(tab)
}

async function enter(base, users, items, expected) {
  for (let i = 0; i < users.length; i += 25)
    await Promise.all(users.slice(i, i + 25).map((user) => connect(base, user)))
  for (const tab of tabs) {
    assert.deepEqual(
      tab.world.items.map((i) => i.id),
      items,
    )
    tab.turns = turnSession(tab.socket, 'world', {
      change(rows) {
        for (const [id, value] of rows) if (expected.get(id) !== value) fail('Unexpected item or angle')
      },
      failed: (code) => fail('Turn session ' + code),
    })
  }
  await until(() => tabs.every((t) => t.watches === 1), 'watch receipts')
  // An Engine.IO packet precedes the Socket.IO callback in the same tick.
  await sleep(0)
  assert.ifError(fault)
  for (const tab of tabs)
    for (const id of items) assert.equal(tab.turns.angle(id), expected.get(id) ?? 0)
}

function leave() {
  for (const tab of tabs) {
    tab.closing = true
    tab.socket.close()
    tab.turns?.dispose()
  }
  tabs.length = 0
}

function stats(key) {
  const values = tabs.map((t) => t[key])
  const total = values.reduce((sum, n) => sum + n, 0)
  return { total, perViewer: total / viewers, min: Math.min(...values), max: Math.max(...values) }
}

try {
  const users = Array.from({ length: viewers }, () => store.login().result)
  const owners = users.slice(0, authors)
  for (const { id } of owners) for (let k = 0; k < 3; k++) store.act(id, { type: 'feed' })
  for (const { id } of owners) store.act(id, { type: 'share', id: store.me(id).items[0].id })
  const original = store.worldView(true)
  const ids = original.items.map((item) => item.id)
  assert.equal(new Set(ids).size, authors)
  assert.deepEqual(
    original.items.map((item) => item.authorId),
    owners.map((user) => user.id),
  )
  const expected = new Map()
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const base = 'http://127.0.0.1:' + app.server.address().port
  await enter(base, users, ids, expected)
  const initialWatch = stats('watchBytes')
  // Drain the 500ms presence broadcast so only the simultaneous turns count.
  await sleep(550)
  for (const tab of tabs) {
    assert.equal(tab.packets, 0)
    tab.socket.onAny((name) => {
      if (['world', 'worldDelta', 'worldStats', 'state', 'updates', 'players'].includes(name))
        fail('Turning triggered ' + name)
    })
  }
  ids.forEach((id, i) => expected.set(id, 2 * (i + 1)))
  const start = performance.now()
  ids.forEach((id, i) => tabs[i].turns.commit(id, expected.get(id)))
  await until(
    () => tabs.every((tab, i) => tab.rows >= authors && (i >= authors || tab.acks === 1)),
    'all deliveries',
  )
  const elapsed = Math.max(...tabs.map((t) => t.received)) - start
  await sleep(100)
  assert.ifError(fault)
  for (const [i, tab] of tabs.entries()) {
    assert.equal(tab.rows, authors)
    assert.equal(tab.acks, Number(i < authors))
    assert.equal(tab.watches, 1)
    assert.ok(tab.deltaBytes > 0)
    for (const id of ids) assert.equal(tab.turns.angle(id), expected.get(id))
  }
  assert.deepEqual(new Map(store.turnAngles('world')), expected)
  assert.equal(store.worldView(true).itemsTag, original.itemsTag)
  const metrics = {
    mode: legacy ? 'legacy' : 'current',
    viewers,
    authors,
    deliveries: stats('rows').total,
    deltaPackets: stats('packets'),
    deltaBytes: stats('deltaBytes'),
    emptyWatchAckBytes: initialWatch,
    allAgreedMs: Number(elapsed.toFixed(2)),
  }
  leave()
  await enter(base, users, ids, expected)
  assert.equal(stats('packets').total, 0)
  metrics.rejoined = tabs.length
  metrics.rejoinWatchAckBytes = stats('watchBytes')
  console.log(JSON.stringify(metrics))
} finally {
  leave()
  await app.close()
}
