import { test } from 'node:test'
import assert from 'node:assert/strict'
import { coverCeramic, coverPose } from '../src/tree/figureCover.js'

function ceramic(figure = 'lamb') {
  const mask = { width: 92, height: 126 }
  const draws = []
  const props = new Map()
  const ctx = {
    fillRect() {},
    drawImage(source, x, y) {
      draws.push({ source, x, y, op: this.globalCompositeOperation })
    },
  }
  const frost = {
    width: 0,
    height: 0,
    parentElement: { dataset: { figure } },
    dataset: {},
    style: {
      setProperty: (key, n) => props.set(key, n),
      removeProperty: (key) => props.delete(key),
    },
    getContext(type) {
      assert.equal(type, '2d')
      return ctx
    },
  }
  return { draws, mask, frost, props, shadow: { firstElementChild: mask } }
}

test('Ceramic cover uses the latest pose even if the image arrived after the storm', () => {
  const part = ceramic()
  const { draws, mask, frost } = part
  mask.width = 0
  coverCeramic(part, 0.6)
  assert.equal(draws.length, 0)
  mask.width = 92
  coverPose(mask, frost)
  assert.equal(frost.height, mask.height)
  assert.equal(frost.width, mask.width)
  assert.equal(draws[0].op, 'copy')
  assert.equal(draws.at(-1).op, 'destination-in')
  assert.ok(draws.every(({ source }) => source === mask))
  const copies = draws.length
  coverCeramic(part, 0.601)
  assert.equal(draws.length, copies)
  const turned = { width: 91, height: 126 }
  coverPose(turned, frost)
  assert.equal(frost.width, turned.width)
  assert.equal(draws.length, copies * 2)
  assert.ok(draws.slice(copies).every(({ source }) => source === turned))
})

test('A tap clears one gnome without allocating buffers in clear weather or changing its neighbour', () => {
  const first = ceramic('gnome')
  const second = ceramic('gnome2')
  coverCeramic(first, 0)
  coverPose(first.mask, first.frost)
  assert.equal(first.draws.length, 0)
  coverCeramic(first, 1)
  coverCeramic(second, 1)
  const last = first.draws.length
  coverCeramic(first, 0)
  coverPose(first.mask, first.frost)
  assert.equal(first.draws.length, last)
  assert.equal(first.props.size, 0)
  assert.equal(first.frost.width, 0)
  assert.equal(first.frost.height, 0)
  assert.equal(first.frost.dataset.covered, undefined)
  assert.equal(second.frost.dataset.covered, '1')
  assert.equal(second.frost.height, 126)
  coverCeramic(first, 0.1)
  assert.ok(first.draws.length > last)
  assert.equal(first.frost.dataset.covered, '0.1')
})

test('Vertical exposure grows with snowfall, with a shallower cap over the frog eyes', () => {
  function depth(id, amount) {
    const part = ceramic(id)
    coverCeramic(part, amount)
    return part.draws.find(({ op }) => op === 'destination-out').y / part.mask.height
  }
  const peak = depth('gnome', 1)
  assert.ok(depth('frog', 1) < peak * 0.55)
  assert.ok(depth('gnome', 0.25) < depth('gnome', 0.75))
  assert.equal(depth('gnome', 1.1), peak)
})
