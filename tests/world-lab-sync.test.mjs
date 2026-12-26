import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createGameServer } from '../server/app.mjs'
import { joinSpectators } from '../scripts/spectators.mjs'
import { REVEAL_LEAD_MS } from '../shared/world-lab.mjs'
import { labClockProbe, labRevealOffset, listenWorld } from '../src/session.js'

const voting = { phase: 'vote', round: 2 }
const win = { phase: 'done', outcome: 'won', round: 2, revealAt: 180000 + REVEAL_LEAD_MS }

test('a verdict advances a jumped clock in the same frame but a delayed packet cannot restart the effect', () => {
  for (const skew of [70000, -70000]) {
    const received = 60000 - skew
    const jumped = labRevealOffset(win, skew, received)
    assert.equal(jumped, skew + 120000)
    assert.equal(win.revealAt - received - jumped, REVEAL_LEAD_MS)
    const late = received + 120000 + 425
    assert.equal(labRevealOffset(win, skew, late), skew)
    assert.equal(labRevealOffset(win, skew, late + 60000), skew)
    assert.equal(labRevealOffset({ ...win, outcome: 'tie' }, skew, received), skew)
    assert.equal(labRevealOffset({ ...win, revealAt: undefined }, skew, received), skew)
    assert.equal(labRevealOffset(voting, skew, received), skew)
  }
})

test('one clock probe per vote compensates round-trip latency and discards stale or suspended replies', () => {
  const offset = []
  const replies = []
  let tick = 0,
    wall = 200000
  const socket = {
    id: 'a',
    connected: true,
    timeout(ms) {
      assert.equal(ms, REVEAL_LEAD_MS)
      return this
    },
    emit(kind, ack) {
      assert.equal(kind, 'lab:clock')
      replies.push(ack)
    },
  }
  const sample = labClockProbe(
    socket,
    (n) => offset.push(n),
    () => wall,
    () => tick,
  )
  sample(null)
  sample({ phase: 'collect', round: 2 })
  assert.equal(replies.length, 0)
  for (let i = 0; i < 300; i++) sample({ ...voting, revision: i })
  assert.equal(replies.length, 1)
  tick += 800
  wall += 800
  replies[0](null, 201400)
  assert.deepEqual(offset, [1000])
  socket.id = 'b'
  sample(voting)
  socket.id = 'c'
  replies[1](null, 200000)
  sample(voting)
  sample(win)
  replies[2](null, 200000)
  sample({ ...voting, round: 3 })
  wall += 3600000
  replies[3](null, 200000)
  sample({ ...voting, round: 4 })
  tick += 2000
  wall += 2000
  replies[4](null, 200000)
  sample({ ...voting, round: 5 })
  replies[5](new Error('timeout'))
  sample(null)
  assert.deepEqual(offset, [1000])
})

test('clock estimates replace a delayed startup probe only with a faster retry', () => {
  let t = 1000
  const samples = [],
    timers = [],
    replies = []
  const s = {
    id: 'a',
    connected: true,
    timeout() {
      return this
    },
    emit(_, ack) {
      replies.push(ack)
    },
  }
  const probe = labClockProbe(
    s,
    (o) => samples.push(o),
    () => t,
    () => t,
    (fn) => {
      timers.push(fn)
    },
  )
  probe(voting)
  t += 300
  replies.shift()(null, t + 500)
  assert.deepEqual(samples, [650])
  timers.shift()()
  t += 10
  replies.shift()(null, t + 495)
  assert.deepEqual(samples, [650, 500])
  probe({ ...voting, round: 3 })
  t += 100
  replies.shift()(null, t + 450)
  timers.shift()()
  t += 130
  replies.shift()(null, t)
  assert.deepEqual(samples, [650, 500, 500])
  assert.equal(timers.length, 0)
  probe({ ...voting, round: 4 })
  t += 200
  replies.shift()(null, t + 400)
  probe(win)
  timers.shift()()
  assert.equal(replies.length, 0)
})

test(
  'late settlement sends the shared cue immediately and persists it once, including a simultaneous feed',
  { timeout: 8000 },
  async (t) => {
    let now = 1800000000000
    const game = createGameServer({
      dbPath: ':memory:',
      extras: [],
      twitch: () => false,
      now: () => now,
      mutagenRoll: () => 0,
    })
    const { store } = game
    const clients = []
    t.after(async () => {
      for (const client of clients) client.disconnect()
      await game.close()
    })
    const players = Array.from({ length: 3 }, (_, i) => {
      const p = store.login().result
      store.act(p.id, { type: 'profile', name: 'LabClock' + i })
      store.act(p.id, { type: 'feed' })
      store.act(p.id, { type: 'labDonate', round: 1 })
      return p
    })
    for (const p of players) store.act(p.id, { type: 'labVote', round: 1, key: 'aurora' })
    const start = store.world()
    game.server.listen(0, '127.0.0.1')
    await once(game.server, 'listening')
    await joinSpectators('http://127.0.0.1:' + game.server.address().port, players, clients)
    const worlds = clients.map(() => [])
    for (const [i, s] of clients.entries()) {
      listenWorld(s, start, (w) => worlds[i].push(w))
      const stamp = await s.timeout(2000).emitWithAck('lab:clock')
      assert.equal(stamp, now)
    }
    now = start.lab.endsAt + 1800
    const result = await clients[0].timeout(2000).emitWithAck('act', { type: 'feed' })
    assert.equal(result.ok, true)
    const final = store.world()
    assert.equal(final.lab.revealAt, now + REVEAL_LEAD_MS)
    assert.equal(final.lab.outcome, 'won')
    assert.equal(final.height, start.height + 10)
    assert.equal(worlds[0].at(-1).lab.revealAt, final.lab.revealAt)
    for (const [i, s] of clients.entries()) {
      while (worlds[i].at(-1)?.height !== final.height)
        await once(s, 'worldDelta', { signal: AbortSignal.timeout(2500) })
      const last = worlds[i].at(-1)
      assert.deepEqual(last, { ...final, online: clients.length })
      const offered = worlds[i].filter((snap) => snap.lab?.revealAt)
      assert.equal(offered[0].height, start.height)
      assert.ok(offered.every((snapshot) => snapshot.lab.revealAt === final.lab.revealAt))
    }
  },
)
