import { test } from 'node:test'
import assert from 'node:assert/strict'
import { growth } from '../src/tree/growth.js'
import { branchHooks, distantHook, strandAnchors, tinselPath, withPin } from '../src/tree/tinselPath.js'
import { createStrand } from '../src/tree/tinselPhysics.js'

const style = { turns: 3, sag: 63, phase: 0 }
const leader = { x: 50, y: 23 }
const distance = (a, b) => Math.hypot((a.x - b.x) * 0.8, a.y - b.y)
const project = (p) => ({ x: 50 + p.x / 0.8, y: 100 - p.y })

test('a single distant hook reaches the leader and survives placement across crowns', () => {
  for (const crown of ['spire', 'classic', 'cushion']) {
    for (const species of ['pine', 'fir', 'spruce']) {
      const model = growth({ height: 140, seed: 9, species, crown })
      const handles = strandAnchors(tinselPath(model, style))
      const selected = handles.reduce((a, b) => (a.y > b.y ? a : b))
      const local = branchHooks(model, selected, handles)
      const hook = distantHook(model, selected, handles, null, [], leader)
      assert.ok(hook && distance(hook, leader) <= 6.7)
      assert.ok(distance(hook, selected) > 40)
      assert.ok(local.every((p) => distance(p, selected) <= 32))
      const saved = withPin(style, selected.slot, hook)
      const seated = tinselPath(model, saved)[selected.slot]
      assert.ok(distance(project(seated), hook) < 1e-6)
      assert.deepEqual(branchHooks(model, selected, handles), local)
    }
  }
})

test('measured hooks keep pinned knots and faces clear, even under the pointer', () => {
  const model = growth({ seed: 321, height: 140, species: 'fir' })
  const pixels = new Uint8Array(400 * 500 * 4)
  for (let i = 3; i < pixels.length; i += 4) pixels[i] = 155
  const surface = { model, pixels, width: 400, height: 500 }
  const selected = { slot: 181, x: 40, y: 77 }
  const search = (point, handles = [], occupied = []) =>
    distantHook(model, selected, handles, surface, occupied, point)
  assert.deepEqual(search(leader), leader)
  assert.equal(search({ x: NaN, y: 30 }), null)
  assert.equal(search({ x: 50, y: 4 }), null)
  assert.equal(search(selected), null)
  assert.equal(search(leader, [{ ...leader, slot: 36, pinned: true }]), null)
  const fixed = { slot: 35, x: 50, y: 30, pinned: true }
  const candidate = search(leader, [fixed])
  assert.ok(candidate && distance(candidate, fixed) >= 9)
  const face = { ...leader, radius: 3 }
  assert.equal(search(leader, [], [face]), null)
  const edge = search({ x: 54, y: 23 }, [], [face])
  assert.ok(edge && distance(edge, face) >= face.radius + 1.65)
  const stale = growth({ seed: 123, height: 350, species: 'pine' })
  assert.deepEqual(
    distantHook(stale, selected, [], surface, [], leader),
    distantHook(stale, selected, [], null, [], leader),
  )
})

test('a long coalesced pull and a missed release carry the span together between fixed pins', () => {
  const model = growth({ seed: 321, height: 140, species: 'fir', crown: 'spire' })
  const path = tinselPath(model, style)
  const slot = 180
  const pins = [{ slot: 169 }, { slot }, { slot: 191 }]
  const strand = createStrand()
  const refit = () => {
    strand.fit(path, pins, false)
    strand.step(0, false)
  }
  refit()
  strand.pull({ ...leader, slot })
  strand.step(16, false)
  assert.ok(Math.abs(distance(project(strand.points[slot]), project(path[slot])) - 32) < 1e-5)
  refit()
  strand.pull({ ...leader, slot, distant: true })
  strand.step(32)
  assert.ok(distance(project(strand.points[slot]), leader) < 1e-5)
  strand.pull(null)
  for (let t = 48; t < 2400; t += 16) {
    strand.step(t)
    for (const i of [169, 191]) assert.deepEqual(strand.points[i], path[i])
    for (let i = 170; i <= 191; i++)
      assert.ok(distance(project(strand.points[i - 1]), project(strand.points[i])) < 9)
  }
  assert.equal(strand.active, false)
  assert.deepEqual(strand.points, path)
})

test('two quick misses on different pins both sleep without leaving a stale spring', () => {
  const model = growth({ seed: 321, height: 140, species: 'fir', crown: 'spire' })
  const path = tinselPath(model, style)
  const strand = createStrand()
  strand.fit(path, [{ slot: 169 }, { slot: 191 }], false)
  strand.step(0, false)
  for (const [slot, now] of [
    [169, 0],
    [191, 92],
  ]) {
    strand.pull({ ...leader, slot, distant: true })
    strand.step(now + 12)
    strand.pull(null)
    strand.step(now + 32)
    strand.step(now + 66)
  }
  for (let now = 170; now < 3600; now += 16) strand.step(now)
  assert.equal(strand.active, false)
  assert.deepEqual(strand.points, path)
})
