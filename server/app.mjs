import express from 'express'
import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { gzip } from 'node:zlib'
import { Server } from 'socket.io'
import sharp from 'sharp'
import { createStore, check, GameError } from './store.mjs'
import { isPaintUrl } from '../shared/paint.mjs'
import { AVATAR_BASE64_LENGTH, AVATAR_MAX_BYTES, AVATAR_SIDE } from '../shared/avatar.mjs'
import { attachArcadeRanks } from './arcade-ranks.mjs'
import { attachTurns } from './turns.mjs'
import { guestTree } from './guest-tree.mjs'
import { compressBurst } from './bursts.mjs'
import { burstVersion } from '../shared/bursts.mjs'
import { bagPacket, bagRowsVersion } from '../shared/bag-delta.mjs'
import { attachGames } from './games.mjs'
import { setupTwitch } from './twitch.mjs'
import {
  growthCard,
  growthRowsVersion,
  packGrowth,
  packRoster,
  rosterVersion,
  worldDelta,
  packWorldDelta,
  worldRowsVersion,
} from '../shared/live-tree.mjs'
import { loadWebpTags } from './webp-tags.mjs'

// Match every immutable copy from the HTTP snapshot. A restored database
// can preserve the ids while changing author labels, positions or wrapping.
function resumeFrom(world, itemsTag, cursor) {
  if (!cursor) return null
  const { from, height, contribution, tag } = cursor
  if (
    ![from, height, contribution].every(Number.isSafeInteger) ||
    from <= 0 ||
    from > world.items.length ||
    height <= 0 ||
    height > world.height ||
    contribution < from ||
    contribution > world.contribution ||
    typeof tag !== 'string' ||
    tag.length !== 43
  )
    return null
  const expected =
    from === world.items.length
      ? itemsTag
      : createHash('sha256')
          .update(JSON.stringify(world.items.slice(0, from)))
          .digest('base64url')
  return tag === expected ? from : null
}

const cookie = 'wlgtree'
const token = (req) => /(?:^|;\s*)wlgtree=([a-f0-9]{64})(?=;|$)/.exec(req.headers.cookie)?.[1]
function sameOrigin(req) {
  const { origin, host } = req.headers
  return (
    (!origin || origin === 'https://' + host || origin === 'http://' + host) &&
    req.headers['sec-fetch-site'] !== 'cross-site'
  )
}

async function convertAvatar(data) {
  check(
    typeof data === 'string' && data.length <= AVATAR_BASE64_LENGTH + 'data:image/webp;base64,'.length,
    'AVATAR',
  )
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(data)
  check(match, 'AVATAR')
  const bytes = Buffer.from(match[2], 'base64')
  check(bytes.length <= AVATAR_MAX_BYTES, 'AVATAR')
  const raster =
    (match[1] === 'jpeg' && bytes[0] === 0xff && bytes[1] === 0xd8) ||
    (match[1] === 'png' && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') ||
    (match[1] === 'webp' &&
      bytes.toString('latin1', 0, 4) === 'RIFF' &&
      bytes.toString('latin1', 8, 12) === 'WEBP')
  check(raster, 'AVATAR')
  try {
    // The browser has already cropped the photo. Keep oversized rasters
    // out of the decoder, even if they compress to a tiny WebP or PNG.
    const maxSide = 512
    const image = sharp(bytes, { limitInputPixels: maxSide * maxSide })
    const meta = await image.metadata()
    check(
      meta.format === match[1] && !(meta.pages > 1) && meta.width <= maxSide && meta.height <= maxSide,
      'AVATAR',
    )
    return await image.rotate().resize(AVATAR_SIDE, AVATAR_SIDE).webp().toBuffer()
  } catch {
    throw new GameError('AVATAR')
  }
}

// Token buckets are keyed by user, so opening extra tabs cannot raise action limits.
function limiter() {
  const entries = new Map()
  function allow(key, burst, seconds, response) {
    const time = Date.now()
    const old = entries.get(key)
    const left = old ? Math.min(burst, old.left + (((time - old.time) / 1000) * burst) / seconds) : burst
    if (left < 1) {
      response?.set('Retry-After', String(Math.ceil(((1 - left) * seconds) / burst)))
      return false
    }
    entries.set(key, { left: left - 1, time })
    return true
  }
  allow.prune = () => {
    for (const [key, e] of entries) if (e.time < Date.now() - 600000) entries.delete(key)
  }
  return allow
}

export function createGameServer({
  dbPath = 'data/game.sqlite',
  extras = [],
  twitch = setupTwitch,
  percent,
  now = Date.now,
  mutagenRoll,
  arcadeRandom,
  labTwitchOnly = false,
  geneAuction = true,
} = {}) {
  const app = express()
  app.disable('x-powered-by')
  if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1)
  const server = createServer(app)
  const compressAt = 32 * 1024
  const io = new Server(server, {
    maxHttpBufferSize: 196608,
    // Compress large rosters ahead of the initial state, but keep the
    // 300-player growth updates and small action replies off the zlib queue.
    perMessageDeflate: {
      threshold: compressAt,
      serverMaxWindowBits: 13,
      serverNoContextTakeover: true,
      clientNoContextTakeover: true,
      zlibDeflateOptions: { level: 1, memLevel: 6 },
    },
    allowRequest: (req, done) => done(null, sameOrigin(req)),
  })
  const connected = new Map()
  // Keep profile commits in arrival order across tabs, including asynchronous photo uploads.
  const profileQueue = new Map()
  // Separate from avatar uploads so a photo cannot block a receipt lookup.
  const paintQueue = new Map()
  const store = createStore(dbPath, extras, (id) => connected.has(id), now, percent, {
    population: () => connected.size,
    mutagenRoll,
    labTwitchOnly,
    geneAuction,
  })
  const allow = limiter()
  // Only sockets actually displaying the list wait for one invalidation.
  // Leave them unsubscribed until they explicitly fetch the list again.
  const geneReaders = new Set()
  // Preserve the richest update in a 500 ms batch. A feed must not
  // erase an earlier ornament revision, palette change or profile edit.
  const dirty = new Map()
  function mark(id, kind = 'profile') {
    if (kind === 'profile' || !dirty.has(id) || dirty.get(id) === 'growth') dirty.set(id, kind)
  }
  function updateCard(card, compact) {
    const kind = dirty.get(card.id)
    if (kind === 'profile') return card
    const row = compact && store.uniqueSeed(card) ? packGrowth(card) : growthCard(card)
    if (kind === 'decor') row.push(card.decorRevision)
    return row
  }
  let worldDirty = false,
    legacyDirty = false,
    ornamentsDirty = false
  const statsRoom = 'world:stats'
  const legacy = 'world:full'
  const liveRoom = 'world:delta'
  const rowsRoom = 'world:rows'
  const growthRoom = 'players:growth'
  const burstRoom = 'live:bursts'
  function multicast(room, event, data, ...rest) {
    const rooms = io.sockets.adapter.rooms
    const peers = rooms.get(burstRoom)?.size ?? 0
    const compact = peers >= 4 ? compressBurst(data) : data
    if (compact === data) return io.to(room).emit(event, data, ...rest)
    io.to(burstRoom).emit(event, compact, ...rest)
    if (rooms.get(room).size > peers)
      io.to(room)
        .except(burstRoom)
        .emit(event, data, ...rest)
  }
  let rosterSequence = 0
  const world = (tagged = false) => ({ ...store.worldView(tagged), online: connected.size })
  let publicItems = store.worldView().items
  let published = publicItems.length
  let queued = 0,
    afterRush
  function broadcastWorld(current) {
    if (io.sockets.adapter.rooms.has(liveRoom)) {
      if (published > current.items.length) io.to(liveRoom).emit('world', current)
      else {
        const packet = worldDelta(current, published)
        const rooms = io.sockets.adapter.rooms
        const packedCount = rooms.get(rowsRoom)?.size || 0
        const packed = packedCount ? packWorldDelta(packet) : packet
        if (packed === packet) multicast(liveRoom, 'worldDelta', packet)
        else {
          multicast(rowsRoom, 'worldDelta', packed)
          if (rooms.get(liveRoom).size > packedCount)
            io.to(liveRoom).except(rowsRoom).emit('worldDelta', packet)
        }
      }
    }
    publicItems = current.items
    published = current.items.length
    queued = 0
    worldDirty = false
  }
  function sendWorld(s, current, from = Math.max(published, s.data.cursor ?? 0)) {
    // Socket.IO delivers these reliable packets in order. A tab can be ahead
    // of the last room broadcast when it has just joined or contributed.
    if (!s.data.live || from === null || from > current.items.length) s.emit('world', current)
    else {
      const packet = worldDelta(current, from)
      s.emit('worldDelta', s.data.rows ? packWorldDelta(packet) : packet)
    }
    s.data.cursor = current.items.length
  }
  // A second tab may have joined between two changes. Keep each basis on
  // its own connection and never share private state with a spectator room.
  function sendState(s, me, initial) {
    if (s.data.bagRows !== bagRowsVersion && me.auctionAlerts) {
      const { auctionAlerts, ...legacy } = me
      me = legacy
    }
    if (!s.data.bagRows) return s.emit('state', { me, ...initial })
    const packet = initial ? { me, ...initial } : bagPacket(s.data.bag, me, s.data.bagSequence + 1)
    s.data.bagSequence = packet.bag === undefined ? 0 : s.data.bagSequence + 1
    const { id, items, friends, geneVials, geneHistory, auctionAlerts } = me
    s.data.bag = { id, items, friends, geneVials, geneHistory, auctionAlerts }
    s.emit('state', packet)
  }
  function announceState(id, me) {
    for (const sid of io.sockets.adapter.rooms.get(id) ?? []) {
      const s = io.sockets.sockets.get(sid)
      if (s?.data.playerId === id) sendState(s, me)
    }
  }
  function publish(events, ackId) {
    // HTTP-only visits need no pending roster. A returning socket always
    // receives a fresh snapshot, including changes settled while offline.
    if (!connected.size) return
    let self
    // Ornament positions are private to each tree view, not part of the roster.
    // Send the new revision so visitors refresh without resending every pin.
    for (const id of events.publicIds) {
      if (events.ornamentChanged === id) mark(id, 'decor')
      else if (events.world || events.decor.has(id)) mark(id, 'growth')
      else mark(id)
    }
    if (events.turn) publishTurn(...events.turn)
    if (events.world) worldDirty = legacyDirty = true
    ornamentsDirty ||= events.worldItems === true
    // Give every transport the same lead time, even if a last-second
    // action settled the ballot just before the periodic world flush.
    if (events.labClosed) flushWorld(true)
    if (events.message) io.emit('chat', events.message)
    if (events.geneSentTo) io.to(events.geneSentTo).emit('notice', 'gene')
    // Modern tabs get the durable event in their own state, including on reconnect.
    for (const { to, kind, amount } of events.geneNotices ?? []) {
      for (const sid of io.sockets.adapter.rooms.get(to) ?? []) {
        const s = io.sockets.sockets.get(sid)
        if (s?.data.playerId === to && s.data.bagRows !== bagRowsVersion) s.emit('notice', kind, amount)
      }
    }
    if (events.auction && geneReaders.size) {
      for (const reader of geneReaders) reader.emit('gene:changed')
      geneReaders.clear()
    }
    for (const id of events.labRefunds ?? []) io.to(id).emit('notice', 'labRefund')
    for (const id of events.ids) {
      if (!connected.has(id)) continue
      const me = store.me(id, events)
      announceState(id, me)
      if (id === ackId) self = me
    }
    // The contributor can open the shared tree immediately after the ack.
    // Keep room-wide broadcasts batched even during bursts of contributions.
    if (ackId && events.worldView) {
      const current = { ...events.worldView, online: connected.size }
      // Bound the unsent suffix even when a rush fills the tree in one turn
      // of the event loop. Share one encoded packet across the whole room.
      // In a crowded room two closely spaced batches can land between
      // paints. Avoid rebuilding every spectator's tree twice. The 160 ms
      // timer and the contributor's immediate reply stay the same.
      const broadcast = current.items.length - published >= (current.online >= 160 ? 48 : 24)
      if (broadcast) broadcastWorld(current)
      // The timer can fire halfway through a large input queue. Flush its
      // tail as soon as the poll phase ends instead of adding another tick.
      else if (++queued >= 16 && !afterRush) {
        afterRush = setImmediate(() => {
          afterRush = undefined
          flushWorld(true)
        })
      }
      for (const socketId of io.sockets.adapter.rooms.get(ackId) ?? []) {
        const socket = io.sockets.sockets.get(socketId)
        if (!broadcast || !socket.data.live) sendWorld(socket, current)
      }
    }
    return self
  }
  // A transient SQLite write failure must not terminate all games from a timer callback.
  function maintain(callback) {
    try {
      callback()
      return true
    } catch (error) {
      console.error('Maintenance failed', error.message)
      return false
    }
  }
  // Keep the old 500 ms interval for clients needing full snapshots, but let
  // them catch up with the current room as soon as a large burst drains.
  function flushLegacy(snapshot) {
    if (!legacyDirty) return
    const rooms = io.sockets.adapter.rooms
    if (rooms.has(legacy) || rooms.has(statsRoom)) {
      const current = snapshot ?? world()
      if (rooms.has(legacy)) io.to(legacy).emit('world', current)
      if (rooms.has(statsRoom)) {
        if (ornamentsDirty) io.to(statsRoom).emit('world', current)
        else {
          const { items, ...stats } = current
          io.to(statsRoom).emit('worldStats', stats)
        }
      }
    }
    legacyDirty = ornamentsDirty = false
  }
  function flushWorld(rush = false) {
    try {
      const current = worldDirty ? world() : null
      if (current) broadcastWorld(current)
      if (rush) flushLegacy(current)
    } catch (error) {
      console.error('World update failed', error.message)
    }
  }
  function settleDeadlines() {
    const due = store.settle()
    if (due) publish(due)
  }
  function flushUpdates() {
    settleDeadlines()
    flushLegacy()
    if (!dirty.size) return
    const rooms = io.sockets.adapter.rooms
    const cards = Array.from(dirty.keys(), store.player)
    const compact = rooms.get(growthRoom)?.size ?? 0
    if (compact) {
      const changes = cards.map((card) => updateCard(card, true))
      multicast(growthRoom, 'updates', changes, ++rosterSequence)
    }
    if (rooms.get(liveRoom)?.size > compact) {
      io.to(liveRoom)
        .except(growthRoom)
        .emit(
          'updates',
          cards.map((card) => updateCard(card, false)),
        )
    }
    if (rooms.has(legacy) || rooms.has(statsRoom)) io.to([legacy, statsRoom]).emit('updates', cards)
    dirty.clear()
  }
  const idleSweepMs = 5 * 60_000
  let sweepBy = Date.now() + idleSweepMs
  function sweep() {
    allow.prune()
    if (store.cleanupDue()) publish(store.cleanup())
    sweepBy = Date.now() + idleSweepMs
  }
  function checkSessions() {
    sweep()
    for (const s of io.sockets.sockets.values()) {
      if (!store.session(token(s.request))) s.disconnect(true)
    }
  }
  let worldTimer, flushTimer, sweepTimer, idleTimer
  // No polling for world or roster changes in an empty room. Sleep until
  // the next auction, vote or gift deadline. Retain the original sweep
  // budget across short visits so repeated reconnects cannot defer pruning.
  function scheduleIdle(minDelay = 1) {
    const wait = Math.min(idleSweepMs, sweepBy - Date.now(), store.nextDeadline() - now())
    idleTimer = setTimeout(idleMaintenance, Math.max(minDelay, wait))
  }
  function idleMaintenance() {
    if (connected.size || lifetime.signal.aborted) return
    scheduleIdle(maintain(sweep) ? 1 : 500)
  }
  function startRoom() {
    clearTimeout(idleTimer)
    maintain(Date.now() >= sweepBy ? sweep : settleDeadlines)
    worldTimer = setInterval(flushWorld, 160)
    flushTimer = setInterval(maintain, 500, flushUpdates)
    sweepTimer = setInterval(maintain, 15000, checkSessions)
  }
  function stopRoom() {
    clearInterval(worldTimer)
    clearInterval(flushTimer)
    clearInterval(sweepTimer)
    clearImmediate(afterRush)
    afterRush = undefined
    queued = 0
    dirty.clear()
    worldDirty = legacyDirty = ornamentsDirty = false
  }

  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff')
    res.set('Referrer-Policy', 'strict-origin-when-cross-origin')
    next()
  })
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (req.method !== 'GET' && !sameOrigin(req)) return res.status(403).json({ error: 'SESSION' })
    next()
  })
  function login(req, res, identity) {
    const old = token(req)
    const events = store.login(old, identity)
    if (old) io.in('session:' + old).disconnectSockets(true)
    publish(events)
    res.cookie(cookie, events.result.token, {
      httpOnly: true,
      secure: req.secure,
      sameSite: 'lax',
      path: '/',
      maxAge: 30 * 86400000,
    })
    return events.result.id
  }
  const lifetime = new AbortController()
  scheduleIdle()
  const twitchEnabled = twitch(app, {
    login,
    signal: lifetime.signal,
    sessionId: (req) => store.session(token(req)) ?? null,
    hasTwitchSession: store.hasTwitchSession,
    logoutTwitch(twitchId) {
      const id = store.logoutTwitch(twitchId)
      if (id) io.in(id).disconnectSockets(true)
    },
  })
  app.post('/api/session', (req, res) => {
    res.vary('Accept-Encoding')
    const encoding = req.acceptsEncodings('gzip', 'identity')
    if (!encoding) return res.status(406).end()
    let id = store.session(token(req))
    const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.ip)
    if (!local && !allow('session:' + req.ip, 120, 60, res))
      return res.status(429).json({ error: 'RATE' })
    if (!id && !local && !allow('register:' + req.ip, 20, 600, res))
      return res.status(429).json({ error: 'RATE' })
    if (!connected.size) maintain(settleDeadlines)
    if (!id) id = login(req, res)
    // The browser receives fresh roster and history snapshots on socket connect.
    const compact = req.query.compact === '1'
    const { itemsTag, ...snapshot } = world(compact)
    const { items, height, contribution } = snapshot
    const snapshotJson = JSON.stringify({
      me: store.me(id),
      serverTime: now(),
      world: snapshot,
      worldCursor: itemsTag ? { from: items.length, height, contribution, tag: itemsTag } : undefined,
      players: compact ? [store.player(id)] : store.players(),
      chat: compact ? [] : store.chat(),
      twitchEnabled,
      catalog: store.catalog,
    })
    // This first response includes the entire shared tree even on a compact
    // login. Compress it off the event loop, leaving tiny responses alone.
    res.type('application/json')
    if (encoding === 'identity') return res.send(snapshotJson)
    const allowPlain = req.acceptsEncodings('identity')
    const size = Buffer.byteLength(snapshotJson)
    if (allowPlain && size < 8192) return res.send(snapshotJson)
    gzip(snapshotJson, { level: 2 }, (error, compressed) => {
      if (res.destroyed) return
      if (allowPlain && (error || compressed.length >= size)) return res.send(snapshotJson)
      if (error) return res.status(500).end()
      res.set('Content-Encoding', 'gzip').send(compressed)
    })
  })
  app.post('/api/logout', (req, res) => {
    const old = token(req)
    store.logout(old)
    if (old) io.in('session:' + old).disconnectSockets(true)
    res.clearCookie(cookie, { path: '/' }).json({ ok: true })
  })
  app.get('/api/tree/:id', guestTree(store))
  app.get(/^\/api\/paint\//, (req, res) => {
    if (!isPaintUrl(req.path)) return res.sendStatus(404)
    const id = req.path.slice('/api/paint/'.length, -'.webp'.length)
    // A UUID always names the same WebP. Revalidate it to retire sold
    // designs without reading the full BLOB on a conditional cache hit.
    res.set('ETag', '"' + id + '"')
    const fresh = req.fresh
    const bytes = fresh ? undefined : store.painting(id)
    if (fresh ? !store.hasPainting(id) : !bytes) {
      res.removeHeader('ETag')
      return res.status(404).end()
    }
    res.set('Cache-Control', 'public, no-cache, must-revalidate')
    if (fresh) return res.status(304).end()
    res.type('image/webp').send(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength))
  })
  app.get('/api/avatar/:id', (req, res) => {
    const id = req.params.id
    if (store.player(id)?.style.portrait && store.session(token(req)) !== id) return res.sendStatus(404)
    const bytes = store.avatar(id)
    if (!bytes) return res.sendStatus(404)
    res.type('image/webp').send(Buffer.from(bytes))
  })
  app.get('/healthz', (req, res) => res.json({ ok: true }))
  const immutable = { immutable: true, maxAge: '1y' }
  const publicCache = { maxAge: '15m' }
  // GLB URLs survive releases. Express's default mtime ETag changes on every
  // rebuild. Hash each wire representation once, sharing concurrent first hits.
  const modelTags = new Map()
  async function modelTag(name) {
    const path = 'dist/' + name
    const { ino, size, mtimeMs, ctimeMs } = await stat(path)
    const version = [ino, size, mtimeMs, ctimeMs].join(':')
    const cached = modelTags.get(name)
    if (cached?.version === version) return cached.tag
    const tag = readFile(path).then(
      (bytes) => '"' + createHash('sha256').update(bytes).digest('base64url') + '"',
    )
    modelTags.set(name, { version, tag })
    try {
      return await tag
    } catch (error) {
      if (modelTags.get(name)?.tag === tag) modelTags.delete(name)
      throw error
    }
  }
  const precompressed =
    /^\/((?:index|broadcast)\.html|assets\/[\w.-]+\.(?:js|css)|(?:parade|tree|valley)\/[\w.-]+\.glb|music\/gramophone(?:\.meshopt)?\.glb)?$/
  app.get(precompressed, (req, res, next) => {
    res.vary('Accept-Encoding')
    const name = req.params[0] || 'index.html'
    const html = name === 'index.html' || name === 'broadcast.html'
    const model = name.endsWith('.glb')
    const type = html
      ? 'text/html; charset=utf-8'
      : model
        ? 'model/gltf-binary'
        : name.endsWith('.js')
          ? 'text/javascript; charset=utf-8'
          : 'text/css; charset=utf-8'
    // Browsers often list gzip first without assigning it higher priority.
    // Leave explicit quality weights and exclusions to Express.
    const accept = req.headers['accept-encoding'] ?? ''
    const preferBr = !accept.includes(';') && /(?:^|,)\s*br\s*(?:,|$)/i.test(accept)
    async function send(available) {
      const encoding =
        preferBr && available.includes('br') ? 'br' : req.acceptsEncodings(...available, 'identity')
      if (!encoding) return res.status(406).set('Cache-Control', 'no-store').end()
      const identity = encoding === 'identity'
      const path = name + (identity ? '' : encoding === 'br' ? '.br' : '.gz')
      function failed(err) {
        // A viewer can skip a scene while its compressed model is streaming.
        // Only ignore cancellation after the client has closed the connection.
        if (err.code === 'ECONNABORTED' && (res.destroyed || req.socket.destroyed)) return
        if (err.code === 'ENOENT' && !res.headersSent) {
          if (identity) return next()
          return send(available.filter((item) => item !== encoding)).catch(next)
        }
        next(err)
      }
      if (model) {
        try {
          res.set('ETag', await modelTag(path))
        } catch (err) {
          return failed(err)
        }
      }
      if (identity) return next()
      res.sendFile(
        path,
        {
          ...(html ? { cacheControl: false } : model ? publicCache : immutable),
          root: 'dist',
          headers: {
            ...(html && { 'Cache-Control': 'no-cache' }),
            'Content-Encoding': encoding,
            'Content-Type': type,
          },
        },
        (err) => {
          if (err) failed(err)
        },
      )
    }
    return send(req.headers.range ? [] : ['br', 'gzip'])
  })
  app.use('/assets', express.static('dist/assets', immutable))
  const webpTag = loadWebpTags('dist')
  app.use(
    express.static('dist', {
      ...publicCache,
      setHeaders(res, path, info) {
        if (path.endsWith('.html')) res.set('Cache-Control', 'no-cache')
        if (path.endsWith('.webp')) {
          const tag = webpTag(path, info)
          if (tag) res.set('ETag', tag)
        }
      },
    }),
  )
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err)
    // send forwards failed preconditions with the selected file's headers.
    // The error has no encoded body and must not replace the cached model.
    if (err.statusCode === 412 && res.hasHeader('ETag')) {
      res.removeHeader('Content-Encoding')
      res.removeHeader('Content-Type')
      return res.status(412).set('Cache-Control', 'no-store').end()
    }
    // express.static forwards unsatisfiable ranges after setting Content-Range.
    if (err.statusCode === 416 && res.hasHeader('Content-Range'))
      return res.status(416).set('Cache-Control', 'no-store').end()
    console.error('HTTP failure', err.message)
    res.status(500).json({ error: 'SERVER' })
  })

  io.use((socket, next) => {
    const id = store.session(token(socket.request))
    // A sleeping tab can reconnect after another tab has switched accounts.
    const expected = socket.handshake.auth?.playerId
    if (!id || (expected !== undefined && expected !== id)) return next(new Error('SESSION'))
    if ((connected.get(id) ?? 0) >= 8) return next(new Error('LIMIT'))
    socket.data.playerId = id
    next()
  })
  io.on('connection', (s) => {
    if (!connected.size) startRoom()
    const id = s.data.playerId
    const sid = token(s.request)
    const wantsStats = s.handshake.auth?.worldStats === true
    s.data.live = s.handshake.auth?.liveTree === true
    s.join([id, 'session:' + sid, s.data.live ? liveRoom : wantsStats ? statsRoom : legacy])
    s.data.rows = s.data.live && s.handshake.auth?.worldRows === worldRowsVersion
    if (s.data.rows) s.join(rowsRoom)
    connected.set(id, (connected.get(id) ?? 0) + 1)
    if (connected.get(id) === 1) {
      mark(id)
      worldDirty = legacyDirty = true
    }
    if (s.data.live || wantsStats || connected.get(id) > 1) {
      const cursor = s.data.live && s.handshake.auth?.worldCursor
      const { itemsTag, ...current } = world(!!cursor)
      // The first listener catches up directly. Never advance the room past
      // an unsent share while any earlier listener is still connected.
      if (s.data.live && io.sockets.adapter.rooms.get(liveRoom)?.size === 1) {
        publicItems = current.items
        published = current.items.length
        queued = 0
        worldDirty = false
      }
      sendWorld(s, current, resumeFrom(current, itemsTag, cursor))
    }
    let players = store.players()
    const compactGrowth = s.data.live && s.handshake.auth?.growthRows === growthRowsVersion
    if (s.data.live && s.handshake.auth?.roster === rosterVersion && players.length >= 200) {
      const rows = packRoster(players)
      const { transport } = s.conn
      const deflate =
        transport.name === 'websocket' &&
        transport.socket?.extensions?.split(',').includes('permessage-deflate')
      // Avoid dropping below the threshold when WebSocket compression is active.
      // Include both protocol prefixes ("42") in the UTF-8 byte count.
      if (
        rows !== players &&
        (!deflate ||
          2 +
            Buffer.byteLength(
              JSON.stringify(compactGrowth ? ['players', rows, rosterSequence] : ['players', rows]),
            ) >=
            compressAt)
      )
        players = rows
    }
    if (compactGrowth) {
      s.join(growthRoom)
      // Only a member of both parent rooms can receive either batch.
      if (s.data.rows && s.handshake.auth?.bursts === burstVersion) s.join(burstRoom)
      s.emit('players', players, rosterSequence)
      s.on('syncPlayers', () => {
        if (!allow('roster:' + id, 8, 10)) return s.disconnect(true)
        s.emit('players', store.players(), rosterSequence)
      })
    } else s.emit('players', players)
    const bagRows = s.handshake.auth?.bagRows
    s.data.bagRows = bagRows === bagRowsVersion || bagRows === 2 ? bagRows : 0
    // A restart can enable or disable OAuth. Refresh the profile with
    // the existing handshake, including for tabs open before the restart.
    sendState(s, store.me(id), { chat: store.chat(), serverTime: now(), twitchEnabled })
    if (s.data.bagRows)
      s.on('syncBag', () => {
        if (!allow('syncBag:' + id, 8, 10) || store.session(sid) !== id) return s.disconnect(true)
        sendState(s, store.me(id), {})
      })
    s.on('disconnect', () => {
      geneReaders.delete(s)
      const count = connected.get(id) - 1
      if (count) connected.set(id, count)
      else {
        connected.delete(id)
        if (!connected.size) {
          stopRoom()
          if (!lifetime.signal.aborted) scheduleIdle()
          return
        }
        mark(id)
        worldDirty = legacyDirty = true
      }
    })
    s.use((packet, next) => {
      if (!allow('events:' + id, 100, 2.5)) return s.disconnect(true)
      next()
    })
    if (s.data.live) {
      s.on('syncWorld', () => sendWorld(s, world(), null))
      // One clock sample per vote, one retry on a slow reply. No polling, database
      // access or room-wide replies.
      s.on('lab:clock', (reply) => {
        if (typeof reply === 'function' && allow('labClock:' + id, 8, 10)) reply(now())
      })
    }
    s.on('gene:leave', () => geneReaders.delete(s))
    s.on('gene:lots', (reply) => {
      if (typeof reply !== 'function') return
      try {
        check(geneAuction, 'AUCTION_DISABLED')
        check(allow('gene:lots:' + id, 6, 10) && allow('global:gene:lots', 600, 60), 'RATE')
        check(s.connected && store.session(sid) === id, 'SESSION')
        const due = store.settle()
        if (due) publish(due)
        const lots = store.auction()
        geneReaders.add(s)
        reply({ ok: true, lots, now: now() })
      } catch (e) {
        reply({ ok: false, error: e instanceof GameError ? e.message : 'SERVER' })
      }
    })
    // Only the account owning a receipt can recover it. The original socket
    // may have lost its ACK after commit, even if its sibling is already here.
    s.on('paint:receipt', async (requestId, reply) => {
      if (typeof requestId === 'function') return requestId({ ok: false, error: 'INVALID' })
      if (typeof reply !== 'function') return
      try {
        check(allow('paint:receipt:' + id, 12, 10), 'RATE')
        const pending = paintQueue.get(id)
        if (pending) await pending
        check(s.connected && store.session(sid) === id, 'SESSION')
        reply({ ok: true, result: store.paintReceipt(id, requestId) })
      } catch (e) {
        reply({ ok: false, error: e instanceof GameError ? e.message : 'SERVER' })
      }
    })
    s.on('act', async (a, callback) => {
      const ack = typeof callback === 'function' ? callback : () => {}
      let turn, queue
      try {
        check(a && typeof a.type === 'string')
        check(allow('actions:' + id, 30, 3), 'RATE')
        if (a.type === 'chat') check(allow('chat:' + id, 3, 6) && allow('global:chat', 60, 3), 'RATE')
        let upload
        if (a.type === 'profile' || a.type === 'paint') {
          const painting = a.type === 'paint'
          check(allow(a.type + ':' + id, painting ? 6 : 4, 10), 'RATE')
          queue = painting ? paintQueue : profileQueue
          const previous = queue.get(id)
          turn = Promise.withResolvers()
          queue.set(id, turn.promise)
          if (previous) await previous
          check(s.connected, 'SESSION')
          if (painting) upload = await store.preparePaint(id, a)
          else if (a.avatar !== undefined && a.avatar !== '') upload = await convertAvatar(a.avatar)
        }
        check(s.connected && store.session(sid) === id, 'SESSION')
        const events = store.act(id, a, upload, publish)
        const me = publish(events, id)
        if (events.ids.has(a.target) && ['give', 'steal', 'vote'].includes(a.type)) {
          io.to(a.target).emit('notice', a.type)
        }
        // State is delivered before the ack. Avoid sending the inventory twice.
        ack({
          ok: true,
          me: a.type === 'profile' || a.includeMe === true ? (me ?? store.me(id)) : undefined,
          result: events.result,
        })
      } catch (e) {
        if (!(e instanceof GameError)) console.error('Action failure', e.message)
        // Refresh stale pickers when another tab used the last upload or changed the tree.
        if (
          e.message === 'AVATAR_LIMIT' ||
          e.message === 'TREE_FULL' ||
          e.message === 'BRANCH_BUSY' ||
          e.message.startsWith('GRAFT_')
        )
          sendState(s, store.me(id), {})
        if (e.message === 'WORLD_FULL' || e.message.startsWith('LAB_')) sendWorld(s, world())
        ack({ ok: false, error: e instanceof GameError ? e.message : 'SERVER' })
      } finally {
        if (turn) {
          if (queue.get(id) === turn.promise) queue.delete(id)
          turn.resolve()
        }
      }
    })
  })
  const publishTurn = attachTurns(io, {
    store,
    published: () => publicItems,
    allow,
    signal: lifetime.signal,
    session: (socket) => store.session(token(socket.request)),
  })
  const announceRecord = attachArcadeRanks(io, { store, allow, signal: lifetime.signal })
  attachGames(io, {
    arcadeRandom,
    player: store.player,
    restorePayments: store.restorePayments,
    settle(id, coins, mark, payments) {
      const events = store.settleGame(id, coins, mark, payments)
      // The write is committed. A failed profile read must not turn it into
      // an unpaid round or let this payment bypass the rolling limit.
      try {
        if (events.result?.better) announceRecord(mark)
        publish(events)
      } catch (error) {
        console.error('Game profile refresh failed', error.message)
        setImmediate(() => {
          if (lifetime.signal.aborted || !connected.has(id)) return
          try {
            announceState(id, store.me(id))
          } catch (retry) {
            console.error('Game profile retry failed', retry.message)
          }
        })
      }
      return events.result
    },
  })
  return {
    server,
    store,
    async close() {
      lifetime.abort()
      clearTimeout(idleTimer)
      stopRoom()
      await io.close()
      store.close()
    },
  }
}
