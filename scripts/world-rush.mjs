import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { finishes, shapes } from '../shared/baubles.mjs'
import { treeLimit } from '../shared/ornaments.mjs'

const now = () => performance.now()
async function until(ready, description) {
  const end = now() + 5000
  while (!ready()) {
    if (now() > end) throw Error(description + ' timed out')
    await sleep(10)
  }
}

// Every command uses a real session, socket, transaction and acknowledgement.
// Only the isolated child created by load.mjs can be targeted.
export async function worldRush({ url, clients, stats }) {
  if (process.argv.includes('--gestures') && !process.argv.includes('--busy-phone'))
    throw Error('--gestures requires --busy-phone for the touch viewport and threaded tree')
  const count = clients.length
  const clientsById = new Map(clients.map((c) => [c.id, c]))
  const capacity = treeLimit(110 + count * 20)
  const actions = [],
    full = [],
    marks = [],
    copies = new Map()
  const traffic = new Map()
  let bytes = 0,
    worldBytes = 0
  const command = (c, move) => c.socket.timeout(5200).emitWithAck('act', move)
  await Promise.all(
    clients.map(async (c, i) => {
      const shape = shapes[i % shapes.length]
      const finish = finishes[i % finishes.length]
      const buy = await command(c, { type: 'buy', key: 'toy' + (1 + (i % 6)), requestId: 'ornament' })
      assert(buy.ok, buy.error)
      c.item = buy.result.id
      const placed = await command(c, {
        type: 'place',
        id: c.item,
        x: 0.5,
        y: 0.55,
        shape,
        finish,
        requestId: 'hang',
      })
      assert(placed.ok, placed.error)
      c.shape = shape
      c.finish = finish
      c.key = buy.result.key
    }),
  )
  const chat = await command(clients[0], { type: 'chat', text: 'Зажигаем ёлку!', requestId: 'ready' })
  assert(chat.ok, chat.error)
  // Drain presence and placement broadcasts before counting gameplay bytes.
  await until(
    () =>
      clients.every(
        (c) =>
          c.chat.length === 1 &&
          c.players.size === count &&
          clients.every((p) => c.players.get(p.id)?.treeRevision === p.me.treeRevision),
      ),
    'Initial broadcast',
  )
  const browser =
    process.argv.includes('--watch') || process.argv.includes('--busy-phone')
      ? await (
          await import('./world-watcher.mjs')
        ).watchWorld(url, clients[0].socket.io.opts.extraHeaders.Cookie, stats)
      : null
  const publicKeys = Object.keys(clients[0].players.get(clients[0].id))
  try {
    for (const c of clients) {
      c.seen = []
      const record = () => c.seen.push({ at: now(), world: c.world })
      c.socket.on('world', record).on('worldStats', record).on('worldDelta', record)
      c.socket.io.engine.on('data', (packet) => {
        if (typeof packet !== 'string') return
        const n = Buffer.byteLength(packet)
        bytes += n
        const event = packet.startsWith('2["') ? packet.slice(3, packet.indexOf('"', 3)) : 'other'
        traffic.set(event, (traffic.get(event) || 0) + n)
        if (packet.startsWith('2["world')) worldBytes += n
      })
    }
    const fire = (c, type, round) => {
      // Race for the last hook with a fresh item once the first one was accepted.
      const id = c.accepted ? c.me.items[0].id : c.item
      const msg = { type, requestId: type + '-' + round, ...(type === 'share' ? { id } : {}) }
      const start = now()
      return new Promise((resolve, reject) => {
        c.socket.timeout(5200).emit('act', msg, (err, ack) => {
          const at = now()
          try {
            if (err) throw err
            if (type === 'share' && ack.error === 'WORLD_FULL') {
              assert(!c.me.items.find((it) => it.id === id).shared)
              assert.equal(c.world.items.length, treeLimit(c.world.height))
              full.push(at - start)
            } else {
              assert(ack.ok, ack.error)
              if (type === 'share') {
                const copy = c.world.items.find((it) => it.authorId === c.id)
                assert(
                  copy &&
                    copy.id !== id &&
                    copy.key === c.key &&
                    copy.shape === c.shape &&
                    (copy.finish ?? 'original') === c.finish &&
                    copy.authorName === c.me.name,
                )
                assert(c.me.items.find((it) => it.id === id).shared)
                assert(!c.accepted)
                c.accepted = msg
                copies.set(copy.id, copy)
              }
              actions.push(at - start)
              // The sender receives its committed revision before the ack.
              assert(!marks[c.world.contribution], 'Duplicate revision')
              marks[c.world.contribution] = start
            }
            resolve()
          } catch (error) {
            reject(error)
          }
        })
      })
    }
    const boundaries = []
    const burst = async (round, spread = 0) => {
      browser?.gestures?.wave(round)
      const start = now()
      const a = actions.length,
        f = full.length
      // Players who already shared feed first, leaving contenders for all
      // ten places unlocked by the last growth step in the 200-player run.
      const order =
        round === 2 ? [...clients].sort((a, b) => Number(!!b.accepted) - Number(!!a.accepted)) : clients
      await Promise.all(
        order.map(async (c, i) => {
          if (spread) await sleep(Math.max(0, start + (i * spread) / count - now()))
          // No await between feed and share. Both are already on the wire when
          // the first acknowledgement is handled.
          const feed = fire(c, 'feed', round)
          const share = round === 2 && c.accepted ? null : fire(c, 'share', round)
          await Promise.all([feed, share])
        }),
      )
      const ackMs = Math.round(now() - start)
      const height = 110 + count * round * 10
      const total = round * count + copies.size
      boundaries.push(total)
      await until(() => clients.every((c) => c.world.contribution === total), 'Shared tree')
      const allMs = Math.round(now() - start)
      const reference = clients[0].world
      assert.equal(reference.height, height)
      assert.equal(reference.items.length, copies.size)
      assert(reference.items.length <= treeLimit(height))
      assert.equal(new Set(reference.items.map((item) => item.id)).size, copies.size)
      await browser?.check(reference, start)
      await browser?.gestures?.wait()
      for (const item of reference.items) assert.deepEqual(item, copies.get(item.id))
      for (const c of clients) assert.deepEqual(c.world, reference)
      console.log({
        round,
        spread,
        ackMs,
        allMs,
        confirmedMs: stats(actions.slice(a)),
        limitMs: stats(full.slice(f)),
        height,
        ornaments: copies.size,
        agreed: count,
      })
    }
    await burst(1)
    const first = copies.size
    await burst(2, 6000)
    assert.equal(copies.size, capacity)
    await burst(3)
    // Keep validating replays and every saved copy even if the device
    // missed a frame deadline. End the measurement before the replays.
    const visualFailure = await browser?.report().then(
      () => null,
      (error) => error,
    )
    const winner = clients.find((c) => c.accepted)
    // A lost response must not charge twice or create another ornament.
    assert((await command(winner, winner.accepted)).ok)
    assert((await command(winner, { type: 'feed', requestId: 'feed-3' })).ok)
    const total = 3 * count + capacity
    assert.equal(actions.length, total)
    assert.equal(marks.filter(Boolean).length, total)
    assert.equal(full.length, 3 * count - first - capacity)
    await until(
      () =>
        clients.every(
          (c) =>
            c.players.size === count &&
            [...c.players.values()].every(
              (p) =>
                p.height === 140 && p.contribution === 3 + Number(!!clientsById.get(p.id)?.accepted),
            ),
        ),
      'Leaderboard',
    )
    const accepted = clients[0].world.items
    const propagation = [[], [], []]
    // Include mutations, not only leaderboard scores, when checking every
    // player's view of every other participant at the end of the rush.
    const roster = clients.map(({ me }) => Object.fromEntries(publicKeys.map((key) => [key, me[key]])))
    for (const c of clients) {
      for (const card of roster) assert.deepEqual(c.players.get(card.id), card)
      assert.equal(c.me.height, 140)
      assert.equal(c.me.food, 0)
      assert.equal(c.me.contribution, 3 + Number(!!c.accepted))
      assert.equal(c.me.items.find((it) => it.id === c.item).shared, !!c.accepted)
      assert.equal(c.me.items.filter((it) => it.shared).length, Number(!!c.accepted))
      let last = 0,
        previousHeight = 110,
        previousCount = 0
      for (const { at, world } of c.seen) {
        assert(world.contribution >= last, 'Revision moved backwards')
        assert(world.height >= previousHeight && world.items.length >= previousCount, 'Tree shrank')
        previousHeight = world.height
        previousCount = world.items.length
        assert.equal(world.height, 110 + 10 * (world.contribution - world.items.length))
        assert.deepEqual(world.items, accepted.slice(0, world.items.length))
        while (last < world.contribution) {
          const revision = ++last
          const round = boundaries.findIndex((end) => revision <= end)
          propagation[round].push(at - marks[revision])
        }
      }
      assert.equal(last, total)
    }
    console.log({
      deliveriesMs: stats(propagation.flat()),
      byRoundMs: propagation.map(stats),
      contribution: total,
      worldMB: +(worldBytes / 1e6).toFixed(2),
      allMB: +(bytes / 1e6).toFixed(2),
      bytesByEvent: Object.fromEntries(traffic),
      originals: count,
      unique: copies.size,
      replays: 2,
    })
    if (visualFailure) throw visualFailure
  } finally {
    await browser?.close()
  }
}
