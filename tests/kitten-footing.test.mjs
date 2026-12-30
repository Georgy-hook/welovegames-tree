import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { playCat } from '../src/parade/cat.js'
import { replyAt } from '../src/parade/replies.js'

const layouts = [
  { w: 390, size: 67, stop: 48, treeWidth: 322 },
  { w: 844, size: 45, stop: 158, treeWidth: 345 },
  { w: 1366, size: 94, stop: 443, treeWidth: 368, rail: 86 },
]
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, a + ' vs ' + b)
function act(id, layout, side, hit) {
  let cat, foot, ball
  const screen = (x) => (side === 'left' ? x : layout.w - x)
  const slope = (x) => 24 * Math.sin(x / 64)
  const stage = {
    id,
    side,
    ...layout,
    hit,
    h: 500,
    floor: 420,
    slope,
    game: { fieldCamera: { detail: true } },
    struck: true,
    cue() {},
    ground(key, x, y, width, lift, opacity, lane) {
      if (key === 'kitten') foot = { x, y, lift, lane }
    },
    sprite(key, actor, pose, x, y, width, angle, opacity, facing, lane) {
      const rad = (angle * Math.PI) / 180
      cat = {
        pose,
        lane,
        at(u, v) {
          const dx = ((u - 160) * width * facing) / 320,
            dy = ((v - 160) * width) / 320
          return [
            x + dx * Math.cos(rad) - dy * Math.sin(rad),
            y + dx * Math.sin(rad) + dy * Math.cos(rad) + slope(screen(lane)),
          ]
        },
      }
    },
    prop(key, art, x, y, width, angle, opacity, lane) {
      const rad = (angle * Math.PI) / 180
      ball = {
        lane,
        pixel(u, v) {
          const dx = ((u - x) * 314) / width,
            dy = ((v - y - slope(screen(lane))) * 314) / width
          return [
            157 + dx * Math.cos(rad) + dy * Math.sin(rad),
            157 - dx * Math.sin(rad) + dy * Math.cos(rad),
          ]
        },
      }
    },
  }
  return (p, tap) => {
    foot = undefined
    stage.tap = () => tap
    stage.p = p
    playCat(stage)
    return { cat, foot, ball }
  }
}

test('a tap cannot roll a planted kitten through the snow, even on landing', async () => {
  const soles = new Map()
  for (const id of ['cat-ambush', 'cat-chase', 'cat-paw'])
    for (const layout of layouts)
      for (const side of ['left', 'right']) {
        const run = act(id, layout, side)
        const scale = layout.size / 320
        for (const tap of [undefined, replyAt(0.145, -1), replyAt(0.145, 1), replyAt(0.545, 1)])
          for (let i = 0; i < 250; i++) {
            const { cat, foot } = run(i / 250, tap)
            if (!foot || foot.lift) continue
            if (!soles.has(cat.pose)) {
              const opaque = await alpha('parade/cat/' + cat.pose)
              const points = []
              for (let x = 0; x < 320; x++) {
                let y = 319
                while (y >= 0 && opaque(x, y) < 128) y--
                if (y >= 0) points.push([x + 0.5, y + 1])
              }
              soles.set(cat.pose, points)
            }
            const lane = side === 'left' ? foot.lane : layout.w - foot.lane
            const floor = foot.y + 24 * Math.sin(lane / 64)
            let bottom = -Infinity
            for (const [x, y] of soles.get(cat.pose)) bottom = Math.max(bottom, cat.at(x, y)[1])
            const depth = (bottom - floor) / scale
            assert.ok(Math.abs(depth) < 3, [id, cat.pose, i, depth].join(' '))
          }
      }
})

async function alpha(path) {
  const file = fileURLToPath(new URL('../public/' + path + '.webp', import.meta.url))
  const { data, info } = await sharp(file)
    .extractChannel('alpha')
    .raw()
    .toBuffer({ resolveWithObject: true })
  return (x, y) => data[Math.floor(y) * info.width + Math.floor(x)]
}

test('A tap at the ends of the high jump cannot push either foot into the snow', () => {
  const layout = layouts[2]
  for (const side of ['left', 'right']) {
    const run = act('cat-ambush', layout, side)
    for (const tap of [replyAt(0.145, -1), replyAt(0.145, 1)]) {
      const seen = new Set()
      for (let i = 4900; i < 6500; i++) {
        const { cat, foot } = run(i / 10000, tap)
        if (![55, 27].includes(cat.pose) || foot.lift <= 0 || foot.lift > layout.size * 0.04) continue
        const floor = foot.y + 24 * Math.sin((side === 'left' ? foot.lane : layout.w - foot.lane) / 64)
        const points =
          cat.pose === 55
            ? [
                [180, 299],
                [86, 298],
              ]
            : [
                [193, 300],
                [246, 297],
              ]
        for (const [x, y] of points) {
          const depth = ((cat.at(x, y)[1] - floor) * 320) / layout.size
          assert.ok(depth < 1, cat.pose + ' ' + i + ' ' + depth)
        }
        seen.add(cat.pose)
      }
      assert.equal(seen.size, 2)
    }
  }
})

test('the opaque toe touches the visible rim of the rolling glass even half a frame out at 12 Hz', async () => {
  const glass = await alpha('art/toy1')
  for (const [id, duration, tap, pose, u, v] of [
    ['cat-chase', 6.4, 0.24, 14, 295, 269],
    ['cat-chase', 6.4, 0.76, 14, 295, 269],
    ['cat-paw', 8.1, 0.52, 23, 292, 281],
  ]) {
    const toe = await alpha('parade/cat/' + pose)
    assert.ok(toe(u, v) >= 128)
    for (const layout of layouts)
      for (const side of ['left', 'right']) {
        const run = act(id, layout, side)
        for (const dt of [-0.5, 0, 0.5]) {
          const { cat, ball } = run(tap + dt / (duration * 12))
          assert.equal(cat.pose, pose)
          near(cat.lane, ball.lane)
          const [x, y] = ball.pixel(...cat.at(u, v))
          assert.ok(
            glass(x, y) >= 128 && glass(x - 6, y) < 128,
            'contact too shallow or too deep at ' + [x, y],
          )
        }
      }
  }
})

test('the last running footprint is held through a standing reach and the pivot', async () => {
  const toe = await alpha('parade/cat/10')
  assert.ok(toe(275, 63) >= 128 && toe(275, 62) < 128)
  const hit = { x: 106, floor: 390, size: 80, rise: 0 }
  const run = act('cat-paw', layouts[0], 'left', hit)
  for (const p of [0.289, 0.29, 0.35, 0.42, 0.45, 0.48, 0.52, 0.56, 0.58, 0.63, 0.69, 0.721]) {
    const { foot } = run(p)
    near(foot.x, hit.x)
    near(foot.lane, hit.x)
    near(foot.lift, 0)
  }
  for (const dt of [-0.5, 0, 0.5]) {
    const { cat } = run(0.52 + dt / (12 * 8.1))
    assert.equal(cat.pose, 10)
    const [x, y] = cat.at(275, 63)
    near(x, hit.x + (115 * hit.size) / 320)
    near(y, hit.floor - (236 * hit.size) / 320 + 24 * Math.sin(hit.x / 64))
  }
})

test('all three gaits sample the bank beneath the loaded paw', () => {
  for (const id of ['cat-paw', 'cat-ambush', 'cat-chase'])
    for (const layout of layouts)
      for (const side of ['left', 'right']) {
        const run = act(id, layout, side)
        let contacts = 0
        for (let i = 20; i < 280; i++) {
          const { cat, foot } = run(i / 288)
          if (foot.lift || cat.pose < 40 || cat.pose > 47) continue
          near(foot.x, foot.lane)
          near(foot.lane, cat.lane)
          contacts++
        }
        assert.ok(contacts > 10)
      }
})
