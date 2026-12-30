import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { fileURLToPath } from 'node:url'
import { onPath } from '../src/parade/clearing.js'
import { playCat } from '../src/parade/cat.js'
import { passParcels, snowBand } from '../src/parade/giftLane.js'
import { maxSize, projection } from '../src/tree/cameraMath.js'
import { fieldProjection } from '../src/tree/fieldCamera.js'
import { nudge, currentAngle } from '../src/tree/sway.js'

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

// Each hand-off in the gait has three drawings with the same toe contact.
const down = (pose) => pose >= 12 && pose <= 19
const ahead = (pose) => pose >= 40 && pose <= 47
const gait = (pose) => (ahead(pose) ? pose - 28 : down(pose) ? pose : pose - 16)

test('A planted paw stays in one footprint through compression, even on a bend', () => {
  for (const layout of [phone, wide]) {
    const run = scene('cat-chase', layout)
    let previous
    const supports = new Set()
    for (let i = 0; i <= 1600; i++) {
      const { cat, paw } = run(i / 1600)
      const frame = gait(cat.pose)
      const toe = { 15: 206, 16: 182, 17: 160, 18: 118 }[frame]
      if (!toe) {
        previous = null
        assert.ok(paw.lift > 0)
        continue
      }
      near(paw.lift, 0)
      const [x, y] = cat.point(toe, 299)
      near(x, paw.x)
      near(y, paw.y)
      near(cat.lane, paw.lane)
      const fore = frame >= 15 && frame <= 17
      if (previous?.fore === fore) {
        near(x, previous.paw.x)
        near(cat.lane, previous.paw.lane)
      }
      if (previous && previous.frame !== frame) {
        supports.add(frame)
        // The rear leg takes weight on the same spot where the back
        // toes have just gathered, before they leave the ground.
        if (frame === 18) {
          const [heelX, heelY] = previous.cat.point(125, 297)
          assert.ok(Math.hypot(heelX - x, heelY - y) < 0.019 * cat.width)
        }
      }
      previous = { fore, paw, frame, cat }
    }
    assert.deepEqual([...supports].sort(), [16, 17, 18])
  }
})

test('A hand-off on a steep bend keeps both paws on one snow plane', () => {
  for (const side of ['left', 'right']) {
    const bank = (x) => 24 * Math.sin(x / 43)
    const level = (paw) => paw.y + bank(side === 'right' ? wide.w - paw.lane : paw.lane)
    for (const id of ['cat-paw', 'cat-chase', 'cat-ambush']) {
      const run = scene(id, { ...wide, side, bankAt: bank, slope: () => 0 })
      let previous
      let transfers = 0
      for (let i = 0; i < 2000; i++) {
        const { cat, paw } = run(i / 2000)
        if (!cat || !paw) continue
        if (previous && gait(previous.cat.pose) === 17 && gait(cat.pose) === 18) {
          near(level(previous.paw), level(paw))
          near(paw.x, paw.lane)
          near(Math.abs(paw.x - previous.paw.x), (cat.width * 35) / 320)
          transfers++
        }
        previous = { cat, paw }
      }
      assert.ok(transfers >= 2, id + ' ' + side)
    }
  }
})

test('The leading paw meets the glass and eyes follow the low bounce, never the sky', () => {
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
      for (let frame = 2; frame <= 45; frame++) {
        const next = chase(tap + frame / 192)
        assert.ok(ahead(next.cat.pose))
        assert.ok(next.ball.x > next.cat.x)
        assert.ok(next.paw.y - next.ball.y < 0.39 * next.cat.width)
      }
    }
    const swat = scene('cat-paw', layout)
    const spare = swat(0.52)
    assert.equal(spare.cat.pose, 23)
    near(spare.ball.lane, spare.cat.lane)
    const [x, y] = spare.cat.point(292, 281)
    assert.ok(Math.hypot(x - spare.ball.x, y - spare.ball.y) <= spare.ball.radius)
    for (const p of [0.535, 0.542, 0.56, 0.58, 0.625, 0.65]) {
      const { cat, ball, paw } = swat(p)
      assert.ok([48, 49, 50, 51].includes(cat.pose), 'follow through at ' + p)
      assert.ok(ball.x > spare.ball.x)
      near(paw.x, spare.paw.x)
    }
  }
})

test('A stride is not a landing. Approach and exit face along the path through all eight beats', () => {
  for (const id of ['cat-paw', 'cat-ambush']) {
    for (const layout of [phone, wide]) {
      const play = scene(id, layout)
      assert.ok([48, 49, 55].includes(play(0.32).cat.pose))
      for (const [from, to, facing] of [
        [0.08, 0.289, 1],
        [0.747, 1, -1],
      ]) {
        const seen = new Set()
        for (let t = from; t < to; t += 0.001) {
          const { cat } = play(t)
          assert.ok(ahead(cat.pose), id + ' at ' + t)
          assert.equal(cat.facing, facing)
          seen.add(cat.pose)
        }
        assert.equal(seen.size, 8)
      }
    }
  }
})

test('Look down over the snowball, land clear of the tree and turn on the planted paw', () => {
  for (const layout of [phone, wide]) {
    const play = scene('cat-ambush', layout)
    const peak = play(0.57)
    assert.equal(peak.cat.pose, 25)
    assert.ok(peak.paw.lift > peak.cat.width * 0.5)
    assert.equal(play(0.6).cat.pose, 26)
    let time = 0.6
    while (time < 0.65 && play(time).paw.lift > 0) time += 0.001
    const landing = play(time)
    assert.equal(landing.cat.pose, 27)
    assert.equal(landing.paw.lift, 0)
    assert.equal(play(time + 0.026).cat.pose, 53)
    assert.ok(landing.cat.x + landing.cat.width * 0.4 < layout.w / 2 - layout.treeWidth * 0.39)
    const pivot = [0.69, 0.7, 0.72, 0.73, 0.74].map(play)
    assert.deepEqual(
      pivot.map(({ cat }) => cat.pose),
      [36, 37, 38, 37, 49],
    )
    for (const { cat, paw } of pivot) {
      near(paw.x, pivot[0].paw.x)
      near(cat.lane, pivot[0].cat.lane)
      assert.equal(paw.lift, 0)
    }
  }
})

test('The pivot and first push share the snow height and the supporting paw on each bank', () => {
  for (const layout of [phone, wide]) {
    for (const side of ['left', 'right']) {
      for (const [id, push] of [
        ['cat-paw', 0.72],
        ['cat-ambush', 0.745],
      ]) {
        const play = scene(id, { ...layout, side })
        const pivot = play(push - 0.001)
        const launch = play(push + 0.001)
        assert.equal(pivot.cat.pose, 49)
        assert.equal(launch.cat.pose, 45)
        near(launch.paw.x, pivot.paw.x)
        near(launch.paw.lane, pivot.paw.lane)
        near(launch.cat.lane, pivot.cat.lane)
        if (id === 'cat-paw') near(play(0.65).paw.x, pivot.paw.x)
      }
    }
  }
})

test('A high pendant gets a jump and a downward glance, a low one gets a planted stretch', () => {
  for (const side of ['left', 'right'])
    for (const clearance of [65, 77, 110]) {
      const bottom = 390 - clearance + 0.205 * 32
      const toy = {
        getBoundingClientRect: () => ({
          left: side === 'left' ? 120 : 294,
          bottom,
          width: 30,
          height: 32,
        }),
        closest: () => null,
      }
      const root = {
        contains: (element) => element === toy,
        getBoundingClientRect: () => ({
          left: 72,
          right: 372,
          top: 0,
          bottom: 400,
          width: 300,
          height: 400,
        }),
      }
      const layout = {
        w: 444,
        size: 100,
        stop: 68,
        side,
        local: (p) => (side === 'left' ? p : { x: 444 - p.x, y: p.y }),
        layer: { dataset: {} },
        game: { querySelector: () => root },
        target: toy,
      }
      const play = scene('cat-paw', layout)
      const reach = play(0.52)
      assert.equal(reach.cat.pose, 10)
      const [x, y] = reach.cat.point(275, 63)
      near(x, 120 + 0.33 * 30)
      near(y, 390 - clearance)
      if (clearance === 65) {
        near(reach.paw.lift, 0)
        assert.equal(play(0.56).cat.pose, 9)
      } else {
        near(reach.paw.lift, clearance - (236 / 320) * 100)
        for (const offset of [-0.5, 0.5]) {
          const sample = play(0.52 + offset / (15 * 8.1))
          const [px, py] = sample.cat.point(275, 63)
          near(px, x)
          near(py, y)
        }
        // Wake up during descent or after landing. Catch up the cue
        // once, but draw the same pose as an uninterrupted performance.
        for (const p of [0.546, 0.558, 0.58, 0.805]) {
          let contacts = 0
          const dataset = {
            set touched(value) {
              assert.equal(value, 'true')
              contacts++
            },
          }
          const skipped = scene('cat-paw', { ...layout, layer: { dataset } })
          skipped(0.498)
          assert.equal(contacts, 0)
          const sample = skipped(p)
          const continuous = play(p)
          assert.equal(sample.cat.pose, continuous.cat.pose)
          assert.deepEqual(sample.paw, continuous.paw)
          skipped(p)
          skipped(0.85)
          assert.equal(contacts, 1)
        }
        const descent = [0.535, 0.546, 0.558, 0.568].map(play)
        assert.deepEqual(
          descent.map(({ cat }) => cat.pose),
          [56, 57, 58, 59],
        )
        assert.ok(descent.every(({ paw }) => paw.lift > 0 && paw.lift < reach.paw.lift))
        assert.equal(play(0.58).cat.pose, 27)
      }
      near(play(0.6).paw.lift, 0)
      assert.ok(ahead(play(0.805).cat.pose))
    }
})

test('a zoom to the base mid-jump keeps the toe on a swinging bauble in viewport pixels', (t) => {
  globalThis.document = { documentElement: { dataset: {} } }
  globalThis.window = { matchMedia: () => ({ matches: false }) }
  t.after(() => {
    delete globalThis.document
    delete globalThis.window
  })
  const area = { left: 47, top: 16, width: 390, height: 844 }
  const view = { ...area, top: area.top + 219, height: 484 }
  const rail = { width: 290, right: 320 }
  const top = view.top - area.top
  for (const side of ['left', 'right']) {
    const right = side === 'right'
    function zoom(size) {
      const camera = projection(view.width / view.height, 880, { size, side: right ? 0.26 : -0.26 })
      return fieldProjection(camera, view, area, rail)
    }
    const field = zoom(0)
    const root = {
      contains: () => true,
      getBoundingClientRect() {
        const { left, width, top, height } = field.plant
        return { left: area.left + left, right: area.left + left + width, top: area.top + top, height }
      },
    }
    const bauble = { animate: () => ({ currentTime: 125 }) }
    const target = {
      dataset: { shape: 'round' },
      querySelector: () => bauble,
      getBoundingClientRect() {
        const { left, width, top, height } = field.plant
        const d = width * 0.07
        return {
          left: area.left + left + width * (right ? 0.775 : 0.155),
          bottom: area.top + top + height * 0.81,
          width: d,
          height: d,
        }
      },
    }
    let impact
    const run = scene('cat-paw', {
      ...phone,
      side,
      target,
      layer: { dataset: {} },
      game: { fieldCamera: field, querySelector: () => root },
      plant: { bottom: field.plant.top + field.plant.height - top, height: field.plant.height },
      local: ({ x, y }) => onPath({ x: x - area.left, y: y - area.top }, field, area.width, top, side),
      touch(_, point) {
        impact = point
        return true
      },
    })
    run(0.29)
    run(0.48)
    Object.assign(field, zoom(maxSize))
    nudge(target, right ? -1.35 : 1.35)
    const { cat } = run(0.52)
    const [x, y] = cat.point(275, 63)
    const rect = target.getBoundingClientRect()
    const tilt = currentAngle(target)
    assert.ok(Math.abs(tilt) > 0.05)
    near(impact.x, area.left + field.x + (right ? area.width - x : x) * field.scale)
    near(impact.y, area.top + field.y + (top + y) * field.scale)
    const dx = (impact.x - rect.left) / rect.width - 0.5
    const dy = (impact.y - rect.bottom) / rect.height + 1
    near(dx * Math.cos(tilt) + dy * Math.sin(tilt), right ? 0.17 : -0.17)
    near(dy * Math.cos(tilt) - dx * Math.sin(tilt), 0.94)
  }
})

test('The planted paw stays put until takeoff and the raised toe follows the rim of a moving branch', () => {
  for (const side of ['left', 'right'])
    for (const [shape, rim] of Object.entries({
      classic: 0.94,
      round: 0.94,
      drop: 0.808,
      facet: 0.96,
      star: 0.956,
      heart: 0.835,
      violet: 0.92,
    })) {
      const right = side === 'right'
      const w = 540,
        top = 41
      const field = { scale: 1, x: 0, y: 0 }
      const box = { left: 70, right: 470, top, bottom: top + 500, width: 400, height: 500 }
      const rect = { left: right ? 374 : 136, bottom: top + 378, width: 30, height: 30 }
      const toy = { dataset: { shape }, getBoundingClientRect: () => rect }
      const root = { contains: () => true, getBoundingClientRect: () => box }
      const hits = []
      const local = (pt) => onPath(pt, field, w, top, side)
      const run = scene('cat-paw', {
        w,
        h: 510,
        stop: 82,
        size: 94,
        side,
        local,
        plant: { bottom: 500, height: 500 },
        layer: { dataset: {} },
        target: toy,
        game: { fieldCamera: field, querySelector: () => root },
        touch(element, pt) {
          assert.equal(element, toy)
          hits.push(pt)
          return true
        },
      })
      const start = run(0.29).paw
      Object.assign(field, { x: -24, y: -28, scale: 1.115, detail: true })
      Object.assign(box, { left: 40, right: 500 })
      Object.assign(rect, { left: right ? 392 : 112, width: 36, height: 36, bottom: top + 382 })
      for (const p of [0.36, 0.43, 0.464]) {
        const paw = run(p).paw
        near(paw.x, start.x)
        near(paw.y, start.y)
        near(paw.lift, 0)
      }
      run(0.48)
      rect.left += right ? -6 : 6
      rect.bottom -= 5
      field.x -= 3
      field.y -= 4
      const { cat, ball } = run(0.52)
      assert.equal(cat.pose, 10)
      assert.equal(ball, undefined)
      const [x, y] = cat.point(275, 63)
      near(field.x + field.scale * (right ? w - x : x), rect.left + (right ? 0.67 : 0.33) * rect.width)
      near(field.y + field.scale * (top + y), rect.bottom - (1 - rim) * rect.height)
      near(local(hits[0]).x, x)
      near(local(hits[0]).y, y)
      field.x -= 100
      field.scale = 1.6
      const landing = run(0.62).paw
      near(landing.x, run(0.69).paw.x)
      near(landing.y, start.y)
      assert.equal(hits.length, 1)
    }
})

test('A foreground figure changes the stance, not the point of contact with the hanging glass', () => {
  const map = { left: 17, top: 18, width: 540, height: 640 }
  const view = { left: 17, top: 78, width: 540, height: 500 }
  for (const side of ['left', 'right']) {
    const right = side === 'right'
    const seats = [{ x: right ? 430 : 110, y: 545, width: 32, height: 45 }]
    const layout = { w: 540, size: 94, floor: 460, slope: () => 0, figures: true }
    passParcels(layout, 'cat-paw', side, snowBand(view, map, seats, 7))
    const rect = { left: right ? 370 : 140, bottom: 370, width: 30, height: 30 }
    const toy = { dataset: { shape: 'round' }, getBoundingClientRect: () => rect }
    const root = {
      contains: () => true,
      getBoundingClientRect: () => ({ left: 70, right: 470, top: 0, bottom: 500, height: 500 }),
    }
    let impact
    const run = scene('cat-paw', {
      ...layout,
      side,
      local: (pt) => onPath(pt, null, 540, 0, side),
      target: toy,
      layer: { dataset: {} },
      game: { querySelector: () => root },
      touch(element, pt) {
        impact = pt
        return true
      },
    })
    const start = run(0.29).paw
    assert.ok(start.y < 440)
    rect.left += 4
    const { cat, paw } = run(0.52)
    near(paw.y, start.y)
    const [x, y] = cat.point(275, 63)
    near(right ? 540 - x : x, impact.x)
    near(y, impact.y)
    near(y, rect.bottom - 0.06 * rect.height)
  }
})

test('The lowest pagoda branch on a 320px phone can be tapped without shrinking to a speck', () => {
  const box = { left: 206.71, bottom: 407.53, width: 14.97, height: 14.97 }
  const toy = { dataset: { shape: 'round' }, getBoundingClientRect: () => box }
  const root = {
    contains: () => true,
    getBoundingClientRect: () => ({
      left: 78.64,
      right: 241.36,
      top: 238.06,
      bottom: 441.45,
      height: 203.39,
    }),
  }
  const layer = { dataset: {} }
  const run = scene('cat-paw', {
    w: 320,
    h: 480,
    size: 67.22,
    stop: 48,
    side: 'right',
    local: ({ x, y }) => ({ x: 320 - x, y }),
    layer,
    target: toy,
    game: { querySelector: () => root },
    touch: () => true,
  })
  const before = run(0.29)
  const { cat, paw, ball } = run(0.52)
  assert.equal(cat.pose, 10)
  assert.equal(layer.dataset.touched, 'true')
  assert.equal(ball, undefined)
  near(before.paw.x, paw.x)
  near(paw.lift, 0)
  assert.ok(cat.width >= 0.6 * 67.22)
  const [x, y] = cat.point(275, 63)
  near(320 - x, box.left + 0.67 * box.width)
  assert.ok(Math.abs(y - (box.bottom - 0.06 * box.height)) < 0.1)
})

test('A swaying low pendant stays within reach during a short sidestep', () => {
  const box = { left: 125, bottom: 390 - 65 + 1.8, width: 30, height: 30 }
  const toy = { dataset: { shape: 'round' }, getBoundingClientRect: () => box }
  const root = {
    contains: () => true,
    getBoundingClientRect: () => ({ left: 72, right: 372, top: 0, bottom: 400, height: 400 }),
  }
  let contact
  const run = scene('cat-paw', {
    w: 444,
    size: 100,
    stop: 68,
    side: 'left',
    local: (pt) => pt,
    layer: { dataset: {} },
    target: toy,
    game: { querySelector: () => root },
    touch(element, pt) {
      contact = pt
      return true
    },
  })
  const before = run(0.29).paw
  box.left += 9
  box.bottom += 1.25
  const poised = run(0.46).paw
  near(before.x, poised.x)
  near(before.y, poised.y)
  assert.ok(run(0.49).paw.lift > 0)
  const { cat, paw, ball } = run(0.52)
  assert.equal(ball, undefined)
  near(paw.lift, 0)
  near(paw.x, before.x + 9)
  const [x, y] = cat.point(275, 63)
  near(x, contact.x)
  near(y, contact.y)
  assert.ok(y < box.bottom && y > box.bottom - 0.15 * box.height)
  near(run(0.62).paw.x, paw.x)
})

test('Losing the pendant to a pan, removal or a covering dock leaves a real ball for the paw', () => {
  for (const lost of ['early', 'late', 'dock', 'pan']) {
    let present = true,
      y = 380,
      attempts = 0
    const toy = {
      dataset: { shape: 'round' },
      getBoundingClientRect: () => ({ left: 140, bottom: y, width: 30, height: 30 }),
    }
    const root = {
      contains: () => present,
      getBoundingClientRect: () => ({ left: 70, right: 470, bottom: 500, top: 0, height: 500 }),
    }
    const layer = { dataset: {} }
    const run = scene('cat-paw', {
      w: 540,
      h: 510,
      stop: 82,
      size: 94,
      side: 'left',
      local: (pt) => pt,
      layer,
      target: toy,
      game: { querySelector: () => root },
      touch() {
        attempts++
        return false
      },
    })
    const rest = run(0.35)
    if (lost === 'early') present = false
    const before = run(0.405)
    near(rest.paw.x, before.paw.x)
    near(rest.paw.y, before.paw.y)
    run(0.48)
    if (lost === 'late') present = false
    if (lost === 'pan') y = 40
    const { cat, ball } = run(0.52)
    const [x, y1] = cat.pose === 10 ? cat.point(275, 63) : cat.point(292, 281)
    assert.ok(ball && Math.hypot(x - ball.x, y1 - ball.y) <= ball.radius, lost)
    present = true
    run(0.521)
    run(0.8)
    assert.equal(layer.dataset.touched, undefined)
    assert.equal(attempts, lost === 'dock' ? 1 : 0)
  }
})

test('A fast snowball still allows two stages of crouch and a planted recovery at 30 Hz', () => {
  for (const layout of [wide, phone, { w: 844, size: 45, stop: 158 }]) {
    for (const side of ['left', 'right']) {
      const play = scene('cat-ambush', { ...layout, side })
      for (const offset of [0, 0.5]) {
        const counts = new Map()
        let takeoff, landing
        let lifted = false,
          landed = false
        const preparation = []
        for (let i = 100; i < 178; i++) {
          const { cat, paw } = play((i + offset) / 240)
          const x = side === 'right' ? layout.w - paw.x : paw.x
          counts.set(cat.pose, (counts.get(cat.pose) ?? 0) + 1)
          if ([55, 60, 52].includes(cat.pose) && preparation.at(-1) !== cat.pose)
            preparation.push(cat.pose)
          // The push and recovery drawings start travelling vertically
          // while the toes are aligned with the same mark. Test placement
          // and the unbroken interval in flight independently.
          if (cat.pose === 55 || cat.pose === 60) {
            takeoff ??= x
            near(x, takeoff)
            if (cat.pose === 60) near(paw.lift, 0)
          }
          if (cat.pose === 27 || landing != null) {
            landing ??= x
            near(x, landing)
          }
          if (paw.lift > 0) {
            assert.ok(!landed)
            lifted = true
          } else if (lifted) {
            assert.ok(landing != null)
            landed = true
          }
          if (cat.pose === 53) near(paw.lift, 0)
        }
        assert.ok(landed)
        assert.deepEqual(preparation, [55, 60, 55, 52])
        assert.ok(counts.get(55) >= 5 && counts.get(60) >= 5)
        for (const pose of [52, 47, 24, 25, 26, 27, 53]) assert.ok(counts.get(pose) >= 1)
        assert.ok(side === 'right' ? landing < takeoff : landing > takeoff)
      }
    }
  }
})

test('The closest sample to both taps touches the glass, even half a frame out at 30 Hz', () => {
  for (const layout of [
    phone,
    wide,
    { w: 844, size: 45, stop: 158 },
    { w: 1920, size: 104, stop: 510 },
  ]) {
    for (const side of ['left', 'right']) {
      const play = scene('cat-chase', { ...layout, side })
      for (const tap of [0.24, 0.76]) {
        for (const offset of [-0.5, -0.25, 0, 0.25, 0.5]) {
          const { cat, ball } = play(tap + offset / (30 * 6.4))
          assert.equal(cat.pose, 14)
          const [x, y] = cat.point(295, 269)
          const [noseX, noseY] = cat.point(281, 218)
          assert.ok(Math.hypot(x - ball.x, y - ball.y) <= ball.radius)
          assert.ok(Math.hypot(noseX - ball.x, noseY - ball.y) > ball.radius)
        }
      }
    }
  }
})

test('The visible kitten travels through the stride without a freeze or jump between drawings', async () => {
  // The paint is not centred on the square WebP. Focusing on the square
  // would report a 31 px jump when 47 gives way to 41, and miss a jerk
  // caused by pinning an already airborne leg to its old footprint.
  const centres = new Map()
  async function measure(pose) {
    const file = new URL('../public/parade/cat/' + pose + '.webp', import.meta.url)
    const alpha = await sharp(fileURLToPath(file)).extractChannel('alpha').raw().toBuffer()
    let x = 0,
      y = 0,
      mass = 0
    for (let i = 0; i < alpha.length; i++) {
      x += (i % 320) * alpha[i]
      y += Math.floor(i / 320) * alpha[i]
      mass += alpha[i]
    }
    return [x / mass, y / mass]
  }

  for (const layout of [phone, wide, { w: 844, size: 45, stop: 158, treeWidth: 345 }]) {
    const { size, stop } = layout
    for (const [id, rise] of [
      ['cat-chase'],
      ['cat-ambush'],
      ['cat-paw'],
      ['cat-paw', 0],
      ['cat-paw', size * 0.55],
    ]) {
      const hit = rise == null ? undefined : { x: stop, size, floor: 420, rise }
      const run = scene(id, { ...layout, hit, struck: !!hit })
      let previous
      let longestHold = 0,
        hold = 0
      const poses = new Set()
      for (let i = 0; i <= 3200; i++) {
        const p = i / 3200
        const { cat } = run(p)
        if (!cat) continue
        poses.add(cat.pose)
        if (!centres.has(cat.pose)) centres.set(cat.pose, await measure(cat.pose))
        const [u, v] = centres.get(cat.pose)
        const [x, y] = cat.point(u, v)
        if (previous) {
          const step = Math.hypot(x - previous.x, y - previous.y) / cat.width
          const limit = id === 'cat-chase' ? 0.05 : hit ? 0.085 : 0.065
          assert.ok(step < limit, [id, previous.pose, cat.pose, p, step].join(' '))
          if (id === 'cat-chase') {
            const nearGlass = Math.min(Math.abs(p - 0.24), Math.abs(p - 0.76)) < 0.01
            hold = !nearGlass && step < 1e-6 ? hold + 1 : 0
            longestHold = Math.max(longestHold, hold)
          }
        }
        previous = { x, y, pose: cat.pose }
      }
      assert.ok(longestHold < 3, 'stalled for ' + longestHold + ' samples')
      assert.ok(poses.size >= 8)
    }
  }
})
