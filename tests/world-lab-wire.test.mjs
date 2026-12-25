import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { applyWorldDelta, packWorldDelta, worldDelta } from '../shared/live-tree.mjs'
import { listenWorld } from '../src/session.js'

const base = { height: 110, contribution: 0, online: 2, items: [] }
const genome = { species: 'fir', color: 'green', secondary: null, crown: 'bell', tips: 'frost' }
const mutation = { ...base, genome, lab: { revision: 1 } }
const wire = (world, from = world.items.length) =>
  JSON.parse(JSON.stringify(packWorldDelta(worldDelta(world, from))))

function tab(initial) {
  const socket = new EventEmitter()
  const shown = []
  let requests = 0
  socket.on('syncWorld', () => requests++)
  listenWorld(socket, initial, (world) => shown.push(world))
  return { socket, shown, requests: () => requests }
}

test('votes and mutations arrive between HTTP and the socket, including batched rounds and echoes', () => {
  const { socket, shown, requests } = tab(base)
  const voted = { ...mutation, lab: { revision: 2, votes: 1 } }
  const elected = { ...voted, genome: { ...genome, color: 'blue' }, lab: { revision: 6 } }
  for (const world of [mutation, voted, voted, elected, elected]) socket.emit('worldDelta', wire(world))
  assert.deepEqual(shown, [mutation, voted, elected])
  assert.equal(shown[1].genome, shown[0].genome)
  assert.ok(shown.every((world) => world.items === base.items))
  assert.equal(requests(), 0)
})

test('genome-only worlds compare each trait by value independently of the lab', () => {
  const initial = { ...base, genome }
  for (const [trait, value] of Object.entries({
    species: 'pine',
    color: 'blue',
    secondary: 'violet',
    crown: 'oval',
    tips: 'ruby',
  })) {
    const changed = { ...initial, genome: { ...genome, [trait]: value } }
    const next = applyWorldDelta(initial, wire(changed))
    assert.deepEqual(next, changed)
    assert.equal(next.items, initial.items)
    assert.equal(applyWorldDelta(next, wire(changed)), next)
  }
  assert.deepEqual(applyWorldDelta(initial, wire(base)), base)
})

test('a packed share overlapping the immediate response retains the latest vote and existing copies', () => {
  const items = ['one', 'two'].map((id, i) => ({
    id,
    key: 'bauble',
    x: 0.25,
    y: 0.35 + i * 0.3,
    shared: true,
    placedHeight: 110,
    authorId: 'player',
    authorName: 'Friend',
  }))
  const first = { ...mutation, contribution: 1, items: items.slice(0, 1) }
  const both = { ...mutation, contribution: 2, items, lab: { revision: 2 } }
  const voted = { ...both, lab: { revision: 3 } }
  const packet = wire(both, 0)
  assert.ok(Array.isArray(packet.items[0]))
  const next = applyWorldDelta(first, packet)
  assert.deepEqual(next, both)
  assert.equal(next.items[0], items[0])
  const latest = applyWorldDelta(next, wire(voted, 0))
  assert.deepEqual(latest, voted)
  assert.equal(latest.items, next.items)
  assert.equal(applyWorldDelta(latest, wire(voted, 0)), latest)
})

test('stale or invalid deltas resync once and an authoritative snapshot may reset the lab', () => {
  const current = { ...mutation, lab: { revision: 9 }, items: [{ id: 'one' }] }
  const { socket, shown, requests } = tab(current)
  for (const revision of [0, -1, 1.5, '10', Number.MAX_SAFE_INTEGER + 1, undefined]) {
    assert.equal(applyWorldDelta(current, wire({ ...current, lab: { revision } })), null)
  }
  socket.emit('worldDelta', wire({ ...current, online: 3, lab: { revision: 8 } }))
  socket.emit('worldDelta', wire({ ...current, lab: { revision: 10 } }))
  socket.emit('worldStats', { lab: { revision: 11 } })
  assert.equal(requests(), 1)
  assert.deepEqual(shown, [])
  const restored = { ...base, items: [{ id: 'one' }] }
  socket.emit('world', restored)
  socket.emit('worldDelta', wire({ ...restored, genome, lab: { revision: 1 } }))
  socket.emit('world', { ...restored, items: [{ id: 'one', authorName: 'renamed' }] })
  assert.deepEqual(
    shown.map((w) => w.lab?.revision),
    [undefined, 1, undefined],
  )
  assert.equal(shown[0].items, current.items)
  assert.equal(shown[1].items, current.items)
  assert.equal(shown[2].items[0].authorName, 'renamed')
})

test('legacy statistics keep ornaments while the public summary changes', () => {
  const initial = { ...mutation, items: [{ id: 'one' }] }
  const { socket, shown } = tab(initial)
  const { items, ...stats } = mutation
  const next = { ...stats, lab: { revision: 2 } }
  socket.emit('worldStats', { lab: next.lab })
  socket.emit('worldStats', structuredClone(next))
  socket.emit('worldStats', stats)
  assert.deepEqual(shown, [{ ...next, items: initial.items }])
  assert.equal(shown[0].items, initial.items)
})
