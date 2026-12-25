import { test } from 'node:test'
import assert from 'node:assert/strict'
import { growth } from '../src/tree/growth.js'
import { createThreadContact } from '../src/tree/tinselContact.js'
import { branchHooks, strandAnchors, tinselPath } from '../src/tree/tinselPath.js'
import { createStrand } from '../src/tree/tinselPhysics.js'

const span = (x, z = 10, front = true) =>
  Array.from({ length: 11 }, (_, i) => ({ x: x + i - 5, y: 40, z, front }))
const glass = (x = 0, id = 'ball') => ({
  id,
  x,
  y: 40,
  z: 10,
  r: 2,
  mount: { size: 4.5, x, y: 42.6, z: 10, pin: 10 },
})

test('sliding the cord behind glass preserves the rest curve and releases its load', () => {
  const path = span(0)
  const solver = createThreadContact()
  const ball = glass()
  const fitted = solver.fit(path, [ball], 'ribbon', 1.4, 0)
  assert.ok(ball.lift > 0)
  assert.ok(fitted[5].z < path[5].z)
  assert.deepEqual(path, span(0))
  const rest = structuredClone(fitted)
  for (let n = 1; n <= 8; n++) assert.deepEqual(solver.fit(path, [ball], 'ribbon', 1.4, n * 20), rest)
  assert.equal(solver.fit(path, [], 'ribbon', 1.4, 180), path)
  assert.equal(ball.lift, 0)
})

test('a fast sweep across the face hits once and a later opposite stroke works too', () => {
  const solver = createThreadContact()
  const hits = []
  function sweep(x, time) {
    solver.fit(span(x), [glass()], 'foil', 1, time, true, (_, hit) => hits.push(hit.side))
  }
  sweep(-15, 0)
  sweep(15, 40)
  sweep(-15, 80)
  sweep(15, 120)
  assert.deepEqual(hits, [1])
  sweep(-15, 500)
  assert.deepEqual(hits, [1, -1])
})

test('a rear turn, idle motion or a returning pendulum cannot trigger another swing', () => {
  const solver = createThreadContact()
  const fit = (path, body, pulling = true) =>
    solver.fit(path, [body], 'beads', 1, 0, pulling, () => assert.fail('unexpected impulse'))
  fit(span(-15, 10, false), glass())
  fit(span(15, 10, false), glass())
  fit(span(15, -12), glass())
  fit(span(-15, -12), glass())
  fit(span(-15), glass())
  fit(span(0), glass(), false)
  fit(span(0), glass(-5))
  fit(span(0), glass(5))
})

test('first carried frame keeps the identity and direction of the ornament across the swap', () => {
  const solver = createThreadContact()
  const hits = []
  const path = span(0)
  solver.fit(path, [glass(-17)], 'ribbon', 2, 0)
  const carried = { ...glass(17, 'preview'), source: 'ball' }
  solver.fit(path, [carried], 'ribbon', 2, 55, false, (_, hit) => hits.push(hit))
  assert.equal(hits.length, 1)
  assert.equal(hits[0].held, true)
  assert.ok(hits[0].dx < 0)
  const strand = createStrand()
  const slot = 5
  strand.fit(path, [{ slot: 3 }, { slot: 7 }], false)
  strand.brush({ ...hits[0], i: slot })
  strand.step(0)
  strand.step(32)
  assert.ok(strand.points[slot].x > path[slot].x)
  for (const i of [1, 2, 3, 7, 8, 9]) assert.deepEqual(strand.points[i], path[i])
})

test('hints avoid faces, preserve saved knots and retain a hollow grip even on a packed crown', () => {
  const tree = growth({ seed: 3821, species: 'fir', height: 350, color: 'green' })
  const path = tinselPath(tree, { turns: 3, sag: 60, phase: 110 })
  const handles = strandAnchors(path)
  const grip = handles[0]
  const face = { ...grip, radius: 4 }
  assert.ok(!strandAnchors(path, [], [face]).some((h) => h.slot === grip.slot))
  assert.ok(
    strandAnchors(path, [grip], [face]).some((h) => h.slot === grip.slot && h.covered && h.pinned),
  )
  const full = [{ x: 50, y: 50, radius: 100 }]
  const fallback = strandAnchors(path, [], full)
  assert.ok(fallback.length && fallback.every((h) => h.covered))
  const targets = branchHooks(tree, fallback[0], fallback, undefined, full)
  assert.equal(targets.length, 1)
  assert.ok(targets[0].covered)
})
