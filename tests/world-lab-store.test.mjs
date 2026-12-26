import test from 'node:test'
import assert from 'node:assert/strict'
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, rmdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createStore } from '../server/store.mjs'
import {
  COLLECT_MS,
  POLL_MS,
  REST_MS,
  REVEAL_LEAD_MS,
  labGoal,
  labView,
  mutationFor,
  mutations,
} from '../shared/world-lab.mjs'

const feed = { type: 'feed' }
const donate = { type: 'labDonate', round: 1 }
const vote = (key, round = 1) => ({ type: 'labVote', key, round })
const rejects = (fn, message) => assert.throws(fn, { message })

function setup(t, path = ':memory:', labTwitchOnly = false) {
  const clock = { now: 1_800_000_000_000, online: 30, roll: 0 }
  const open = () =>
    createStore(
      path,
      [],
      undefined,
      () => clock.now,
      () => 99,
      { population: () => clock.online, mutagenRoll: () => clock.roll, labTwitchOnly },
    )
  let store = open()
  t.after(() => store.close())
  return {
    clock,
    store,
    open,
    reopen() {
      store.close()
      store = open()
      return store
    },
  }
}

function player(store, name) {
  const { id } = store.login().result
  store.act(id, { type: 'profile', name })
  store.act(id, feed)
  return id
}

test('the free slot uses its own six winning rolls, is idempotent and never spends a shop syringe', (t) => {
  const { store, clock } = setup(t)
  for (let roll = 0; roll < 100; roll++) {
    clock.roll = roll
    const { id } = store.login().result
    const before = store.me(id)
    assert.equal(before.mutagen, false)
    const request = { ...feed, requestId: 'feed' }
    const { result } = store.act(id, request)
    assert.deepEqual(store.act(id, request).result, result)
    assert.equal(result?.mutagen === true, roll < 6)
    const after = store.me(id)
    assert.equal(after.mutagen, roll < 6)
    assert.equal(after.food, before.food - 1)
    for (const field of ['coins', 'syringes', 'species', 'color'])
      assert.equal(after[field], before[field])
    assert.equal(store.act(id, feed).result?.mutagen, undefined)
    assert.equal(store.me(id).mutagen, roll < 6)
  }
  const buyer = player(store, 'Buyer')
  store.act(buyer, { type: 'buy', key: 'syringe' })
  rejects(() => store.act(buyer, donate), 'LAB_DOSE')
  assert.equal(store.me(buyer).syringes, 1)
  assert.equal(store.world().lab, undefined)
  clock.roll = 0
  store.act(buyer, feed)
  store.act(buyer, donate)
  assert.equal(store.me(buyer).syringes, 1)
  assert.equal(store.me(buyer).mutagen, false)
})

test('the server binds reservations to the account, not the nickname, payload or receipt', (t) => {
  const { store, clock } = setup(t)
  const { id } = store.login().result
  const other = player(store, 'Other')
  store.act(id, feed)
  rejects(() => store.act(id, { ...donate, id: other, registered: true, name: 'Other' }), 'LAB_ENTRY')
  const fresh = store.login().result.id
  store.act(fresh, { type: 'profile', name: 'Fresh' })
  rejects(() => store.act(fresh, { ...donate, height: 120, mutagen: true }), 'LAB_ENTRY')
  store.act(id, { type: 'profile', name: 'Snow' })
  const request = { ...donate, requestId: 'one', id: other, target: other }
  for (const round of [undefined, '1', 0, 2])
    rejects(() => store.act(id, { ...request, round }), 'LAB_ROUND')
  rejects(() => store.act(id, { ...request, requestId: ' bad' }), 'INVALID')
  rejects(() => store.act(id, vote('keep')), 'LAB_PHASE')
  const events = store.act(id, request)
  const initial = store.world().lab
  assert.equal(initial.endsAt, clock.now + COLLECT_MS)
  assert.equal(initial.donated, 1)
  assert.equal(store.me(id).mutagen, false)
  assert.equal(store.me(other).mutagen, true)
  assert.deepEqual(store.act(id, request).result, events.result)
  rejects(() => store.act(id, { ...request, round: 2 }), 'INVALID')
  rejects(() => store.act(id, { ...request, type: 'labVote', key: 'keep' }), 'INVALID')
  store.act(id, { type: 'profile', name: 'Renamed' })
  store.act(id, feed)
  assert.equal(store.me(id).mutagen, false)
  rejects(() => store.act(id, donate), 'LAB_DONATED')
  assert.deepEqual(store.world().lab, initial)
  clock.online = 300
  clock.now += 60_001
  rejects(() => store.act(id, request), 'LAB_DONATED')
  store.act(other, { ...donate, requestId: 'one' })
  const next = store.world().lab
  assert.equal(next.goal, 3)
  assert.equal(next.endsAt, initial.endsAt)
  assert.equal(next.donated, 2)
  assert.equal(events.worldSnapshot.lab.donated, 1)
})

test('a stream may restrict play to Twitch and re-authentication cannot duplicate a dose or vote', (t) => {
  const { store } = setup(t, ':memory:', true)
  const local = player(store, 'Spectator')
  assert.equal(store.me(local).labTwitchOnly, true)
  assert.equal(store.me(local).mutagen, false)
  rejects(() => store.act(local, { ...donate, twitch: true }), 'LAB_TWITCH')
  const join = (id) =>
    store.login(undefined, { id: String(id), name: 'Viewer' + id, avatar: '' }).result.id
  const ids = [1, 2, 3].map(join)
  for (const id of ids) {
    store.act(id, feed)
    store.act(id, donate)
    if (id === ids[0]) rejects(() => store.act(join(1), donate), 'LAB_DONATED')
  }
  rejects(() => store.act(local, { ...vote('keep'), twitch: true }), 'LAB_TWITCH')
  store.act(ids[0], vote('keep'))
  const same = join(1)
  assert.equal(same, ids[0])
  rejects(() => store.act(same, vote(store.world().lab.options[0])), 'LAB_VOTED')
  assert.equal(store.world().lab.votes.keep, 1)
  assert.equal(store.world().lab.donated, 3)
})

test('collection scales with the room and the last seat opens exactly one ballot', (t) => {
  assert.deepEqual([0, 30, 60, 61, 100, 300].map(labGoal), [3, 3, 3, 4, 5, 10])
  const { store, clock } = setup(t)
  clock.online = 300
  const ids = Array.from({ length: 11 }, (_, i) => player(store, 'Guest' + i))
  ids.slice(0, 9).forEach((id) => store.act(id, donate))
  clock.online = 1
  clock.now += COLLECT_MS - 1
  store.act(ids[9], donate)
  rejects(() => store.act(ids[10], donate), 'LAB_FULL')
  assert.equal(store.me(ids[10]).mutagen, true)
  const { lab } = store.world()
  assert.equal(lab.phase, 'vote')
  assert.equal(lab.donated, 10)
  assert.equal(lab.endsAt, clock.now + POLL_MS)
  clock.now++
  store.settle()
  assert.deepEqual(store.world().lab, lab)
  const [key, other] = lab.options
  const voter = ids[10]
  const anonymous = store.login().result.id
  store.act(anonymous, feed)
  rejects(() => store.act(anonymous, { ...vote(key), id: voter, registered: true }), 'LAB_ENTRY')
  for (const invalid of [undefined, '__proto__', 'constructor', [key], 'forest']) {
    rejects(() => store.act(voter, vote(invalid)), 'LAB_OPTION')
  }
  const request = { ...vote(key), requestId: 'vote', id: ids[0] }
  const first = store.act(voter, request)
  assert.deepEqual(store.act(voter, request).result, first.result)
  rejects(() => store.act(voter, { ...request, key: other }), 'INVALID')
  rejects(() => store.act(voter, vote(other)), 'LAB_VOTED')
  assert.equal(store.world().lab.votes[key], 1)
  assert.deepEqual(store.me(voter).ballot, { round: 1, key })
  assert.equal(store.me(ids[0]).ballot, undefined)
  for (const data of [
    store.players(),
    store.tree(voter),
    store.player(ids[0]),
    store.me(ids[1]).offers,
  ]) {
    assert.doesNotMatch(JSON.stringify(data), /"(mutagen|ballot|donatedRound|labDonors)":/)
  }
  for (const data of [store.world(), store.worldView(), first.worldSnapshot, first.worldView]) {
    const json = JSON.stringify(data)
    for (const id of ids) assert.ok(!json.includes(id))
    assert.ok(!json.includes('Guest'))
  }
  assert.throws(() => (store.worldView().lab.votes[key] = 100), TypeError)
  assert.throws(() => first.worldView.lab.options.pop(), TypeError)
  const copy = store.world()
  copy.lab.votes[key] = 100
  copy.lab.options.pop()
  assert.deepEqual(store.world().lab, {
    ...lab,
    revision: lab.revision + 1,
    votes: { ...lab.votes, [key]: 1 },
  })
})

for (const [outcome, ballots] of [
  ['expired', null],
  ['short', [0, 0]],
  ['tie', [0, 1, 0, 1]],
  ['kept', ['keep', 1, 'keep']],
  ['won', [1, 0, 0]],
]) {
  test('deadline settles once, preserves ornaments and allows another round: ' + outcome, (t) => {
    const { store, clock } = setup(t)
    const ids = ['Autumn', 'Spring', 'Winter', 'Summer'].map((name) => player(store, name))
    const donors = ids.slice(0, ballots ? 3 : 2)
    for (const id of donors) store.act(id, donate)
    const { options, endsAt } = store.world().lab
    store.act(ids[0], { type: 'share', id: store.me(ids[0]).items[0].id })
    clock.now = endsAt - 1
    assert.equal(store.settle(), undefined)
    ballots?.forEach((choice, i) => store.act(ids[i], vote(options[choice] ?? choice)))
    const before = store.world()
    clock.now = endsAt
    // The first arriving action triggers settlement before it is rejected.
    const published = []
    const late = () =>
      store.act(ids[3], ballots ? vote('keep') : donate, undefined, (e) => published.push(e))
    rejects(late, 'LAB_REST')
    rejects(late, 'LAB_REST')
    assert.equal(published.length, 1)
    assert.equal(store.settle(), undefined)
    const world = store.world()
    assert.equal(world.lab.phase, 'done')
    assert.equal(world.lab.outcome, outcome)
    assert.equal(world.lab.revision, before.lab.revision + 1)
    assert.equal(world.lab.nextAt, endsAt + REST_MS)
    assert.deepEqual(world.lab.votes, before.lab.votes)
    assert.deepEqual(world.items, before.items)
    assert.equal(world.height, before.height)
    assert.equal(world.contribution, before.contribution)
    const won = outcome === 'won'
    assert.equal(world.lab.winner, won ? options[0] : outcome === 'kept' ? 'keep' : null)
    assert.equal(Object.hasOwn(world.lab, 'revealAt'), won)
    if (won) assert.equal(world.lab.revealAt, clock.now + REVEAL_LEAD_MS)
    assert.equal(world.lab.previous, won ? 'forest' : undefined)
    assert.equal(published[0].labClosed, true)
    assert.deepEqual(world.genome, won ? mutationFor(options[0]).genome : undefined)
    assert.deepEqual(new Set(published[0].labRefunds), new Set(won ? [] : donors))
    for (const id of donors) assert.equal(store.me(id).mutagen, !won)
    assert.equal(store.me(ids[3]).mutagen, true)
    if (won) {
      store.act(ids[0], feed)
      assert.equal(store.me(ids[0]).mutagen, true)
      assert.equal(store.world().lab.revealAt, world.lab.revealAt)
    }
    clock.now = world.lab.nextAt - 1
    assert.equal(labView(world, clock.now).phase, 'done')
    clock.now++
    const next = labView(world, clock.now)
    assert.equal(next.round, 2)
    assert.equal(Object.hasOwn(next, 'revealAt'), false)
    assert.equal(next.donated, 0)
    assert.equal(next.endsAt, 0)
    assert.equal(new Set(next.options).size, 3)
    for (const key of next.options) assert.notDeepEqual(mutationFor(key).genome, world.genome)
    rejects(() => store.act(ids[0], donate), 'LAB_ROUND')
    store.act(ids[0], { ...donate, round: 2 })
    assert.equal(store.world().lab.donated, 1)
    assert.equal(store.me(ids[0]).mutagen, false)
    clock.now += COLLECT_MS
    assert.deepEqual(store.settle().labRefunds, [ids[0]])
    assert.deepEqual(store.world().genome, world.genome)
  })
}

test('a new stream joining the second reveal can reconstruct the first winning tree', (t) => {
  const { store, clock } = setup(t)
  const ids = ['WLG1', 'WLG2', 'WLG3'].map((n) => player(store, n))
  let previous = 'forest'
  for (const round of [1, 2]) {
    for (const id of ids) {
      if (round > 1) store.act(id, feed)
      store.act(id, { type: 'labDonate', round })
    }
    const lab = store.world().lab
    const key = lab.options[0]
    for (const id of ids) store.act(id, vote(key, round))
    clock.now = lab.endsAt
    store.settle()
    const done = store.world().lab
    assert.equal(done.previous, previous)
    assert.equal(done.winner, key)
    previous = key
    clock.now = done.nextAt
  }
})

test('three distinct alternatives rotate through every other form while the current tree is retained', () => {
  for (const { key, genome } of mutations) {
    const seen = new Set()
    for (let round = 0; round < mutations.length; round++) {
      const lab = labView({ genome, lab: { round, phase: 'done', nextAt: 1 } }, 2)
      assert.equal(new Set(lab.options).size, 3)
      assert.ok(!lab.options.includes(key))
      for (const option of lab.options) seen.add(option)
    }
    assert.equal(seen.size, mutations.length - 1)
  }
})

test('SQLite restores the running collection, ballots and refunds across restarts', (t) => {
  const work = fileURLToPath(new URL('../work/', import.meta.url))
  mkdirSync(work, { recursive: true })
  assert.ok(!lstatSync(work).isSymbolicLink())
  const dir = mkdtempSync(join(work, 'world-lab-'))
  const path = join(dir, 'test.sqlite')
  assert.deepEqual(readdirSync(dir), [])
  const fixture = setup(t, path)
  t.after(() => {
    assert.ok(!lstatSync(dir).isSymbolicLink())
    for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(path + suffix, { force: true })
    assert.deepEqual(readdirSync(dir), [])
    rmdirSync(dir)
  })
  let { store, clock } = fixture
  const ids = ['One', 'Two', 'Three'].map((name) => player(store, name))
  store.act(ids[0], donate)
  const pending = store.world()
  clock.now += 1000
  store = fixture.reopen()
  assert.deepEqual(store.world(), pending)
  rejects(() => store.act(ids[0], donate), 'LAB_DONATED')
  store.act(ids[1], donate)
  store.act(ids[2], donate)
  const key = store.world().lab.options[0]
  store.act(ids[0], vote(key))
  const ballot = store.world()
  store = fixture.reopen()
  assert.deepEqual(store.world(), ballot)
  rejects(() => store.act(ids[0], vote('keep')), 'LAB_VOTED')
  // Both connections know the same deadline. Startup recovery and an
  // already scheduled timer must not each issue the identical refund.
  const other = fixture.open()
  try {
    clock.now = ballot.lab.endsAt
    store = fixture.reopen()
    const timer = other.settle()
    assert.equal(timer?.labRefunds, undefined)
    assert.ok(!timer?.world)
    assert.deepEqual(other.world(), store.world())
  } finally {
    other.close()
  }
  const settled = store.world()
  assert.equal(settled.lab.outcome, 'short')
  for (const id of ids) assert.equal(store.me(id).mutagen, true)
  store = fixture.reopen()
  assert.deepEqual(store.world(), settled)
  assert.equal(store.settle(), undefined)
  clock.now = settled.lab.nextAt
  for (const id of ids) store.act(id, { ...donate, round: 2 })
  const winner = store.world().lab.options[0]
  for (const id of ids) store.act(id, vote(winner, 2))
  const missed = store.world().lab.endsAt
  clock.now = missed + 30000
  store = fixture.reopen()
  assert.equal(store.world().lab.outcome, 'won')
  assert.equal(store.world().lab.revealAt, missed + REVEAL_LEAD_MS)
  clock.now += 5000
  store = fixture.reopen()
  assert.equal(store.world().lab.revealAt, missed + REVEAL_LEAD_MS)
  assert.deepEqual(store.world().genome, mutationFor(winner).genome)
  for (const id of ids) assert.equal(store.me(id).mutagen, false)
})
