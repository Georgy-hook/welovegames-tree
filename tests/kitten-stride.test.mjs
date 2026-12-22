import test from 'node:test'
import assert from 'node:assert/strict'
import { playCat } from '../src/parade/cat.js'

const phone = { w: 390, size: 67, stop: 48, treeWidth: 322 }
const wide = { w: 1366, size: 94, stop: 443, treeWidth: 368, rail: 86 }

function scene(id, layout = phone) {
  let cat, paw, ball
  const stage = {
    id,
    h: 500,
    floor: 420,
    game: { isConnected: false },
    ...layout,
    cue() {},
    sprite(key, actor, pose, x, y, width, angle, opacity, facing, lane) {
      const rad = (angle * Math.PI) / 180
      cat = {
        x,
        y,
        pose,
        width,
        facing,
        lane,
        point(px, py) {
          const u = ((px - 160) * width * facing) / 320
          const v = ((py - 160) * width) / 320
          return [x + u * Math.cos(rad) - v * Math.sin(rad), y + u * Math.sin(rad) + v * Math.cos(rad)]
        },
      }
    },
    ground(key, x, y, width, lift, opacity, lane) {
      if (key === 'kitten') paw = { x, y, lift, lane }
    },
    prop(key, asset, x, y, width, angle, opacity, lane) {
      const rad = (angle * Math.PI) / 180
      const loop = (25 * width) / 314
      ball = {
        x: x - loop * Math.sin(rad),
        y: y + loop * Math.cos(rad),
        radius: (117 * width) / 314,
        lane,
      }
    },
  }
  return (p) => {
    stage.p = p
    playCat(stage)
    return { cat, paw, ball }
  }
}

function near(a, b) {
  assert.ok(Math.abs(a - b) < 1e-6, `${a} vs ${b}`)
}

test('A planted paw stays in one footprint through compression, even on a bend', () => {
  for (const layout of [phone, wide]) {
    const run = scene('cat-chase', layout)
    let previous
    const supports = new Set()
    for (let i = 0; i <= 1600; i++) {
      const { cat, paw } = run(i / 1600)
      const frame = cat.pose >= 28 ? cat.pose - 16 : cat.pose
      const toe = { 15: 212, 16: 178, 17: 158, 18: 119, 12: 80 }[frame]
      if (!toe) {
        previous = null
        assert.ok(paw.lift > 0)
        continue
      }
      const [x, y] = cat.point(toe, 299)
      near(x, paw.x)
      near(y, paw.y)
      near(cat.lane, paw.lane)
      const fore = frame >= 15 && frame <= 17
      if (previous?.fore === fore) {
        near(x, previous.paw.x)
        near(cat.lane, previous.paw.lane)
        if (previous.frame !== frame) supports.add(frame)
      }
      previous = { fore, paw, frame }
    }
    assert.deepEqual([...supports].sort(), [12, 16, 17])
  }
})

test('The leading paw meets the glass, then the chin follows the bounce', () => {
  for (const layout of [phone, wide, { w: 844, size: 45, stop: 158 }]) {
    const chase = scene('cat-chase', layout)
    for (const tap of [0.24, 0.76]) {
      const { cat, ball } = chase(tap)
      assert.equal(cat.pose, 14)
      near(cat.lane, ball.lane)
      const [x, y] = cat.point(295, 269)
      const [noseX, noseY] = cat.point(281, 218)
      assert.ok(Math.hypot(x - ball.x, y - ball.y) <= ball.radius)
      assert.ok(Math.hypot(noseX - ball.x, noseY - ball.y) > ball.radius)
      assert.ok(chase(tap + 0.08).cat.pose >= 28)
      assert.ok(chase(tap + 0.18).cat.pose < 20)
    }
    const spare = scene('cat-paw', layout)(0.52)
    assert.equal(spare.cat.pose, 23)
    near(spare.ball.lane, spare.cat.lane)
    const [x, y] = spare.cat.point(292, 281)
    assert.ok(Math.hypot(x - spare.ball.x, y - spare.ball.y) <= spare.ball.radius)
  }
})

test('Look down over the snowball, land clear of the tree and turn on the planted paw', () => {
  for (const layout of [phone, wide]) {
    const play = scene('cat-ambush', layout)
    const peak = play(0.57)
    assert.equal(peak.cat.pose, 25)
    assert.ok(peak.paw.lift > peak.cat.width * 0.5)
    assert.equal(play(0.6).cat.pose, 26)
    const landing = play(0.65)
    assert.equal(landing.cat.pose, 27)
    assert.equal(landing.paw.lift, 0)
    assert.ok(landing.cat.x + landing.cat.width * 0.4 < layout.w / 2 - layout.treeWidth * 0.39)
    const pivot = [0.69, 0.7, 0.72, 0.73, 0.74].map(play)
    assert.deepEqual(
      pivot.map(({ cat }) => cat.pose),
      [36, 37, 38, 37, 39],
    )
    for (const { cat, paw } of pivot) {
      near(paw.x, pivot[0].paw.x)
      near(cat.lane, pivot[0].cat.lane)
      assert.equal(paw.lift, 0)
    }
  }
})

test('A high pendant gets a jump and a downward glance, a low one gets a planted stretch', () => {
  for (const clearance of [65, 110]) {
    const bottom = 390 - clearance + 0.205 * 32
    const toy = {
      getBoundingClientRect: () => ({ left: 120, bottom, width: 30, height: 32 }),
      closest: () => null,
    }
    const root = {
      contains: (element) => element === toy,
      getBoundingClientRect: () => ({ left: 72, top: 0, bottom: 400, width: 300, height: 400 }),
    }
    const play = scene('cat-paw', {
      w: 444,
      size: 100,
      stop: 68,
      side: 'left',
      local: (p) => p,
      layer: { dataset: {} },
      game: { querySelector: () => root },
      target: toy,
    })
    const reach = play(0.52)
    assert.equal(reach.cat.pose, 10)
    const [x, y] = reach.cat.point(275, 63)
    near(x, 120 + 0.33 * 30)
    near(y, 390 - clearance)
    if (clearance === 65) {
      near(reach.paw.lift, 0)
      assert.equal(play(0.56).cat.pose, 9)
    } else {
      assert.ok(reach.paw.lift > 30)
      assert.equal(play(0.56).cat.pose, 26)
      assert.equal(play(0.58).cat.pose, 27)
    }
    near(play(0.6).paw.lift, 0)
  }
})
