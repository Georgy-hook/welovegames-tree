import assert from 'node:assert/strict'
import { test } from 'node:test'
import { playCat } from '../src/parade/cat.js'
import { playForest } from '../src/parade/forest.js'

function frame(id, p, key, side = 1, pulse = 1) {
  const actors = {},
    props = {},
    feet = {}
  const stage = {
    id,
    p,
    time: p * 9,
    size: 100,
    floor: 460,
    stop: 235,
    w: 960,
    h: 540,
    treeWidth: 350,
    side: 'right',
    slope: (x) => 0.14 * x,
    game: { isConnected: false },
    tap: (k) => (k === key ? { age: pulse ? 0.1 : 0.8, pulse, swing: pulse, side } : undefined),
    cue() {},
    ground(k, x, y, d, lift, opacity, lane) {
      feet[k] = { x, y, lift, lane }
    },
    sprite(k, actor, pose, x, y, d, angle, opacity, face, lane) {
      actors[k] = { pose, x, y, d, angle, face, lane }
    },
    prop(k, art, x, y, d, angle, opacity, lane, face) {
      props[k] = { x, y, d, angle, lane, face }
    },
  }
  if (id.startsWith('cat-')) playCat(stage)
  else playForest(stage)
  return { actors, props, feet }
}

test('Each tap moves the selected guest, preserving scale, support and the final pose', () => {
  for (const [id, p, key] of [
    ['elf-juggle', 0.32, 'hero'],
    ['elf-gifts', 0.37, 'hero'],
    ['fox-star', 0.51, 'hero'],
    ['fox-hide', 0.38, 'snowman'],
    ['rabbit-leaf', 0.42, 'bunny'],
    ['cat-paw', 0.38, 'kitten'],
    ['penguin-bells', 0.3, 'skater'],
  ]) {
    const before = frame(id, p)
    const body = (f) => f.actors[key] ?? f.props[key]
    for (const side of [-1, 1]) {
      const after = frame(id, p, key, side)
      assert.notEqual(body(before).angle, body(after).angle, id)
      assert.equal(body(before).d, body(after).d, id)
      for (const dim of ['x', 'y', 'lift', 'lane'])
        assert.ok(Math.abs(before.feet[key][dim] - after.feet[key][dim]) < 1e-6, id + ' ' + dim)
      assert.deepEqual(frame(id, p, key, side, 0), before, id)
    }
  }
})

test('A tap cannot move the kitten away from its glass contact or pull the letter or leaf after release', () => {
  for (const [id, p] of [
    ['cat-paw', 0.52],
    ['cat-chase', 0.24],
    ['cat-chase', 0.76],
  ])
    assert.deepEqual(frame(id, p, 'kitten'), frame(id, p))
  for (const [id, p, key] of [
    ['elf-mail', 0.37, 'hero'],
    ['fox-star', 0.5, 'hero'],
    ['rabbit-leaf', 0.42, 'bunny'],
  ])
    assert.notDeepEqual(frame(id, p, key).props, frame(id, p).props, id)
  for (const [id, p, key] of [
    ['elf-mail', 0.46, 'hero'],
    ['elf-mail', 0.51, 'hero'],
    ['rabbit-leaf', 0.49, 'bunny'],
  ])
    assert.deepEqual(frame(id, p, key).props, frame(id, p).props, id)
})

test('Snowman winks around its stationary base, independently of the fox', () => {
  const original = frame('fox-hide', 0.38)
  const touched = frame('fox-hide', 0.38, 'snowman')
  assert.deepEqual(touched.actors, original.actors)
  assert.equal(touched.props.snowman.face, 0)
  const { x, y, d, angle } = touched.props.snowman
  const r = (angle * Math.PI) / 180
  assert.ok(Math.abs(x - (d * (3 * Math.cos(r) + 154 * Math.sin(r))) / 320 - 235) < 1e-6)
  assert.ok(Math.abs(y - (d * (3 * Math.sin(r) - 154 * Math.cos(r))) / 320 - 460) < 1e-6)
  assert.deepEqual(frame('fox-hide', 0.38, 'hero').props, original.props)
})

test('The two runners accept independent taps in the same overtake', () => {
  const id = 'penguin-race'
  const p = 0.25
  const start = frame(id, p).actors
  for (const key of ['skater', 'bunny']) {
    const other = key === 'skater' ? 'bunny' : 'skater'
    const after = frame(id, p, key).actors
    assert.deepEqual(after[other], start[other])
    assert.notEqual(after[key].angle, start[key].angle)
  }
})
