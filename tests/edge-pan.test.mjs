import test from 'node:test'
import assert from 'node:assert/strict'
import { projection } from '../src/tree/cameraMath.js'
import { edgePan } from '../src/tree/edgePan.js'

const view = { left: 47, top: 81, width: 360, height: 720 }
const camera = Object.freeze(projection(0.5, 880, { size: 1.68, page: 0.5 }))
const point = (x, y, box = view) => ({
  clientX: box.left + x * box.width,
  clientY: box.top + y * box.height,
})
const step = (x, y, pose = camera) => edgePan(pose, view, point(x, y), 1 / 60, 1)
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-10, x + ' != ' + y)

test('a held pointer travels from base to tip and back at a consistent speed', () => {
  for (const [width, height] of [
    [360, 720],
    [960, 420],
    [530, 195],
    [1680, 1100],
  ]) {
    const box = { ...view, width, height }
    let pose = projection(width / height, 880, { size: 1.68 })
    let baseline
    for (const fps of [60, 30, 120]) {
      for (const end of [1, 0]) {
        const at = point(0.5, end ? 0.03 : 0.97, box)
        let frames = 0
        while (pose.page !== end && frames < fps * 2) {
          const next = edgePan(pose, box, at, 1 / fps, frames / fps)
          assert.ok(end ? next.page > pose.page : next.page < pose.page)
          close(next.top, projection(width / height, 880, next).top)
          assert.equal(next.side, 0)
          pose = next
          frames++
        }
        assert.equal(pose.page, end)
        assert.equal(edgePan(pose, box, at, 1 / fps, 2), null)
        const elapsed = frames / fps
        baseline ??= elapsed
        assert.ok(elapsed >= 0.6 && elapsed <= 1.6)
        assert.ok(Math.abs(elapsed - baseline) <= 1 / 30)
      }
    }
  }
})

test('centre, hidden field, unzoomed tree and excursions past the margin stay still', () => {
  for (const x of [0.17, 0.5, 0.83]) for (const y of [0.17, 0.5, 0.83]) assert.equal(step(x, y), null)
  assert.equal(step(0, 0, projection(0.5, 880)), null)
  assert.equal(edgePan(camera, { ...view, height: 0 }, point(0, 0), 0.016, 1), null)
  assert.equal(edgePan(camera, view, point(0, 0), 0, 1), null)
  assert.deepEqual(step(-10 / view.width, 0), step(0, 0))
  assert.equal(step(-25 / view.width, 0), null)
  assert.equal(step(0.99, 1 + 25 / view.height), null)
})

test('acceleration is gentle, pressure is proportional and long stalls cannot skip the tree', () => {
  const edge = point(0.5, 0.03)
  const first = edgePan(camera, view, edge, 1 / 60, 0)
  const early = edgePan(camera, view, edge, 1 / 60, 0.1)
  const full = step(0.5, 0.03)
  assert.ok(first.top > camera.top && early.top > first.top && full.top > early.top)
  assert.ok(full.top > step(0.5, 0.09).top)
  assert.ok(edgePan(camera, view, edge, 5, 5).top - camera.top <= 0.041)
})

test('diagonal velocity is bounded and either axis continues when the other reaches a stop', () => {
  const diagonal = step(1, 0)
  const dx = (diagonal.side - camera.side) * camera.size * 0.8
  const dy = diagonal.top - camera.top
  assert.ok(dx > 0 && dy > 0)
  close(Math.hypot(dx, dy), step(0.5, 0).top - camera.top)
  for (const sign of [-1, 1]) {
    const x = sign === 1 ? 1 : 0
    const near = { ...camera, side: sign * (camera.travel - 0.0001) }
    const at = step(x, 0.5, near)
    assert.equal(at.side, sign * camera.travel)
    assert.equal(step(x, 0.5, at), null)
    close(step(x, 0, at).top, step(0.5, 0, at).top)
    const flat = { ...camera, span: 0, page: 0 }
    assert.deepEqual(step(x, 0, flat), step(x, 0.5, flat))
  }
})

test('manual framing can reach a bank, but automatic pan stops at the last branch', () => {
  const overview = projection(1.7, 170)
  const centered = projection(1.7, 170, { size: 1.12 })
  assert.ok(centered.size > overview.size && centered.half > 0.5)
  assert.ok(centered.travel > 0)
  assert.equal(step(1, 0.5, centered), null)
  for (const sign of [-1, 1]) {
    const bank = { ...centered, side: sign * centered.travel }
    assert.equal(step(sign > 0 ? 1 : 0, 0.5, bank), null)
    const back = step(sign > 0 ? 0 : 1, 0.5, bank)
    assert.ok(Math.abs(back.side) < Math.abs(bank.side))
    assert.ok(Math.abs(back.side - bank.side) < 0.02)
    assert.equal(step(0.5, 0, bank).side, bank.side)
  }
})

test('a custom tinsel frame keeps its own fit, span and offset', () => {
  const editor = { ...camera, size: 2, fit: 1.05, span: 0.95, top: -0.33, page: 0.5 }
  const next = step(0.5, 0, editor)
  const { size, fit, span } = next
  assert.deepEqual({ size, fit, span }, { size: 2, fit: 1.05, span: 0.95 })
  close(next.top, editor.top + (next.page - editor.page) * editor.span)
})
