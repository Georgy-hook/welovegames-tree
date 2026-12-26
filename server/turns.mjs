import { check, GameError } from './store.mjs'

const room = (treeId) => 'turns:' + treeId

// One room per displayed tree. A drag sends only its final angle. A burst
// of finishes costs one compact packet per watched tree, last value wins.
export function attachTurns(io, { store, allow, signal, session }) {
  const waiting = new Map()
  let timer
  function flush() {
    timer = undefined
    for (const [treeId, changes] of waiting) {
      if (io.sockets.adapter.rooms.get(room(treeId))?.size)
        io.to(room(treeId)).emit('turn:delta', treeId, [...changes])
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
    let watching = ''
    function leave() {
      if (watching) socket.leave(room(watching))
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
      if (watching !== treeId) {
        socket.join(room(treeId))
        watching = treeId
      }
      return { ok: true, angles }
    })
    listen('turn:set', 3, (treeId, itemId, degree) => {
      check(allow('turn:set:' + id, 30, 3), 'RATE')
      check(socket.connected && session(socket) === id, 'SESSION')
      check(typeof treeId === 'string' && treeId)
      check(watching === treeId, 'TARGET')
      if (store.setTurn(id, treeId, itemId, degree)) publish(treeId, itemId, degree)
      return { ok: true }
    })
  })
  return publish
}
