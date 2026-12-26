import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import { createGameServer } from '../server/app.mjs'
import { expandBurst } from '../shared/bursts.mjs'
import { listenWorld } from '../src/session.js'
import { REVEAL_LEAD_MS } from '../shared/world-lab.mjs'
import { joinSpectators } from './spectators.mjs'

const count = 300
let clock = Date.now()
const app = createGameServer({
  dbPath: ':memory:',
  extras: [],
  twitch: () => false,
  mutagenRoll: () => 0,
  now: () => clock,
})
const { store } = app
const sockets = []
const clients = []
let syncs = 0
let fault
const privateFields = /"(mutagen|donatedRound|ballot|donors|voters|ballots)"\s*:/
function checkPublic(value) {
  if (privateFields.test(JSON.stringify(expandBurst(value))))
    fault = new Error('Public packet exposed private lab data')
}

const profiles = new WeakMap()
function receive(socket, id, { me }) {
  if (me?.id !== id) fault = new Error('Private state delivered to another player')
  profiles.set(socket, me)
}

function observe(socket, id) {
  const client = {
    socket,
    id,
    get me() {
      return profiles.get(socket)
    },
  }
  clients.push(client)
  socket.on('disconnect', (reason) => {
    if (reason !== 'io client disconnect') fault = new Error('Unexpected disconnect: ' + reason)
  })
  if (clients.length === 1) {
    for (const event of ['world', 'worldDelta', 'worldStats', 'updates']) socket.on(event, checkPublic)
  }
  listenWorld(socket, { items: [] }, (world) => {
    if ((world.lab?.revision ?? 0) < (client.world?.lab?.revision ?? 0))
      fault = new Error('Lab revision regressed')
    client.world = world
  })
  // joinSpectators has consumed the opening state. Start with a real snapshot,
  // then require the room to stay current without requesting any more.
  socket.emit('syncWorld')
  socket.onAnyOutgoing((event) => {
    if (event === 'syncWorld') syncs++
  })
}

async function delivered(stage) {
  // Match wire semantics for optional fields, and detach each checkpoint
  // from the server's live objects before subsequent votes arrive.
  const expected = JSON.parse(JSON.stringify({ ...store.world(), online: count }))
  if (expected.lab) {
    const summary = JSON.stringify(expected.lab)
    assert.ok(!clients.some(({ id }) => summary.includes(id)), 'Player ID leaked in public lab')
    assert.ok(!summary.includes('LabPlayer'), 'Nickname leaked in public lab')
  }
  const deadline = performance.now() + 15000
  while (true) {
    assert.ifError(fault)
    const stale = clients.find((client) => !isDeepStrictEqual(client.world, expected))
    if (!stale) {
      checkPublic(store.players())
      checkPublic(expected)
      assert.ifError(fault)
      return expected
    }
    if (performance.now() > deadline) {
      const current = clients.filter((client) => isDeepStrictEqual(client.world, expected)).length
      assert.deepEqual(stale.world, expected, stage + ' reached ' + current + '/' + clients.length)
    }
    await sleep(20)
  }
}

const send = (client, move) => client.socket.timeout(15000).emitWithAck('act', move)
async function act(client, move) {
  const ack = await send(client, move)
  assert.equal(ack.ok, true, move.type + ' failed: ' + ack.error)
}

async function rejected(client, move, error) {
  const ack = await send(client, move)
  assert.equal(ack.ok, false)
  assert.equal(ack.error, error)
}

const donate = { type: 'labDonate', round: 1 }
try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  const people = Array.from({ length: count }, (_, i) => {
    const person = store.login().result
    store.act(person.id, { type: 'profile', name: 'LabPlayer' + i })
    return person
  })
  await joinSpectators(url, people, sockets, receive)
  sockets.forEach((socket, i) => observe(socket, people[i].id))
  const initial = await delivered('join')
  await Promise.all(clients.map((client) => act(client, { type: 'feed' })))
  for (const client of clients) assert.equal(client.me.mutagen, true)
  const [first, second, third] = clients
  const share = (client) => act(client, { type: 'share', id: client.me.items[0].id })
  // Reach the last growth tier with real feeds, then reserve the two last
  // hooks for contributions that arrive in the same burst as the votes.
  const secondFeeds = clients.slice(0, 90)
  await Promise.all(secondFeeds.map((client) => act(client, { type: 'feed' })))
  await Promise.all([first, ...clients.slice(3, 150)].map(share))
  const before = await delivered('feed and share')
  assert.equal(before.height, initial.height + (count + secondFeeds.length) * 10)
  assert.equal(before.items.length, 148)
  assert.equal(before.lab, undefined)

  await act(first, donate)
  const { lab } = await delivered('collect')
  assert.equal(lab.phase, 'collect')
  assert.equal(lab.round, 1)
  assert.equal(lab.goal, 10)
  assert.equal(lab.donated, 1)
  const options = lab.options.filter((key) => key !== 'keep')
  assert.equal(new Set(options).size, 3)
  const key = options[0]
  const vote = { type: 'labVote', round: 1, key }
  await rejected(first, vote, 'LAB_PHASE')
  assert.equal((await delivered('early vote')).lab.votes[key], 0)
  assert.equal(first.me.mutagen, false)
  assert.equal(first.me.donatedRound, 1)
  assert.equal(first.me.ballot, undefined)
  // A second feed cannot refill the reserved slot before settlement.
  await act(first, { type: 'feed' })
  await rejected(first, donate, 'LAB_DONATED')
  assert.equal(first.me.mutagen, false)

  const crowd = clients.slice(1)
  const results = await Promise.all(crowd.map((client) => send(client, donate)))
  assert.equal(results.filter((ack) => ack.ok).length, lab.goal - 1)
  results.forEach((ack, i) => {
    if (!ack.ok) assert.equal(ack.error, 'LAB_FULL')
    assert.equal(crowd[i].me.mutagen, !ack.ok)
    assert.equal(store.me(crowd[i].id).mutagen, !ack.ok)
  })
  const voting = await delivered('vote')
  assert.equal(voting.lab.phase, 'vote')
  assert.equal(voting.lab.donated, lab.goal)
  assert.equal(voting.lab.votes[key], 0)
  await act(first, vote)
  assert.deepEqual(first.me.ballot, { round: 1, key })
  assert.deepEqual(voting.lab.options, lab.options)

  // A second tab shares the vote, but must not inflate the online count.
  await joinSpectators(url, [people[0]], sockets, receive)
  observe(sockets.at(-1), first.id)
  assert.deepEqual(clients.at(-1).me, first.me)
  await delivered('second tab')
  const stamps = await Promise.all(
    sockets.map((socket) => socket.timeout(4000).emitWithAck('lab:clock')),
  )
  assert.ok(stamps.every((time) => time === clock))
  const start = performance.now()
  await Promise.all([
    rejected(clients.at(-1), { ...vote, key: 'keep' }, 'LAB_VOTED'),
    ...crowd.map((client) => act(client, vote)),
    share(second),
    share(third),
  ])
  for (const client of crowd) assert.deepEqual(client.me.ballot, { round: 1, key })
  const tally = await delivered('tally')
  const voteMs = Math.round(performance.now() - start)
  assert.equal(tally.lab.votes[key], count)
  assert.equal(
    Object.values(tally.lab.votes).reduce((a, b) => a + b, 0),
    count,
  )
  assert.equal(tally.height, before.height + 10)
  assert.equal(tally.contribution, before.contribution + 3)
  assert.deepEqual(tally.items.slice(0, before.items.length), before.items)
  assert.equal(tally.items.length, before.items.length + 2)
  assert.ok(tally.lab.endsAt > clock)
  clock = tally.lab.endsAt + 1
  // No incoming action may be required to settle an idle square.
  const limit = performance.now() + 15000
  while (store.worldView().lab.phase !== 'done') {
    assert.ok(performance.now() < limit, 'No automatic settlement')
    await sleep(30)
  }
  const done = await delivered('result')
  assert.equal(done.lab.outcome, 'won')
  assert.equal(done.lab.winner, key)
  assert.equal(done.lab.revealAt, clock + REVEAL_LEAD_MS)
  assert.ok(done.genome && typeof done.genome === 'object')
  assert.deepEqual(done.lab.votes, tally.lab.votes)
  assert.equal(done.height, tally.height)
  assert.equal(done.contribution, tally.contribution)
  assert.deepEqual(done.items, tally.items)
  assert.equal(new Set(done.items.map((item) => item.authorId)).size, 150)

  assert.ok(done.lab.nextAt >= clock)
  clock = done.lab.nextAt + 1
  const next = crowd[results.findIndex((ack) => !ack.ok)]
  await act(next, { ...donate, round: 2 })
  const stale = crowd.find((client, i) => !results[i].ok && client !== next)
  await rejected(stale, donate, 'LAB_ROUND')
  assert.equal(store.me(stale.id).mutagen, true)
  const reset = await delivered('round 2')
  assert.equal(reset.lab.round, 2)
  assert.equal(reset.lab.phase, 'collect')
  assert.equal(reset.lab.donated, 1)
  assert.ok(Object.values(reset.lab.votes).every((n) => n === 0))
  assert.deepEqual(reset.genome, done.genome)
  assert.deepEqual(reset.items, done.items)
  assert.equal(reset.height, done.height)
  results.forEach((ack, i) => {
    if (ack.ok) assert.equal(store.me(crowd[i].id).mutagen, false)
  })
  assert.equal(store.me(first.id).mutagen, false)
  const spent = crowd[results.findIndex((ack) => ack.ok)]
  spent.socket.disconnect()
  const fresh = once(spent.socket, 'state', { signal: AbortSignal.timeout(15000) })
  spent.socket.connect()
  const [{ me }] = await fresh
  assert.equal(me.id, spent.id)
  assert.equal(me.mutagen, false)
  await delivered('reconnect')
  assert.equal(syncs, 0, 'Unexpected world resync')
  console.log({
    players: count,
    tabs: clients.length,
    donated: lab.goal,
    votes: count,
    ornaments: done.items.length,
    revealAt: done.lab.revealAt,
    clockSamples: stamps.length,
    voteMs,
    winner: key,
    round: reset.lab.round,
  })
} finally {
  for (const socket of sockets) socket.disconnect()
  await app.close()
}
