import { check, GameError } from './store.mjs'
import { packTurns, turnRowsVersion } from '../shared/turn-rows.mjs'

const room = (treeId) => 'turns:' + treeId
const indexed = 'turns:world:rows'

// One room per displayed tree. A drag sends only its final angle. A burst
// of finishes costs one compact packet per watched tree, last value wins.
export function attachTurns(io, { store, allow, signal, session, published }) {
  // Only reference the common, already delivered prefix, including for
  // a direct watch receipt. Build one index per changed list, never per tab.
  let previous, positions
  function encode(rows) {
    if (!rows.length) return rows
    const items = published()
    if (items !== previous) {
      previous = items
      positions = new Map(items.map(({ id }, i) => [id, i]))
    }
    return packTurns(rows, positions)
  }
  const waiting = new Map()
  let timer
  function flush() {
    timer = undefined
    for (const [treeId, changes] of waiting) {
      const rooms = io.sockets.adapter.rooms
      const count = rooms.get(room(treeId))?.size
      if (!count || !changes.size) continue
      const rows = [...changes]
      const short = treeId === 'world' && rooms.get(indexed)?.size
      if (!short) io.to(room(treeId)).emit('turn:delta', treeId, rows)
      else {
        io.to(indexed).emit('turn:delta', treeId, encode(rows))
        if (count > short) io.to(room(treeId)).except(indexed).emit('turn:delta', treeId, rows)
      }
    }
    waiting.clear()
  }
  function publish(treeId, itemId, degree) {
    if (!io.sockets.adapter.rooms.get(room(treeId))?.size) {
      // Everyone left between two edits. A new viewer will get the latest
      // snapshot. Do not follow it with an older, still queued value.
      waiting.delete(treeId)
      return
    }
    let changes = waiting.get(treeId)
    if (!changes) {
      changes = new Map()
      waiting.set(treeId, changes)
    }
    changes.set(itemId, degree)
    timer ??= setTimeout(flush, 50)
  }
  signal.addEventListener(
    'abort',
    () => {
      clearTimeout(timer)
      waiting.clear()
    },
    { once: true },
  )

  io.on('connection', (socket) => {
    const id = socket.data.playerId
    const compact =
      !!published && socket.data.live && socket.handshake.auth?.turnRows === turnRowsVersion
    let watching = ''
    function leave() {
      if (watching) socket.leave(room(watching))
      if (watching === 'world' && compact) socket.leave(indexed)
      watching = ''
    }
    function listen(name, size, handler) {
      socket.on(name, (...args) => {
        const reply = typeof args.at(-1) === 'function' ? args.pop() : undefined
        try {
          check(args.length === size)
          const response = handler(...args)
          reply?.(response)
        } catch (e) {
          if (name === 'turn:watch' || e.message === 'SESSION') leave()
          reply?.({ ok: false, error: e instanceof GameError ? e.message : 'SERVER' })
        }
      })
    }
    listen('turn:watch', 1, (treeId) => {
      if (watching !== treeId) leave()
      if (treeId === '') return { ok: true, angles: [] }
      check(allow('turn:watch:' + id, 32, 4), 'RATE')
      check(socket.connected && session(socket) === id, 'SESSION')
      const angles = store.turnAngles(treeId)
      // No await between the snapshot, joining and the ACK. A queued
      // batch may repeat this exact value, never an intermediate rotation.
      const packed = compact && treeId === 'world'
      if (watching !== treeId) {
        socket.join(room(treeId))
        if (packed) socket.join(indexed)
        watching = treeId
      }
      return { ok: true, angles: packed ? encode(angles) : angles }
    })
    listen('turn:set', 3, (treeId, itemId, degree) => {
      check(allow('turn:set:' + id, 30, 3), 'RATE')
      check(socket.connected && session(socket) === id, 'SESSION')
      check(typeof treeId === 'string' && treeId)
      check(watching === treeId, 'TARGET')
      if (store.setTurn(id, treeId, itemId, degree)) {
        // A lone author already knows the acknowledged pose. Cancel an
        // earlier queued pose too, or it could undo the new angle later.
        if (compact && io.sockets.adapter.rooms.get(room(treeId))?.size === 1)
          waiting.get(treeId)?.delete(itemId)
        else publish(treeId, itemId, degree)
      }
      return { ok: true }
    })
  })
  return publish
}
