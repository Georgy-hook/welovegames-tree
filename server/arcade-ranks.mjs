import { kinds } from '../shared/arcade.mjs'

const limit = 10
const board = () => ({ entries: new Map(), sorted: null, revision: 0 })
const row = ({ id, rank, value }) => ({ id, rank, value })

function improve(table, kind, id, value) {
  if (!Number.isSafeInteger(value) || value <= 0) return
  const higher = kind === 'catch' || kind === 'snow'
  const previous = table.entries.get(id)
  if (previous && (higher ? value <= previous.value : value >= previous.value)) return

  // Keep the raw personal best, but tie times exactly as recordLabel displays them.
  const key = higher ? -value : kind === 'match' ? value : Number((value / 1000).toFixed(2))
  table.entries.set(id, { id, value, key, index: 0, rank: 0 })
  table.sorted = null
  table.revision++
}

// All viewers share one ordering, built only when that tab is opened after a change.
function order(table) {
  const sorted = Array.from(table.entries.values())
  sorted.sort((a, b) => a.key - b.key || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  let rank = 0
  for (const [index, entry] of sorted.entries()) {
    if (!index || entry.key !== sorted[index - 1].key) rank = index + 1
    entry.index = index
    entry.rank = rank
  }
  table.sorted = sorted
}

export function createArcadeRanks() {
  const games = new Map(kinds.map((kind) => [kind, { normal: board(), medal: board() }]))

  function update(id, records) {
    if (!records) return
    for (const kind of kinds) {
      const scores = records[kind]
      if (!scores) continue
      const game = games.get(kind)
      improve(game.normal, kind, id, scores.normal)
      improve(game.medal, kind, id, scores.medal)
    }
  }

  function page(kind, medal, viewerId, offset = 0) {
    const game = games.get(kind)
    if (!game || typeof medal !== 'boolean') throw new RangeError('Invalid arcade board')
    const table = medal ? game.medal : game.normal
    if (!table.sorted) order(table)
    const total = table.sorted.length
    const viewer = table.entries.get(viewerId)
    const mine = viewer ? { ...row(viewer), index: viewer.index } : null
    if (offset === 'me') offset = mine?.index ?? 0
    if (!Number.isFinite(offset)) offset = 0
    const index = Math.max(0, Math.min(offset, total - 1))
    offset = Math.floor(index / limit) * limit
    const rows = table.sorted.slice(offset, offset + limit).map(row)
    return { rows, mine, total, offset, limit, revision: table.revision }
  }

  return { seed: update, update, page }
}

// A viewer follows one tab at a time. Names, portraits and badges already
// arrive in the live directory, so no profile fields are sent here.
export function attachArcadeRanks(io, { store, allow, signal }) {
  const timers = new Map()
  const topic = (kind, medal) => 'game:ranks:' + kind + ':' + Number(medal)
  io.on('connection', (socket) => {
    const id = socket.data.playerId
    let current
    function unsubscribe() {
      if (current) socket.leave(current)
      current = undefined
    }
    socket.on('game:ranks:leave', unsubscribe)
    socket.on('game:ranks', (kind, medal, offset, reply) => {
      if (typeof reply !== 'function') return
      if (!allow('arcade-ranks:' + id, 24, 4)) return reply({ error: 'RATE' })
      if (
        !kinds.includes(kind) ||
        typeof medal !== 'boolean' ||
        (offset !== 'me' && (!Number.isSafeInteger(offset) || offset < 0))
      )
        return reply({ error: 'INVALID' })
      const room = topic(kind, medal)
      if (current !== room) {
        unsubscribe()
        current = room
        socket.join(room)
      }
      reply(store.arcadePage(kind, medal, id, offset))
    })
  })

  signal.addEventListener(
    'abort',
    () => {
      for (const timer of timers.values()) clearTimeout(timer)
      timers.clear()
    },
    { once: true },
  )

  // Coalesce a burst of records into one invalidation, even for viewers
  // on different pages of the same board. No timer for unobserved games.
  return function changed({ kind, medal }) {
    const room = topic(kind, medal)
    if (!io.sockets.adapter.rooms.has(room) || timers.has(room)) return
    const timer = setTimeout(() => {
      timers.delete(room)
      io.to(room).emit('game:ranks:changed', kind, medal)
    }, 750)
    timers.set(room, timer.unref())
  }
}
