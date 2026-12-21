import { fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, rmdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { isDeepStrictEqual as equal } from 'node:util'
import { io } from 'socket.io-client'
import { shapes } from '../shared/baubles.mjs'

const count = 300
const now = () => performance.now()
const round = (value) => Math.round(value * 100) / 100
const stats = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  const p = (q) => (sorted.length ? round(sorted[Math.ceil(sorted.length * q) - 1]) : null)
  return { n: sorted.length, p50: p(0.5), p95: p(0.95), p99: p(0.99), max: p(1) }
}

// Separate event loops for the game and the driver. Never start the production entry point.
if (process.send && process.argv[2] === '--child') {
  const { createGameServer } = await import('../server/app.mjs')
  const { twitchCatalog } = await import('../server/twitch.mjs')
  const game = createGameServer({
    dbPath: process.argv[3],
    twitch: () => false,
    extras: await twitchCatalog(),
  })
  game.server.listen(0, '127.0.0.1')
  await once(game.server, 'listening')
  process.once('disconnect', async () => {
    await game.close()
    process.exit(0)
  })
  process.send(game.server.address().port)
} else {
  await run()
}

async function run() {
  const work = fileURLToPath(new URL('../work/', import.meta.url))
  await mkdir(work, { recursive: true })
  const dir = await mkdtemp(join(work, 'load-'))
  const dbPath = join(dir, 'load.sqlite')
  const clients = []
  let child, exited
  try {
    child = fork(fileURLToPath(import.meta.url), ['--child', dbPath], {
      env: {
        ...process.env,
        TWITCH_EMOTES: '1',
        TWITCH_CLIENT_ID: '',
        TWITCH_CLIENT_SECRET: '',
        TRUST_PROXY: '0',
      },
    })
    exited = once(child, 'exit')
    const [port] = await Promise.race([
      once(child, 'message', { signal: AbortSignal.timeout(15000) }),
      exited.then(() => {
        throw Error('Server exited during startup')
      }),
    ])
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid port')
    await benchmark('http://127.0.0.1:' + port, clients)
    for (const c of clients) c?.socket.disconnect()
    child.disconnect()
    const [code] = await once(child, 'exit', { signal: AbortSignal.timeout(10000) })
    if (code !== 0) throw Error('Server shutdown failed')
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(dbPath, { readOnly: true })
    try {
      const kv = (key) => JSON.parse(db.prepare('SELECT data FROM kv WHERE key=?').get(key).data)
      const world = kv('world')
      const rows = new Map(
        db
          .prepare('SELECT id,data FROM players')
          .all()
          .map((row) => [row.id, JSON.parse(row.data)]),
      )
      const matched = clients.filter((c) => {
        const { online, offers, ...personal } = c.me
        return equal(rows.get(c.id), personal) && equal(c.world, { ...world, online: count })
      }).length
      const chatTail = equal(kv('chat'), clients[0].chat.slice(-50))
      const integrity = db.prepare('PRAGMA integrity_check').get().integrity_check
      console.log({ persistedPlayers: rows.size, matched, chatTail, integrity })
      if (matched !== count || rows.size !== count || !chatTail || integrity !== 'ok')
        throw Error('SQLite mismatch')
    } finally {
      db.close()
    }
  } finally {
    for (const c of clients) c?.socket.disconnect()
    if (child?.connected) child.disconnect()
    if (exited) {
      const watchdog = setTimeout(() => child.kill(), 5000)
      try {
        await exited
      } finally {
        clearTimeout(watchdog)
      }
    }
    for (const suffix of ['', '-wal', '-shm', '-journal']) await rm(dbPath + suffix, { force: true })
    await rmdir(dir)
  }
}

async function benchmark(url, clients) {
  const sessions = [],
    connects = [],
    actions = [],
    chats = [],
    deliveries = [],
    sent = new Map()
  const failures = {}
  let disconnects = 0,
    failedActions = 0,
    failedChat = 0,
    stopping = false
  async function connect(i) {
    const start = now()
    const response = await fetch(url + '/api/session?compact=1', {
      method: 'POST',
      body: '{}',
      headers: { 'Content-Type': 'application/json', Origin: url },
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) throw Error('HTTP ' + response.status)
    const { me } = await response.json()
    sessions.push(now() - start)
    const socket = io(url, {
      auth: { worldStats: i % 10 !== 0 }, // retain a legacy client in each group of ten
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      autoConnect: false,
      timeout: 15000,
      extraHeaders: { Cookie: response.headers.get('set-cookie').split(';')[0], Origin: url },
    })
    const c = { id: me.id, item: me.items[0].id, socket, chat: [], players: new Map(), states: 0 }
    clients[i] = c
    const update = (players) => {
      for (const p of players) c.players.set(p.id, p)
    }
    socket.on('players', update).on('updates', update)
    socket.on('world', (world) => {
      c.world = world
    })
    socket.on('worldStats', (stats) => {
      c.world = { ...c.world, ...stats }
    })
    socket.on('state', ({ me }) => {
      c.me = me
      c.states++
    })
    socket.on('chat', (message) => {
      c.chat.push(message)
      if (sent.has(message.text)) deliveries.push(now() - sent.get(message.text))
    })
    socket.on('disconnect', () => {
      if (!stopping) disconnects++
    })
    const handshake = now()
    await new Promise((resolve, reject) => {
      socket.once('connect', resolve).once('connect_error', reject).connect()
    })
    connects.push(now() - handshake)
  }

  const start = now()
  for (let base = 0; base < count; base += 30) {
    const batch = await Promise.allSettled(Array.from({ length: 30 }, (_, j) => connect(base + j)))
    const failed = batch.find((b) => b.status === 'rejected')
    if (failed) throw failed.reason
  }
  const online = () => clients.filter((c) => c.socket.connected && c.world?.online === count).length
  for (let i = 0; i < 100 && online() !== count; i++) await sleep(50)
  console.log({
    sessionsMs: stats(sessions),
    socketMs: stats(connects),
    readyMs: round(now() - start),
    online: online(),
  })
  if (online() !== count || new Set(clients.map((c) => c.id)).size !== count)
    throw Error('Incomplete lobby')

  const begin = now()
  await Promise.all(
    clients.map(async (c, i) => {
      const moves = [
        { type: 'feed' },
        { type: 'place', id: c.item, x: 0.5, y: 0.6, shape: shapes[i % shapes.length] },
        { type: 'buy', key: 'food' },
        { type: 'vote', target: clients[(i + 1) % count].id },
        { type: 'hourly' },
        { type: 'share', id: c.item },
        { type: 'feed' },
      ]
      // One chat per 80 ms across the room, one move per player every three seconds.
      moves.splice(Math.floor((i * 8) / count), 0, { type: 'chat', text: 'Привет от ёлки ' + i })
      for (const [j, move] of moves.entries()) {
        await sleep(Math.max(0, begin + j * 3000 + ((i * 80) % 3000) - now()))
        const chat = move.type === 'chat'
        const t = now()
        if (chat) sent.set(move.text, t)
        try {
          const ack = await c.socket
            .timeout(5000)
            .emitWithAck('act', { ...move, requestId: 'load-' + j })
          if (!ack?.ok) throw Error(ack?.error || 'No acknowledgement')
          const samples = chat ? chats : actions
          samples.push(now() - t)
        } catch (e) {
          const key = move.type + ' ' + e.message
          failures[key] = (failures[key] ?? 0) + 1
          if (chat) failedChat++
          else failedActions++
        }
      }
    }),
  )
  const activeMs = now() - begin
  await sleep(1500)
  stopping = true
  const reference = clients[0].world
  const messages = clients[0].chat
  const byText = new Map(messages.map((m) => [m.text, m.playerId]))
  const chatOK = clients.filter((c) => c.chat.length === count && equal(c.chat, messages)).length
  const stateOK = clients.filter(
    ({ id, item, me, states }, i) =>
      states >= 9 &&
      me.id === id &&
      me.height === 130 &&
      me.votes === 1 &&
      me.contribution === 3 &&
      me.coins === 125 &&
      me.food === 2 &&
      me.items.length === 4 &&
      me.giftAt > 0 &&
      me.items.some(
        (it) =>
          it.id === item &&
          it.shared &&
          it.x === 0.5 &&
          it.y === 0.6 &&
          it.shape === shapes[i % shapes.length],
      ) &&
      equal(me.voted, [clients[(i + 1) % count].id]) &&
      byText.get('Привет от ёлки ' + i) === id,
  ).length
  const publicOK = clients.filter(
    (c) =>
      c.players.size === count &&
      clients.every(({ id }) => {
        const p = c.players.get(id)
        return p?.online && p.height === 130 && p.votes === 1 && p.contribution === 3
      }),
  ).length
  const worldOK = clients.filter((c) => equal(c.world, reference)).length
  console.log({
    activeMs: round(activeMs),
    ackPerSecond: round(((actions.length + chats.length) * 1000) / activeMs),
    actionsMs: stats(actions),
    chatsMs: stats(chats),
    chatDeliveryMs: stats(deliveries),
    failedActions,
    failedChat,
    failures,
    disconnects,
    online: online(),
    stateOK,
    publicOK,
    worldOK,
    chatOK,
    height: reference.height,
    contribution: reference.contribution,
    ornaments: reference.items.length,
  })
  if (
    [stateOK, publicOK, worldOK, chatOK, online()].some((n) => n !== count) ||
    disconnects ||
    failedActions ||
    failedChat ||
    deliveries.length !== count * count ||
    reference.height !== 110 + 20 * count ||
    reference.contribution !== 3 * count ||
    reference.items.length !== 150 ||
    !reference.items.every((it) => shapes.includes(it.shape)) ||
    new Set(reference.items.map((i) => i.id)).size !== 150
  )
    throw Error('Load test failed')
}
