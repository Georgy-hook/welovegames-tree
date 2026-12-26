import { readTurn } from '../../shared/turn-rows.mjs'
import { indexedItems } from './turnIndex.js'

// A socket has one watched tree. React can mount the next view before the
// previous view's cleanup. Flush its last key press before joining the new room.
const owners = new WeakMap()
const spacing = 140
const timeout = 5000

function degrees(value) {
  const turn = value % 360
  return turn < 0 ? (360 + turn) % 360 : turn || 0
}

export function turnSession(socket, treeId, { change, failed }) {
  const saved = new Map()
  const previews = new Map()
  const writes = new Map()
  const visible = new Map()
  let disposed = false
  let ready = false
  let watchError
  let missing = false
  let revision = 0
  let retry

  function angle(id) {
    return visible.get(id) ?? 0
  }

  // A local drag hides, but never discards, another tab's changes. Keep
  // angles even for IDs whose world/visitor snapshot is still in transit.
  function publish(ids, snapshot = false) {
    const batch = []
    for (const id of ids) {
      const value = previews.get(id) ?? writes.get(id)?.target ?? saved.get(id) ?? 0
      if (value === angle(id)) continue
      if (value) visible.set(id, value)
      else visible.delete(id)
      batch.push([id, value])
    }
    if (batch.length) change(batch, snapshot)
  }

  function receive(rows, snapshot = false) {
    const dirty = new Set(snapshot ? saved.keys() : [])
    if (snapshot) saved.clear()
    const items = treeId === 'world' ? indexedItems(socket) : null
    for (const row of rows) {
      const pair = readTurn(row, items)
      if (!pair) {
        // A missing world prefix is already being recovered by listenWorld.
        // Re-read the angles after its authoritative snapshot, not per item.
        if (treeId === 'world' && Number.isSafeInteger(row) && row >= 0) missing = true
        continue
      }
      const [id, value] = pair
      if (!id || typeof id !== 'string' || !Number.isInteger(value) || value < 0 || value > 359) continue
      if (value) saved.set(id, value)
      else saved.delete(id)
      dirty.add(id)
    }
    publish(dirty, snapshot)
  }

  function delta(tree, rows) {
    if (ready && tree === treeId && Array.isArray(rows)) receive(rows)
  }

  // The transport can notice an expired ping inside emit(), before disconnect.
  // Never replay a buffered watch or turn under the next socket's identity.
  function send(name, ...args) {
    const before = socket.sendBuffer?.length
    socket.timeout(timeout).emit(name, ...args)
    if (socket.sendBuffer?.[before]?.data?.[0] === name) socket.sendBuffer.splice(before, 1)
  }

  function reset(error) {
    const dirty = new Set([...previews.keys(), ...writes.keys()])
    const pending = [...writes.values()].some((row) => row.target != null)
    for (const row of writes.values()) clearTimeout(row.timer)
    writes.clear()
    previews.clear()
    publish(dirty)
    if (pending) failed(error)
  }

  function disconnect() {
    ready = false
    revision++
    clearTimeout(retry)
    reset('OFFLINE')
  }

  function restored() {
    if (missing && ready) watch()
  }

  function watch() {
    if (disposed || !socket?.connected) return
    missing = false
    ready = false
    watchError = undefined
    const token = ++revision
    clearTimeout(retry)
    send('turn:watch', treeId, (error, res) => {
      if (disposed || token !== revision) return
      if (error || !res?.ok || !Array.isArray(res.angles)) {
        const code = res?.error || 'SERVER'
        watchError = code
        if (code === 'RATE' || code === 'SERVER')
          retry = setTimeout(watch, code === 'RATE' ? 4100 : 1500)
        reset(code)
        return
      }
      ready = true
      receive(res.angles, true)
      for (const [id, row] of writes) pump(id, row)
    })
  }

  // Normally only one write is in flight. Before giving or sharing an
  // item, flush its final angle first, even if a previous ACK is pending.
  function flush(id) {
    const row = writes.get(id)
    if (!socket?.connected || row?.target == null || row.target === row.sending) return
    clearTimeout(row.timer)
    pump(id, row, true)
  }

  function pump(id, row, force = false) {
    if (disposed || (!force && (row.timer != null || row.sending != null || !ready))) return
    const value = row.target
    if (value == null || (ready && row.sending == null && value === (saved.get(id) ?? 0))) {
      writes.delete(id)
      return
    }
    const sequence = ++row.sequence
    row.sending = value
    row.timer = setTimeout(() => {
      row.timer = null
      pump(id, row)
    }, spacing)
    send('turn:set', treeId, id, value, (error, res) => {
      if (writes.get(id) !== row || sequence <= row.settled) return
      row.settled = sequence
      if (!error && res?.ok) {
        if (value) saved.set(id, value)
        else saved.delete(id)
      }
      // A superseded ACK can advance the rollback point, never the display.
      if (sequence !== row.sequence) return
      row.sending = null
      const current = row.target === value
      if (current) row.target = null
      publish([id])
      // A timeout cannot tell us whether the server saved the change.
      if (error && ready) watch()
      else pump(id, row)
      if (current && !res?.ok) failed(res?.error || 'SERVER')
    })
  }

  function preview(id, value) {
    if (disposed || !id || !Number.isFinite(value)) return
    previews.set(id, degrees(value))
    publish([id])
  }

  function cancel(id) {
    if (previews.delete(id)) publish([id])
  }

  function commit(id, value) {
    if (disposed || !id) return
    if (!socket?.connected || watchError || !Number.isFinite(value)) {
      cancel(id)
      failed(!socket?.connected ? 'OFFLINE' : watchError || 'INVALID')
      return
    }
    previews.delete(id)
    const row = writes.get(id) || { sequence: 0, settled: 0 }
    row.target = degrees(Math.round(value))
    writes.set(id, row)
    publish([id])
    pump(id, row)
  }

  // A placement receipt is already authoritative. Reuse its original
  // bag angle locally before the next 50 ms multiplayer batch arrives.
  function placed(id, value) {
    if (!disposed && id && value && !saved.has(id)) {
      saved.set(id, value)
      publish([id], true)
    }
  }

  function close(unwatch = true) {
    if (disposed) return
    disposed = true
    ready = false
    clearTimeout(retry)
    socket?.off('connect', watch)
    socket?.off('disconnect', disconnect)
    socket?.off('turn:delta', delta)
    if (treeId === 'world') socket?.off('world', restored)
    for (const [id, row] of writes) {
      clearTimeout(row.timer)
      if (socket?.connected && row.target != null && row.target !== row.sending)
        send('turn:set', treeId, id, row.target)
    }
    if (owners.get(socket) === close) {
      owners.delete(socket)
      if (unwatch && socket.connected) send('turn:watch', '')
    }
    writes.clear()
    saved.clear()
    previews.clear()
    visible.clear()
  }

  if (socket) {
    owners.get(socket)?.(false)
    owners.set(socket, close)
    socket.on('connect', watch)
    socket.on('disconnect', disconnect)
    socket.on('turn:delta', delta)
    if (treeId === 'world') socket.on('world', restored)
    watch()
  }
  return { angle, preview, commit, cancel, flush, placed, dispose: () => close() }
}
