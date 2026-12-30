import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { hop, hurdles, leaf } from '../src/parade/rabbit.js'
import { rabbitSoles } from '../src/parade/rabbitSoles.js'
import { replyAt } from '../src/parade/replies.js'
import { visitorStop } from '../src/parade/visitorStop.js'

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
    sprite(key, actor, frame, x, y, d, deg, opacity, face, lane = x) {
      assert.equal(actor, 'rabbit')
      this.rabbit = { frame, x, y, d, deg, lane }
    },
    ground(key, x, y, width, lift, opacity, lane = x) {
      if (key === 'bunny') this.paw = { x, lift, lane }
    },
    prop(key, art, x, y, d, angle, opacity, originX = x) {
      if (art === 'leaf') this.stem = { x, y, d, angle, originX }
      else this.drifts[key] = { x, y, d }
    },
  }
}

test('each rabbit support meets the actual opaque bottom of that paw', async () => {
  for (const [frame, feet] of rabbitSoles.entries()) {
    const url = new URL(`../public/parade/rabbit/${frame}.webp`, import.meta.url)
    const alpha = await sharp(fileURLToPath(url)).extractChannel('alpha').raw().toBuffer()
    for (const [left, right, bottom] of feet) {
      let y = 320
      while (y > 0 && !alpha.subarray((y - 1) * 320 + left, (y - 1) * 320 + right).some((a) => a >= 128))
        y--
      assert.equal(bottom, y, 'frame ' + frame + ' pad ' + left)
      const center = Math.floor((left + right) / 2)
      const underPaw = Array.from({ length: 6 }, (_, i) => alpha[(bottom - 1 - i) * 320 + center])
      assert.ok(
        underPaw.some((a) => a >= 128),
        'missing paw under the shadow in frame ' + frame,
      )
    }
  }
})

test('A running bound looks ahead past the apex, lands on the front paws and shifts back', () => {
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
      if (t <= 0.1) launch.push(s.paw.x)
      else if (s.rabbit.frame === 4) {
        assert.ok(t > 0.93)
        assert.ok(Math.abs(s.paw.x - launch[0] - stride) < 1e-8)
      } else landing.push(s.paw.x)
    } else assert.ok(s.paw.lift > 0)
    if (t <= 0.6) assert.ok(s.rabbit.frame < 10)
    if (t >= 0.62 && t <= 0.93) assert.ok(s.rabbit.frame >= 10)
    if (t >= 0.95) assert.equal(s.rabbit.frame, 4)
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

test('On a phone neither the muzzle at take-off nor the hind feet on landing enter the snowball', async () => {
  const outlines = []
  for (let frame = 4; frame <= 15; frame++) {
    const url = new URL(`../public/parade/rabbit/${frame}.webp`, import.meta.url)
    const alpha = await sharp(fileURLToPath(url)).extractChannel('alpha').raw().toBuffer()
    const points = []
    for (let i = 0; i < alpha.length; i++) {
      if (alpha[i] < 128) continue
      if (alpha[i - 1] >= 128 && alpha[i + 1] >= 128 && alpha[i - 320] >= 128 && alpha[i + 320] >= 128)
        continue
      points.push([(i % 320) - 159.5, Math.floor(i / 320) - 159.5])
    }
    outlines[frame] = points
  }
  // The route bends steeply around crowded gifts on a narrow phone and
  // descends again near the cabinet after rotating into landscape.
  const ascent = {
    ...stage(320, 51.168, 41.74),
    side: 'right',
    slope: (x) => Math.min(20, Math.max(0, 0.72 * (x - 286))),
    tap: () => replyAt(0.145, -1),
  }
  const descent = {
    ...stage(844, 43.617, 259.71),
    side: 'right',
    slope: (x) => Math.min(65, Math.max(0, 0.87 * (286 - x))),
    tap: () => replyAt(0.145, 1),
  }
  for (const s of [stage(320, 51, 34), stage(360, 53.7, 40.3), stage(390, 67, 47), ascent, descent]) {
    const bank = (x) => s.slope?.(s.w - x) ?? 0
    for (let i = 0; i <= 1000; i++) {
      s.p = i / 1000
      hurdles(s)
      const { frame, x, y, d, deg } = s.rabbit
      const sin = (d / 320) * Math.sin((deg * Math.PI) / 180)
      const cos = (d / 320) * Math.cos((deg * Math.PI) / 180)
      for (const drift of Object.values(s.drifts)) {
        if (Math.abs(drift.x - x) > d) continue
        // The rotating 329px snowball extends up to 167.1px from centre.
        const radius = (drift.d * 167.1) / 329
        const dy0 = y + bank(s.rabbit.lane) - drift.y - bank(drift.x)
        for (const [u, v] of outlines[frame]) {
          const dx = x - drift.x + u * cos - v * sin
          const dy = dy0 + u * sin + v * cos
          assert.ok(dx * dx + dy * dy > radius * radius)
        }
      }
    }
  }
})

test('On a portrait bank both high jumps land with the eyes clear of the boughs and screen edge', () => {
  for (const side of ['left', 'right']) {
    const s = { ...stage(390, 67, 47), h: 501, top: 202, floor: 342, rail: 0, treeWidth: 322 }
    const horn = { left: 21, right: 88, bottom: 489 }
    Object.assign(s, visitorStop('rabbit-hurdles', side, s, { ...s, gramophone: horn }))
    let high = false
    const landings = []
    for (let frame = 0; frame < 1000; frame++) {
      s.p = frame / 1000
      hurdles(s)
      if (s.paw.lift > 0.6 * s.size) high = true
      if (!high || s.paw.lift > 0) continue
      const { x, d } = s.rabbit
      const eye = x + d * 0.215
      const edge = Math.min(eye, s.w - eye)
      assert.ok(edge > 3 && edge < s.w / 2 - 0.38 * s.treeWidth)
      landings.push(x)
      high = false
    }
    assert.equal(landings.length, 2)
    assert.ok(landings[0] < s.w / 2 && landings[1] > s.w / 2)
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

test('High leaps spot the snow or passing skater after the crest and recover before push-off', () => {
  const s = stage()
  for (const height of [0.68, 0.87, 1.275]) {
    const poses = [0.44, 0.48, 0.54, 0.58, 0.86, 0.92, 0.98].map((t) => {
      hop(s, 100, t, height)
      return s.rabbit.frame
    })
    assert.deepEqual(poses, [9, 9, 9, 10, 14, 15, 4])
  }
})

test('The rabbit follows the falling leaf, reacquires it after the sneeze and still checks the landing', () => {
  const s = stage()
  const at = (p) => {
    s.p = p
    leaf(s)
    return s.rabbit
  }
  assert.equal(at(0.28).frame, 17)
  assert.equal(at(0.36).frame, 16)
  assert.equal(at(0.56).frame, 17)
  // Six bounds from the mark to the far bank on this track.
  const chase = (phase) => at(0.585 + (0.415 * phase) / 6)
  assert.ok(chase(0.35).deg < -5)
  assert.equal(chase(0.5).frame, 9)
  assert.equal(chase(0.86).frame, 14)
  assert.equal(chase(0.98).frame, 4)
  assert.equal(at(1).frame, 4)
})

test('The leaf draws the gaze lower when it drifts downhill on either bank', () => {
  for (const side of ['left', 'right']) {
    const s = stage()
    s.side = side
    s.p = 0.585 + (0.415 * 0.35) / 6
    leaf(s)
    const flat = s.rabbit
    s.slope = (x) => 0.55 * (side === 'left' ? x : s.w - x)
    leaf(s)
    assert.equal(s.rabbit.frame, flat.frame)
    assert.ok(s.rabbit.deg > flat.deg + 1)
  }
})

test('A high take-off and landing roll over fixed prints even when the frame clock shifts', () => {
  for (const height of [0.35, 0.68, 0.87, 1.275]) {
    const s = stage()
    const stride = 1.44 * s.size
    for (const fps of [30, 60]) {
      for (const offset of [0, 0.5]) {
        for (let i = 0; i < fps; i++) {
          const t = (i + offset) / fps
          hop(s, 100 + t * stride, t, height, s.size, s.floor, 0, stride)
          if (s.paw.lift) continue
          const pad = s.rabbit.frame <= 5 ? -3.5 : 36.5
          const mark = 100 + (t >= 0.86 ? stride : 0) + (s.size * pad) / 320
          assert.ok(Math.abs(s.paw.x - mark) < 1e-8)
          assert.equal(s.rabbit.lane, s.paw.lane)
          assert.ok(Math.abs(s.paw.lane - (100 + (t >= 0.86 ? stride : 0))) < 1e-8)
        }
      }
    }
  }
})
