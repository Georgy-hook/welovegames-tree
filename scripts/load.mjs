import { fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, rmdir, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { isDeepStrictEqual as equal } from 'node:util'
import { io } from 'socket.io-client'
import { listenState } from '../shared/bag-delta.mjs'
import { finishes, shapes } from '../shared/baubles.mjs'
import { listenPlayers } from '../shared/live-tree.mjs'
import { listenWorld, sessionAuth } from '../src/session.js'
import { treeLimit } from '../shared/ornaments.mjs'
import { growth } from '../src/tree/growth.js'
import { arrange } from '../src/tree/layout.js'

const testWorld = process.argv[2] === '--world'
const mixed = !testWorld || process.argv.includes('--mixed')
const count = testWorld ? Number(process.argv[3] ?? 300) : 300
if (![200, 300].includes(count)) throw Error('Expected --world 200 or --world 300')
const now = () => performance.now()
const round = (value) => Math.round(value * 100) / 100
const stats = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  const p = (q) => (sorted.length ? round(sorted[Math.ceil(sorted.length * q) - 1]) : null)
  return { n: sorted.length, p50: p(0.5), p95: p(0.95), p99: p(0.99), max: p(1) }
}

// Separate event loops for the game and the driver. Never start the production entry point.
if (process.send && process.argv[2] === '--child') {
  // Use the chosen local checkout for both the server and its dist. Keep
  // the test clients, observer, and temporary DB in this checkout.
  const entry = (name) => import(pathToFileURL(resolve('server', name)).href)
  const { createGameServer } = await entry('app.mjs')
  const { twitchCatalog } = await entry('twitch.mjs')
  const game = createGameServer({
    dbPath: process.argv[3],
    twitch: () => false,
    extras: await twitchCatalog({ offline: true }),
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
    const variant = process.argv.find((arg) => arg.startsWith('--root='))?.slice(7)
    child = fork(fileURLToPath(import.meta.url), ['--child', dbPath], {
      cwd: variant ? resolve(variant) : fileURLToPath(new URL('../', import.meta.url)),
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
        const { online, ...personal } = c.me
        // Fresh accounts have no persisted bookmarks, vials or graft history.
        // --root can still point at an earlier release for comparisons.
        const legacy = variant && !('geneVials' in personal)
        const saved = {
          coinsAt: 0,
          lotteryAt: 0,
          lastDraw: null,
          mutagen: false,
          labTwitchOnly: false,
          offers: [],
          ...(!legacy && { friends: [], geneVials: [], geneHistory: [], geneAuction: true }),
          ...rows.get(c.id),
        }
        return equal(saved, personal) && equal(c.world, { ...world, online: count })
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
    full = [],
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
    const { me, world, worldCursor } = await response.json()
    sessions.push(now() - start)
    // Mixed rooms exercise both legacy snapshots and the first, object-only
    // worldDelta clients alongside the current opt-in wire formats.
    const liveTree = !mixed || i % 10 !== 0
    const objectOnly = mixed && i % 10 === 1
    const socket = io(url, {
      auth:
        liveTree && !objectOnly
          ? sessionAuth(me.id, worldCursor, world)
          : { liveTree, worldStats: liveTree, playerId: me.id },
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      autoConnect: false,
      timeout: 15000,
      extraHeaders: { Cookie: response.headers.get('set-cookie').split(';')[0], Origin: url },
    })
    const c = { id: me.id, item: me.items[0].id, socket, chat: [], players: new Map(), states: 0 }
    clients[i] = c
    listenPlayers(socket, (players) => {
      c.players = players
    })
    listenWorld(socket, world, (next) => {
      c.world = next
    })
    if (objectOnly)
      socket.on('worldDelta', (packet) => {
        if (packet.items.some(Array.isArray)) throw Error('Packed copies reached a legacy client')
      })
    socket.onAnyOutgoing((event) => {
      if (event === 'syncBag') throw Error('Gap in inventory updates')
      if (event === 'syncPlayers') throw Error('Gap in player updates')
      if (event === 'syncWorld') throw Error('Gap in shared tree updates')
    })
    listenState(socket, ({ me }) => {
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
    const batch = await Promise.allSettled(
      Array.from({ length: Math.min(30, count - base) }, (_, j) => connect(base + j)),
    )
    const failed = batch.find((b) => b.status === 'rejected')
    if (failed) throw failed.reason
  }
  const online = () =>
    clients.filter(
      (c) => c.socket.connected && c.states > 0 && c.world?.online === count && c.players.size === count,
    ).length
  for (let i = 0; i < 100 && online() !== count; i++) await sleep(50)
  console.log({
    sessionsMs: stats(sessions),
    socketMs: stats(connects),
    readyMs: round(now() - start),
    online: online(),
    mixed,
  })
  if (online() !== count || new Set(clients.map((c) => c.id)).size !== count)
    throw Error('Incomplete lobby')

  if (testWorld) {
    const { worldRush } = await import('./world-rush.mjs')
    await worldRush({ url, clients, stats })
    if (disconnects || online() !== count) throw Error('Unexpected disconnect')
    return
  }

  // Send exactly the hook that the browser preview would select. Record the
  // result before the next feed changes the shape and height of the canopy.
  const finishFor = (index) => finishes[index % finishes.length]
  function moveTo(c, x, y, shape, finish) {
    const { items, height } = c.me
    const selected = items.find((it) => it.id === c.item)
    const point = arrange(items, height, selected, growth(c.me)).nearest({ x, y })
    return { type: 'place', id: c.item, x: point.x, y: point.y, shape, finish }
  }
  async function send(c, move, requestId) {
    const chat = move.type === 'chat'
    const t = now()
    if (chat) sent.set(move.text, t)
    try {
      const ack = await c.socket.timeout(5000).emitWithAck('act', { ...move, requestId })
      const elapsed = now() - t
      const item = c.me.items.find((it) => it.id === c.item)
      if (move.type === 'share' && ack?.ok === false && ack.error === 'WORLD_FULL') {
        if (item.shared !== false || c.copy) throw Error('Rejected share marked as sent')
        full.push(elapsed)
        return 'full'
      }
      if (!ack?.ok) throw Error(ack?.error || 'No acknowledgement')
      if (move.type === 'place') {
        if (item.x !== move.x || item.y !== move.y || item.placedHeight !== c.me.height)
          throw Error('Placement differs from preview')
        c.spot = { ...move, height: c.me.height }
      }
      if (move.type === 'share') {
        // The successful author should see their own copy before the room flush.
        c.copy = c.world.items.find((it) => it.authorId === c.id)
        if (
          !item.shared ||
          !c.copy ||
          c.copy.id === item.id ||
          c.copy.key !== item.key ||
          c.copy.authorName !== c.me.name ||
          c.copy.shape !== item.shape ||
          c.copy.finish !== item.finish
        )
          throw Error('Missing or incorrect copy')
      }
      const samples = chat ? chats : actions
      samples.push(elapsed)
    } catch (e) {
      const key = move.type + ' ' + e.message
      failures[key] = (failures[key] ?? 0) + 1
      if (chat) failedChat++
      else failedActions++
    }
  }

  const firstLimit = treeLimit(110 + 10 * count)
  const height = 110 + 20 * count
  const finalLimit = treeLimit(height)
  const begin = now()
  await Promise.all(
    clients.map(async (c, i) => {
      const shape = shapes[i % shapes.length]
      const moves = [
        { type: 'feed' },
        { type: 'place' },
        { type: 'buy', key: 'food' },
        { type: 'vote', target: clients[(i + 1) % count].id },
        { type: 'share', id: c.item },
        { type: 'hourly' },
        { type: 'feed' },
      ]
      // One chat per 80 ms across the room, one move per player every three seconds.
      moves.splice(Math.floor((i * 8) / count), 0, { type: 'chat', text: 'Привет от ёлки ' + i })
      for (const [j, move] of moves.entries()) {
        await sleep(Math.max(0, begin + j * 3000 + ((i * 80) % 3000) - now()))
        const command = move.type === 'place' ? moveTo(c, 0.5, 0.6, shape, finishFor(i)) : move
        const result = await send(c, command, 'load-' + j)
        // A full shared tree must not block moving the original on a personal tree.
        if (result === 'full') await send(c, moveTo(c, 0.61, 0.72, shape, finishFor(i)), 'move')
      }
    }),
  )
  const firstShared = clients.filter((c) => c.copy).length
  // After growth, race all rejected copies for the newly unlocked places.
  // Existing authors simultaneously reshape their original, never the copy.
  const commands = clients.map((c, i) =>
    c.copy
      ? moveTo(c, 0.39, 0.72, shapes[(i + 1) % shapes.length], finishFor(i + 1))
      : { type: 'share', id: c.item },
  )
  const rush = now()
  await Promise.all(clients.map((c, i) => send(c, commands[i], 'rush')))
  const rushMs = now() - rush
  const activeMs = now() - begin
  await sleep(1500)
  stopping = true
  const reference = clients[0].world
  const byAuthor = new Map(reference.items.map((it) => [it.authorId, it]))
  const messages = clients[0].chat
  const byText = new Map(messages.map((m) => [m.text, m.playerId]))
  const chatOK = clients.filter((c) => c.chat.length === count && equal(c.chat, messages)).length
  const stateOK = clients.filter(
    ({ id, item, me, states, copy, spot }, i) =>
      states >= 9 + Number(!!copy) &&
      me.id === id &&
      me.height === 130 &&
      me.votes === 1 &&
      me.contribution === 2 + Number(!!copy) &&
      me.coins === 125 &&
      me.coinsAt === 0 &&
      me.lotteryAt === 0 &&
      me.lastDraw === null &&
      me.food === 2 &&
      me.items.length === 4 &&
      me.giftAt > 0 &&
      spot &&
      me.items.some(
        (it) =>
          it.id === item &&
          it.shared === !!copy &&
          it.x === spot.x &&
          it.y === spot.y &&
          it.placedHeight === spot.height &&
          it.shape === spot.shape &&
          (it.finish ?? 'original') === spot.finish,
      ) &&
      (!copy ||
        (copy.shape === shapes[i % shapes.length] &&
          (copy.finish ?? 'original') === finishFor(i) &&
          equal(byAuthor.get(id), copy))) &&
      equal(me.voted, [clients[(i + 1) % count].id]) &&
      byText.get('Привет от ёлки ' + i) === id,
  ).length
  const publicOK = clients.filter(
    (c) =>
      c.players.size === count &&
      clients.every(({ id, copy }) => {
        const p = c.players.get(id)
        return (
          p?.online &&
          p.height === 130 &&
          p.votes === 1 &&
          p.contribution === 2 + Number(!!copy) &&
          !('friends' in p || 'geneVials' in p || 'geneSends' in p || 'geneHistory' in p)
        )
      }),
  ).length
  const worldOK = clients.filter((c) => equal(c.world, reference)).length
  const shared = clients.filter((c) => c.copy).length
  console.log({
    activeMs: round(activeMs),
    ackPerSecond: round(((actions.length + chats.length + full.length) * 1000) / activeMs),
    actionsMs: stats(actions),
    worldFullMs: stats(full),
    firstShared,
    unlockedShared: shared - firstShared,
    rushMs: round(rushMs),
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
    actions.length !== 7 * count + finalLimit ||
    chats.length !== count ||
    deliveries.length !== count * count ||
    firstShared !== firstLimit ||
    shared !== finalLimit ||
    full.length !== count - firstLimit + (count - finalLimit) ||
    reference.height !== height ||
    reference.contribution !== 2 * count + finalLimit ||
    reference.items.length !== finalLimit ||
    !reference.items.every((it) => shapes.includes(it.shape)) ||
    new Set(reference.items.map((i) => i.id)).size !== finalLimit ||
    byAuthor.size !== finalLimit
  )
    throw Error('Load test failed')
}
