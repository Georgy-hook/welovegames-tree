import express from 'express'
import { createServer } from 'node:http'
import { Server } from 'socket.io'
import sharp from 'sharp'
import { createStore, check, GameError } from './store.mjs'
import { attachGames } from './games.mjs'
import { setupTwitch } from './twitch.mjs'
import { growthCard, worldDelta } from '../shared/live-tree.mjs'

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
  check(typeof data === 'string' && data.length < 176000, 'AVATAR')
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(data)
  check(match, 'AVATAR')
  const bytes = Buffer.from(match[2], 'base64')
  check(bytes.length <= 131072, 'AVATAR')
  const raster =
    (match[1] === 'jpeg' && bytes[0] === 0xff && bytes[1] === 0xd8) ||
    (match[1] === 'png' && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') ||
    (match[1] === 'webp' &&
      bytes.toString('latin1', 0, 4) === 'RIFF' &&
      bytes.toString('latin1', 8, 12) === 'WEBP')
  check(raster, 'AVATAR')
  try {
    const image = sharp(bytes, { limitInputPixels: 4096 * 4096 })
    const meta = await image.metadata()
    check(meta.format === match[1] && !(meta.pages > 1), 'AVATAR')
    return await image.rotate().resize(128, 128).webp().toBuffer()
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
} = {}) {
  const app = express()
  app.disable('x-powered-by')
  if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1)
  const server = createServer(app)
  const io = new Server(server, {
    maxHttpBufferSize: 196608,
    allowRequest: (req, done) => done(null, sameOrigin(req)),
  })
  const connected = new Map()
  // Keep profile commits in arrival order across tabs, including asynchronous photo uploads.
  const profileQueue = new Map()
  const store = createStore(dbPath, extras, (id) => connected.has(id))
  const allow = limiter()
  // A profile, presence or inventory change anywhere in this batch takes
  // precedence over sending just the fields changed by feed/share.
  const dirty = new Map()
  function mark(id, growthOnly = false) {
    dirty.set(id, growthOnly && dirty.get(id) !== false)
  }
  let worldDirty = false,
    legacyDirty = false,
    ornamentsDirty = false
  const statsRoom = 'world:stats'
  const legacy = 'world:full'
  const liveRoom = 'world:delta'
  const world = () => ({ ...store.world(), online: connected.size })
  let published = store.world().items.length
  let queued = 0,
    afterRush
  function broadcastWorld(current) {
    if (io.sockets.adapter.rooms.has(liveRoom)) {
      if (published > current.items.length) io.to(liveRoom).emit('world', current)
      else io.to(liveRoom).emit('worldDelta', worldDelta(current, published))
    }
    published = current.items.length
    queued = 0
    worldDirty = false
  }
  function sendWorld(s, current, reset = false) {
    // Socket.IO delivers these reliable packets in order. A tab can be ahead
    // of the last room broadcast when it has just joined or contributed.
    const from = Math.max(published, s.data.cursor ?? 0)
    if (!s.data.live || reset || from > current.items.length) s.emit('world', current)
    else s.emit('worldDelta', worldDelta(current, from))
    s.data.cursor = current.items.length
  }
  function publish(events, ackId) {
    let self
    for (const id of events.publicIds) mark(id, events.world)
    if (events.world) worldDirty = legacyDirty = true
    ornamentsDirty ||= events.worldItems === true
    if (events.message) io.emit('chat', events.message)
    for (const id of events.ids) {
      if (!connected.has(id)) continue
      const me = store.me(id, events)
      io.to(id).emit('state', { me })
      if (id === ackId) self = me
    }
    // The contributor can open the shared tree immediately after the ack.
    // Keep room-wide broadcasts batched even during bursts of contributions.
    if (ackId && events.worldSnapshot) {
      const current = { ...events.worldSnapshot, online: connected.size }
      // Bound the unsent suffix even when a rush fills the tree in one turn
      // of the event loop. Share one encoded packet across the whole room.
      const broadcast = current.items.length - published >= 24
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
  function maintenance(callback, interval) {
    return setInterval(() => {
      try {
        callback()
      } catch (error) {
        console.error('Maintenance failed', error.message)
      }
    }, interval)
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
  const worldTimer = setInterval(flushWorld, 160)
  const flush = maintenance(() => {
    const due = store.settle()
    if (due) publish(due)
    flushLegacy()
    if (!dirty.size) return
    const rooms = io.sockets.adapter.rooms
    const cards = Array.from(dirty.keys(), store.player)
    if (rooms.has(liveRoom)) {
      io.to(liveRoom).emit(
        'updates',
        cards.map((card) => (dirty.get(card.id) ? growthCard(card) : card)),
      )
    }
    if (rooms.has(legacy) || rooms.has(statsRoom)) io.to([legacy, statsRoom]).emit('updates', cards)
    dirty.clear()
  }, 500)
  const sweep = maintenance(() => {
    allow.prune()
    publish(store.cleanup())
    for (const s of io.sockets.sockets.values()) {
      if (!store.session(token(s.request))) s.disconnect(true)
    }
  }, 15000)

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
    let id = store.session(token(req))
    const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.ip)
    if (!local && !allow('session:' + req.ip, 120, 60, res))
      return res.status(429).json({ error: 'RATE' })
    if (!id && !local && !allow('register:' + req.ip, 20, 600, res))
      return res.status(429).json({ error: 'RATE' })
    if (!id) id = login(req, res)
    // The browser receives fresh roster and history snapshots on socket connect.
    const compact = req.query.compact === '1'
    res.json({
      me: store.me(id),
      serverTime: Date.now(),
      world: world(),
      players: compact ? [store.player(id)] : store.players(),
      chat: compact ? [] : store.chat(),
      twitchEnabled,
      catalog: store.catalog,
    })
  })
  app.post('/api/logout', (req, res) => {
    const old = token(req)
    store.logout(old)
    if (old) io.in('session:' + old).disconnectSockets(true)
    res.clearCookie(cookie, { path: '/' }).json({ ok: true })
  })
  app.get('/api/tree/:id', (req, res) => {
    const p = store.tree(req.params.id)
    if (!p) return res.status(404).json({ error: 'TARGET' })
    res.json(p)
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
  const precompressed =
    /^\/(assets\/[\w.-]+\.(?:js|css)|(?:parade|tree)\/[\w.-]+\.glb|music\/gramophone\.glb)$/
  app.get(precompressed, (req, res, next) => {
    res.vary('Accept-Encoding')
    if (req.headers.range) return next()
    const encoding = req.acceptsEncodings('br', 'gzip', 'identity')
    if (encoding !== 'br' && encoding !== 'gzip') return next()
    const name = req.params[0]
    const model = name.endsWith('.glb')
    const path = name + (encoding === 'br' ? '.br' : '.gz')
    res.sendFile(
      path,
      {
        ...(model ? publicCache : immutable),
        root: 'dist',
        headers: {
          'Content-Encoding': encoding,
          'Content-Type': model
            ? 'model/gltf-binary'
            : name.endsWith('.js')
              ? 'text/javascript; charset=utf-8'
              : 'text/css; charset=utf-8',
        },
      },
      (err) => {
        if (!err) return
        if (err.code === 'ENOENT' && !res.headersSent) return next()
        next(err)
      },
    )
  })
  app.use('/assets', express.static('dist/assets', immutable))
  app.use(
    express.static('dist', {
      ...publicCache,
      setHeaders(res, path) {
        if (path.endsWith('.html')) res.set('Cache-Control', 'no-cache')
      },
    }),
  )
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err)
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
    const id = s.data.playerId
    const sid = token(s.request)
    const wantsStats = s.handshake.auth?.worldStats === true
    s.data.live = s.handshake.auth?.liveTree === true
    s.join([id, 'session:' + sid, s.data.live ? liveRoom : wantsStats ? statsRoom : legacy])
    connected.set(id, (connected.get(id) ?? 0) + 1)
    if (connected.get(id) === 1) {
      mark(id)
      worldDirty = legacyDirty = true
    }
    // Always replace the snapshot on reconnect, including any missed shares.
    if (s.data.live || wantsStats || connected.get(id) > 1) sendWorld(s, world(), true)
    s.emit('players', store.players())
    s.emit('state', { me: store.me(id), chat: store.chat(), serverTime: Date.now() })
    s.on('disconnect', () => {
      const count = connected.get(id) - 1
      if (count) connected.set(id, count)
      else {
        connected.delete(id)
        mark(id)
        worldDirty = legacyDirty = true
      }
    })
    s.use((packet, next) => {
      if (!allow('events:' + id, 100, 2.5)) return s.disconnect(true)
      next()
    })
    if (s.data.live) s.on('syncWorld', () => sendWorld(s, world(), true))
    s.on('act', async (a, callback) => {
      const ack = typeof callback === 'function' ? callback : () => {}
      let turn
      try {
        check(a && typeof a.type === 'string')
        check(allow('actions:' + id, 30, 3), 'RATE')
        if (a.type === 'chat') check(allow('chat:' + id, 3, 6) && allow('global:chat', 60, 3), 'RATE')
        let avatar
        if (a.type === 'profile') {
          check(allow('profile:' + id, 4, 10), 'RATE')
          const previous = profileQueue.get(id)
          turn = Promise.withResolvers()
          profileQueue.set(id, turn.promise)
          if (previous) await previous
          if (a.avatar !== undefined && a.avatar !== '') avatar = await convertAvatar(a.avatar)
        }
        check(s.connected && store.session(sid) === id, 'SESSION')
        const events = store.act(id, a, avatar, publish)
        const me = publish(events, id)
        if (events.ids.has(a.target) && ['give', 'steal', 'offer', 'vote'].includes(a.type)) {
          io.to(a.target).emit('notice', a.type)
        }
        if (a.type === 'accept') {
          for (const participant of events.ids)
            if (participant !== id) io.to(participant).emit('notice', 'sold')
        }
        // State is delivered before the ack. Avoid sending the inventory twice.
        ack({
          ok: true,
          me: a.type === 'profile' || a.includeMe === true ? (me ?? store.me(id)) : undefined,
          result: events.result,
        })
      } catch (e) {
        if (!(e instanceof GameError)) console.error('Action failure', e.message)
        // A stale picker needs the winning layout before it can suggest another hook.
        if (e.message === 'TREE_FULL' || e.message === 'BRANCH_BUSY')
          s.emit('state', { me: store.me(id) })
        if (e.message === 'WORLD_FULL') sendWorld(s, world())
        ack({ ok: false, error: e instanceof GameError ? e.message : 'SERVER' })
      } finally {
        if (turn) {
          if (profileQueue.get(id) === turn.promise) profileQueue.delete(id)
          turn.resolve()
        }
      }
    })
  })
  attachGames(io, { player: store.player, reward: (id, amount) => publish(store.reward(id, amount)) })
  return {
    server,
    store,
    async close() {
      lifetime.abort()
      clearInterval(flush)
      clearInterval(worldTimer)
      clearImmediate(afterRush)
      clearInterval(sweep)
      await io.close()
      store.close()
    },
  }
}
