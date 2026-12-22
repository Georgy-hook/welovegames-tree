import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hop, hurdles, leaf } from '../src/parade/rabbit.js'

function stage(w = 1366, size = 105, stop = 441) {
  return {
    w,
    stop,
    size,
    floor: 500,
    cues: [],
    drifts: {},
    cue(id, when) {
      if (this.p >= when && !this.cues.includes(id)) this.cues.push(id)
    },
    sprite(key, actor, frame, x, y, d, deg) {
      assert.equal(actor, 'rabbit')
      this.rabbit = { frame, x, y, d, deg }
    },
    ground(key, x, y, width, lift) {
      if (key === 'bunny') this.paw = { x, lift }
    },
    prop(key, art, x, y, d, angle, opacity, originX = x) {
      if (art === 'leaf') this.stem = { x, y, d, angle, originX }
      else this.drifts[key] = { x, d }
    },
  }
}

test('A bound plants the hind feet, looks down before the apex and lands on the front paws', () => {
  const s = stage()
  const frames = new Set()
  const launch = []
  const landing = []
  for (let i = 0; i <= 120; i++) {
    const t = i / 120
    const stride = 1.53 * s.size
    hop(s, 100 + t * stride, t, 0.39, s.size, s.floor, 0, stride)
    frames.add(s.rabbit.frame)
    if (t <= 0.1 || t >= 0.86) {
      assert.equal(s.paw.lift, 0)
      const contact = t <= 0.1 ? launch : landing
      contact.push(s.paw.x)
    } else assert.ok(s.paw.lift > 0)
    if (t >= 0.46 && t <= 0.9) assert.ok(s.rabbit.frame >= 10)
  }
  assert.equal(frames.size, 12)
  // Allow the round paw to roll from pad to toe, never to skid a stride.
  for (const contact of [launch, landing]) {
    assert.ok(Math.max(...contact) - Math.min(...contact) < s.size * 0.025)
  }
  assert.ok(launch[0] < 100 && landing[0] > 100 + 1.53 * s.size)
})

test('Both obstacles are cleared on compact, wide and portrait tracks', () => {
  for (const s of [stage(), stage(320, 51, 34), stage(390, 67, 47), stage(844, 45, 202)]) {
    const crossed = new Set()
    for (let i = 0; i <= 600; i++) {
      s.p = i / 600
      hurdles(s)
      for (const [key, { x, d }] of Object.entries(s.drifts)) {
        if (Math.abs(s.rabbit.x - x) < 0.16 * s.size) {
          assert.ok(s.paw.lift > d)
          crossed.add(key)
        }
      }
    }
    assert.equal(crossed.size, 2)
    assert.deepEqual(s.cues, ['frost'])
  }
})

test('The leaf follows the raised nose on a sloped path and releases on the sneeze', () => {
  const s = stage()
  const noses = { 16: [271, 150], 17: [263, 134], 18: [252, 128] }
  for (const p of [0.42, 0.45, 0.48]) {
    s.p = p
    leaf(s)
    const { frame, x, y, d, deg } = s.rabbit
    const [u, v] = noses[frame]
    assert.ok(Math.abs(deg) < 1e-8)
    assert.ok(Math.abs(s.stem.originX - x) < 1e-8)
    assert.ok(Math.abs(x + ((u - 160) * d) / 320 - (s.stem.x - (90.5 * s.stem.d) / 248)) < 1e-8)
    assert.ok(Math.abs(y + ((v - 160) * d) / 320 - (s.stem.y + (106 * s.stem.d) / 248)) < 1e-8)
  }
  assert.equal(s.cues.length, 0)
  const caught = s.stem
  s.p = 0.51
  leaf(s)
  assert.equal(s.rabbit.frame, 19)
  assert.deepEqual(s.cues, ['wave'])
  assert.ok(s.stem.y < caught.y)
  const skipped = stage()
  skipped.p = s.p
  leaf(skipped)
  assert.deepEqual(skipped.stem, s.stem)
})
