import assert from 'node:assert/strict'
import { test } from 'node:test'
import { scenes } from '../src/parade/catalog.js'
import { flamingoFrames } from '../src/parade/flamingoFrames.js'
import { framesFor } from '../src/parade/sceneFrames.js'
import { playSky } from '../src/parade/sky.js'

const sheet = await flamingoFrames(async (urls) => urls.map((src) => ({ src })))
const peak = { age: 0.18, pulse: 1, swing: 1, side: -1 }

function frame(id, p, key, reply = peak) {
  const scene = scenes.find((entry) => entry.id === id)
  const result = { props: [] }
  playSky({
    ...scene,
    w: 390,
    h: 484,
    floor: 325,
    size: 78,
    stop: 51,
    skyRoom: 191,
    p,
    time: (p * scene.duration) / 1000,
    tap: (target) => (target === key ? reply : undefined),
    cue(kind, at) {
      result.cue = at
    },
    prop(...args) {
      result.props.push(args)
    },
    sprite(key, actor, pose, ...placement) {
      result.sleigh = { pose, placement }
    },
    model(x, y, width, time, yaw, pitch, roll, alpha, bank, focus) {
      result.model = { path: [x, y, width, time], yaw, pitch, roll, focus }
      if (id === 'flamingo-dive') return sheet.frame(time, roll, focus)
    },
  })
  return result
}

test('Santa nods or waves without breaking stride, including beside the scout', () => {
  for (const id of ['santa-gift', 'santa-bells', 'santa-star', 'flamingo-santa']) {
    const poses = framesFor('santa', id)
    for (let i = 0; i <= 100; i++) {
      const normal = frame(id, i / 100)
      const tapped = frame(id, i / 100, 'sleigh')
      assert.ok(poses.includes(tapped.sleigh.pose))
      assert.equal(tapped.sleigh.pose % 4, normal.sleigh.pose % 4)
      const first = id === 'santa-gift' ? 14 : 18
      assert.ok(tapped.sleigh.pose >= first && tapped.sleigh.pose < first + 4)
      assert.deepEqual(tapped.sleigh.placement, normal.sleigh.placement)
      assert.deepEqual(tapped.props, normal.props)
      assert.deepEqual(tapped.model, normal.model)
    }
  }
})

test('A wing dip leaves the route, the other actor and every delivery alone', () => {
  for (const id of [
    'flamingo-glide',
    'flamingo-santa',
    'flamingo-dive',
    'airmail-loop',
    'airmail-letter',
  ]) {
    for (let i = 0; i <= 100; i++) {
      const p = i / 100
      const normal = frame(id, p)
      const tapped = frame(id, p, 'model')
      assert.deepEqual(tapped.model.path, normal.model.path)
      assert.notDeepEqual(tapped.model, normal.model)
      assert.deepEqual(tapped.sleigh, normal.sleigh)
      assert.deepEqual(tapped.props, normal.props)
      if (id === 'flamingo-dive' && p >= normal.cue) {
        assert.equal(tapped.model.focus.y, normal.model.focus.y)
        assert.equal(tapped.model.roll, normal.model.roll)
      }
      assert.deepEqual(frame(id, p, 'model', { ...peak, pulse: 0, swing: 0 }), normal)
    }
  }
})
