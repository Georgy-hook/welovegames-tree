import { test } from 'node:test'
import assert from 'node:assert/strict'
import { growth, growthFrame } from '../src/tree/growth.js'
import { deflection } from '../src/tree/sway.js'

test('A tap sets velocity, not position. Pendants swing both ways and settle.', () => {
  for (const length of [0.087, 0.102, 0.112, 0.147]) {
    const angle = (t) => deflection(t, length, 1.35)
    assert.equal(angle(0), 0)
    assert.ok(Math.abs(angle(1e-6) / 1e-6 - 1.35) < 0.00001)
    assert.ok(angle(0.15) > 0)
    assert.ok(angle(0.55) < 0)
    assert.equal(angle(0.3), -deflection(0.3, length, -1.35))
    for (let i = 0; i < 54; i++) assert.ok(Math.abs(angle(i / 30)) < 0.14)
    assert.ok(Math.abs(angle(1.8)) < 0.002)
  }
  assert.ok(deflection(0.35, 0.147, 1) > deflection(0.35, 0.087, 1))
})

test('Growth keeps the leader still and carries old boughs to the next whorl', () => {
  const tree = (height) => growth({ seed: 734, height, species: 'spruce', color: 'green' })
  const start = tree(120)
  const end = tree(130)
  assert.ok(end.branches.length > start.branches.length)
  const frame = growthFrame(start, end, 0.5)
  assert.equal(frame.branches.at(-1), end.branches.at(-1))
  assert.equal(growthFrame(start, end, 1), end)
  for (const [i, b] of start.branches.slice(0, -1).entries()) {
    const current = frame.branches[i]
    assert.equal(current.yaw, b.yaw)
    assert.equal(current.pitch, b.pitch)
    assert.ok(Math.abs(current.length - (b.length + end.branches[i].length) / 2) < 1e-8)
    assert.ok(Math.abs(current.origin - (b.origin + end.branches[i].origin) / 2) < 1e-8)
  }
  assert.ok(frame.branches.every(({ length }) => Number.isFinite(length) && length > 0))
})
