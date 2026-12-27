// node scripts/gene-load.mjs [--disk] — local only, fresh SQLite in memory or work/.
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { lstat, mkdir, mkdtemp, rm, rmdir } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { io } from 'socket.io-client'
import { listenState } from '../shared/bag-delta.mjs'
import { auctionPreview, auctionStatus } from '../shared/geneAuction.mjs'
import { donorTraits, graftStatus } from '../shared/genes.mjs'
import { sessionAuth } from '../src/session.js'

const round = (value) => Math.round(value * 100) / 100
function stats(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const p = (q) => round(sorted[Math.ceil(sorted.length * q) - 1])
  return { p50: p(0.5), p95: p(0.95), max: p(1) }
}

if (process.send && process.argv[2] === '--server') {
  const { createGameServer } = await import('../server/app.mjs')
  const game = createGameServer({
    dbPath: process.argv[3] ?? ':memory:',
    extras: [],
    twitch: () => false,
    geneAuction: true,
  })
  process.once('disconnect', async () => {
    await game.close()
    process.exit(0)
  })
  process.on('message', () => {
    const { user, system } = process.cpuUsage()
    const { rss, heapUsed } = process.memoryUsage()
    process.send({
      cpu: (user + system) / 1000,
      active: performance.eventLoopUtilization().active,
      rssMiB: round(rss / 2 ** 20),
      heapMiB: round(heapUsed / 2 ** 20),
      peakRssMiB: round(process.resourceUsage().maxRSS / 1024),
    })
  })
  game.server.listen(0, '127.0.0.1')
  await once(game.server, 'listening')
  process.send(game.server.address().port)
} else {
  const args = process.argv.slice(2)
  assert(args.length === 0 || (args.length === 1 && args[0] === '--disk'), 'Expected [--disk]')
  if (!args.length) await run(':memory:')
  else {
    const work = fileURLToPath(new URL('../work/', import.meta.url))
    await mkdir(work, { recursive: true })
    assert((await lstat(work)).isDirectory())
    const dir = await mkdtemp(join(work, 'gene-load-'))
    const dbPath = join(dir, 'test.sqlite')
    try {
      await run(dbPath)
      const file = await lstat(dbPath)
      assert(file.isFile() && file.size > 0)
      console.log({ sqliteBytesAfterClose: file.size })
    } finally {
      assert((await lstat(work)).isDirectory() && (await lstat(dir)).isDirectory())
      for (const suffix of ['', '-wal', '-shm', '-journal']) await rm(dbPath + suffix, { force: true })
      await rmdir(dir)
    }
  }
}

async function run(dbPath) {
  const peers = []
  const child = fork(new URL(import.meta.url), ['--server', dbPath], {
    env: { ...process.env, TRUST_PROXY: '0' },
  })
  const exited = once(child, 'exit')
  async function message() {
    const [data] = await once(child, 'message', { signal: AbortSignal.timeout(15000) })
    return data
  }
  try {
    const port = await message()
    assert(Number.isInteger(port) && port > 0 && port <= 65535)
    console.log({ serverPid: child.pid, sqlite: dbPath === ':memory:' ? 'memory' : 'disk' })
    await benchmark('http://127.0.0.1:' + port, peers, () => {
      const result = message()
      child.send('sample')
      return result
    })
  } finally {
    for (const peer of peers) peer.socket.disconnect()
    if (child.connected) child.disconnect()
    const timer = setTimeout(() => child.kill(), 5000)
    const [code] = await exited
    clearTimeout(timer)
    assert.equal(code, 0, 'server shutdown')
  }
}

async function connect(url, peers) {
  const res = await fetch(url + '/api/session?compact=1', {
    method: 'POST',
    headers: { Origin: url, 'Content-Type': 'application/json' },
    body: '{}',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  assert.equal(res.status, 200)
  const { me, world, worldCursor } = await res.json()
  const socket = io(url, {
    auth: sessionAuth(me.id, worldCursor, world),
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
    autoConnect: false,
    timeout: 15000,
    extraHeaders: { Cookie: res.headers.get('set-cookie').split(';')[0], Origin: url },
  })
  const peer = { socket, events: [], notices: [] }
  peers.push(peer)
  listenState(socket, (packet) => {
    peer.me = packet.me
  })
  socket.onAny((name, ...args) =>
    peer.events.push(name === 'gene:changed' && args.length ? 'unexpected payload' : name),
  )
  socket.on('notice', (...args) => peer.notices.push(args))
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('initial state timeout')), 15000)
    socket.once('state', resolve).once('connect_error', reject).connect()
    socket.once('state', () => clearTimeout(timer)).once('connect_error', () => clearTimeout(timer))
  })
  // ws exposes the underlying net.Socket. Count frames after compression,
  // including ACKs and private state updates, excluding the initial handshake.
  peer.wire = socket.io.engine.transport.ws._socket
  assert(Number.isFinite(peer.wire?.bytesRead))
}

async function request(peer, action) {
  const ack = peer.socket.timeout(5000)
  const reply = await (action ? ack.emitWithAck('act', action) : ack.emitWithAck('gene:lots'))
  assert(reply.ok, (action?.type ?? 'gene:lots') + ': ' + reply.error)
  if (action) return reply.result
  assert(Number.isFinite(reply.now) && Array.isArray(reply.lots))
  return reply.lots
}

async function benchmark(url, peers, sample) {
  for (let i = 0; i < 310; i += 20) {
    const batch = await Promise.allSettled(
      Array.from({ length: Math.min(20, 310 - i) }, () => connect(url, peers)),
    )
    const error = batch.find((r) => r.status === 'rejected')
    if (error) throw error.reason
  }
  assert.equal(new Set(peers.map((p) => p.me.id)).size, 310)
  const sellers = peers.slice(0, 10),
    readers = peers.slice(10)
  const donors = readers.slice(0, 10)
  const pool = readers.slice(10, -1) // Reserve the final observer for the unsubscribe check.
  function match(donor) {
    const i = pool.findIndex((p) => !graftStatus(p.me, donor, 'all'))
    assert(i >= 0, 'No compatible tree')
    return pool.splice(i, 1)[0]
  }
  const recipients = donors.map((p) => match(p.me))
  await Promise.all(
    [...sellers, ...donors].map((p) =>
      request(p, { type: 'buy', key: 'syringe', requestId: 'syringe' }),
    ),
  )
  await sleep(1100) // Drain presence and roster updates before measuring traffic.
  const idleStart = await sample()
  await sleep(650)
  const idleEnd = await sample()
  console.log({ clients: peers.length, idle650ms: usage(idleStart, idleEnd), baseline: idleEnd })

  // Windows CPU time is coarse. Loop time includes synchronous disk waits.
  function usage(before, after) {
    return {
      serverCpuMs: round(after.cpu - before.cpu),
      loopActiveMs: round(after.active - before.active),
    }
  }

  async function phase(name, actors, action, { privateTo = [], changed = [] } = {}) {
    const before = await sample()
    for (const p of peers) {
      p.events.length = 0
      p.notices.length = 0
      p.rx = p.wire.bytesRead
      p.tx = p.wire.bytesWritten
    }
    const start = performance.now()
    const ms = []
    const results = await Promise.all(
      actors.map(async (p, i) => {
        const t = performance.now()
        const result = await request(p, action?.(p, i))
        ms.push(performance.now() - t)
        return result
      }),
    )
    const wallMs = round(performance.now() - start)
    const ack = await sample()
    // The server batches public player changes every 500 ms. Include any
    // delayed fan-out in bytes and CPU, never in the request latency.
    await sleep(650)
    const { cpu, active, ...memory } = await sample()
    let rx = 0,
      tx = 0
    const events = {}
    for (const p of peers) {
      assert(p.socket.connected, 'unexpected disconnect')
      rx += p.wire.bytesRead - p.rx
      tx += p.wire.bytesWritten - p.tx
      const notices = p.events.filter((e) => e === 'gene:changed').length
      assert.equal(notices, Number(changed.includes(p)), name + ' invalidations')
      assert.equal(
        p.events.filter((e) => e === 'state').length,
        Number(privateTo.includes(p)),
        name + ' states',
      )
      for (const event of p.events) {
        events[event] = (events[event] ?? 0) + 1
        if (event !== 'gene:changed')
          assert(
            privateTo.includes(p) && ['state', 'notice'].includes(event),
            name + ' unexpected ' + event,
          )
      }
    }
    const spectator = changed.filter((p) => !privateTo.includes(p))
    console.log({
      name,
      n: actors.length,
      wallMs,
      ackMs: stats(ms),
      throughAck: usage(before, ack),
      withDrain: usage(before, { cpu, active }),
      ...memory,
      clientTxBytes: tx,
      clientRxBytes: rx,
      rxPerActor: stats(actors.map((p) => p.wire.bytesRead - p.rx)),
      ...(spectator.length && { rxPerSpectator: stats(spectator.map((p) => p.wire.bytesRead - p.rx)) }),
      events,
    })
    return results
  }

  const listed = await phase(
    'list',
    sellers,
    (p) => ({ type: 'auctionList', price: 100, preview: auctionPreview(p.me), requestId: 'list' }),
    { privateTo: sellers },
  )
  const [lots, ...copies] = await phase('open', readers)
  assert.equal(lots.length, 10)
  assert.equal(new Set(lots.map((l) => l.id)).size, 10)
  for (const [i, p] of sellers.entries()) {
    assert.equal(p.me.syringes, 0)
    const lot = lots.find((l) => l.from === p.me.id)
    assert.deepEqual(listed[i], { id: lot.id, price: 100 })
    assert.equal(lot.price, 100)
    assert.equal(lot.bid, 0)
    assert.equal(lot.leader, null)
    assert.deepEqual(donorTraits(lot), donorTraits(p.me))
  }
  for (const copy of copies) assert.deepEqual(copy, lots)
  const bidders = lots.map(match)
  const buyers = lots.map(match)
  const offer = (type, row, price) => (p, i) => {
    const lot = row[i]
    assert(!auctionStatus(p.me, lot, row))
    return {
      type,
      id: lot.id,
      price,
      previous: lot.bid,
      preview: auctionPreview(p.me, lot),
      requestId: type,
    }
  }
  await phase('bid', bidders, offer('auctionBid', lots, 25), {
    privateTo: bidders,
    changed: readers,
  })
  for (const p of bidders) assert.equal(p.me.coins, 125)
  const observer = readers.at(-1)
  await request(observer)
  observer.socket.emit('gene:leave')
  const [updated] = await phase('refresh', buyers)
  const ordered = lots.map((l) => updated.find((item) => item.id === l.id))
  for (const [i, l] of ordered.entries()) {
    assert.equal(l.leader, bidders[i].me.id)
    assert.equal(l.bid, 25)
  }
  const buy = buyers.map(offer('auctionBuy', ordered, 100))
  const receipts = await phase('buyout', buyers, (_, i) => buy[i], {
    privateTo: [...buyers, ...bidders, ...sellers],
    changed: buyers,
  })
  const notified = [...sellers, ...bidders]
  for (const p of peers) {
    assert.deepEqual(p.notices, [], 'auction alert duplicated by legacy notice')
    if (!notified.includes(p)) assert.equal(p.me.auctionAlerts?.length ?? 0, 0)
  }
  for (const [i, lot] of ordered.entries()) {
    const seller = sellers.find((p) => p.me.id === lot.from)
    for (const [peer, kind, amount, name] of [
      [seller, 'auctionSold', 100, buyers[i].me.name],
      [bidders[i], 'auctionOutbid', 25, lot.name],
    ]) {
      assert.equal(peer.me.auctionAlerts.length, 1)
      const [alert] = peer.me.auctionAlerts
      assert.ok(alert.id && alert.at > 0)
      assert.equal(alert.lotId, lot.id)
      assert.equal(alert.expires, lot.expires)
      assert.equal(alert.kind, kind)
      assert.equal(alert.amount, amount)
      assert.equal(alert.name, name)
      assert.equal(alert.read, false)
      assert.equal(alert.closed, true)
    }
  }
  assert.deepEqual(await request(observer), [])
  assert.deepEqual(await phase('replay', buyers, (_, i) => buy[i]), receipts)
  for (const [i, p] of buyers.entries()) {
    assert.equal(p.me.coins, 50)
    assert.equal(p.me.geneVials.length, 1)
    assert.equal(p.me.geneVials[0].from, ordered[i].from)
    assert.equal(p.me.geneVials[0].id, ordered[i].id)
    assert.deepEqual(receipts[i], { id: ordered[i].id, price: 100 })
    assert.equal(bidders[i].me.coins, 150)
    assert.equal(sellers[i].me.coins, 175)
  }
  const read = (p) => ({
    type: 'readAuction',
    id: p.me.auctionAlerts[0].id,
    through: true,
    requestId: 'read',
  })
  await phase('read', notified, read, { privateTo: notified })
  for (const p of notified) {
    assert.equal(p.me.auctionAlerts[0].read, true)
    assert.deepEqual(p.notices, [])
  }
  await phase('readReplay', notified, read)
  await phase(
    'gift',
    donors,
    (_, i) => ({ type: 'sendGene', to: recipients[i].me.id, requestId: 'gift' }),
    { privateTo: [...donors, ...recipients] },
  )
  for (const [i, p] of recipients.entries()) {
    assert.deepEqual(p.notices, [['gene']])
    assert.equal(p.me.geneVials.length, 1)
    assert.equal(p.me.geneVials[0].from, donors[i].me.id)
    assert.equal(donors[i].me.syringes, 0)
  }
}
