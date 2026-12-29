import { test } from 'node:test'
import assert from 'node:assert/strict'
import { snake } from '../server/snake.mjs'
import {
  ahead,
  col,
  row,
  glide,
  size,
  intervalFor,
  project,
  commitDelay,
  contactDelay,
  cornerGrace,
} from '../shared/snake.mjs'
import { makeTrail, sampleTrail, followPhase, steps, unwrap } from '../src/games/snakePath.js'

const north = 0
const east = 1
const south = 2
const west = 3
const cell = (x, y) => y * size + x
const mod = (x, period) => ((x % period) + period) % period
const error = (a, b, period) => Math.abs(mod(a - b + period / 2, period) - period / 2)
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

function close(actual, expected, tolerance = 1e-8) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    actual + ' should be within ' + tolerance + ' of ' + expected,
  )
}

function atCell(point, expected) {
  close(error(point.x, col(expected), size), 0)
  close(error(point.y, row(expected), size), 0)
}

function board(body = [77, 76, 75, 74, 73], dir = east) {
  return {
    tick: 0,
    dir,
    body,
    count: 0,
    shield: 0,
    slow: 0,
    medal: false,
    power: null,
    food: -1,
    interval: intervalFor(false, 0, 0),
    ack: 0,
    queued: [],
  }
}

function move(frame, dir = frame.dir) {
  const next = glide(frame, dir)
  assert.equal(next.tick, frame.tick + 1, 'fixture must describe a legal move')
  return next
}

test('one shared transform reproduces every straight sprite through both seams at arbitrary phases', () => {
  for (const dir of [north, east, south, west]) {
    for (let offset = 0; offset < size; offset++) {
      const body = [cell(offset, offset)]
      while (body.length < 7) body.push(ahead(body.at(-1), (dir + 2) % 4))
      const path = makeTrail(move(board(body, dir)))
      assert.ok(path.stride)
      const { dx, dy } = path.stride
      for (const { i } of path.pieces) {
        const base = sampleTrail(path, i, 0.13)
        for (const phase of [0.13, 0.45, 0.81, 1]) {
          const point = sampleTrail(path, i, phase)
          close(point.x, base.x + (phase - 0.13) * dx)
          close(point.y, base.y + (phase - 0.13) * dy)
          close(point.angle, base.angle)
          assert.equal(point.hidden, base.hidden)
        }
      }
    }
  }
})

test('a corner, the last turn of a tail, growth, or the countdown cannot use rigid translation', () => {
  const g = board()
  assert.equal(makeTrail(g).stride, null)
  assert.equal(makeTrail(move(g, north)).stride, null)
  assert.equal(makeTrail(move({ ...g, food: ahead(g.body[0], east) })).stride, null)
  const lastBend = move(board([77, 76, 75, 74, 62]))
  assert.equal(makeTrail(lastBend).stride, null)
  assert.ok(makeTrail(move(lastBend)).stride)
})

function visible(path, phase, hold = 0) {
  return path.pieces.map(({ i }) => sampleTrail(path, i, phase, {}, hold)).filter((p) => !p.hidden)
}

function connected(points) {
  for (let i = 1; i < points.length; i++) {
    const p = points[i],
      front = points[i - 1]
    const distance = gap(front, p)
    // Less than half a tile leaves overlap even on the narrow axis of a scale.
    assert.ok(distance > 0 && distance < 0.5, 'detached or coincident link ' + i + ': ' + distance)
    const angle = (p.angle * Math.PI) / 180
    const facing = (front.x - p.x) * Math.sin(angle) - (front.y - p.y) * Math.cos(angle)
    assert.ok(facing > 0, 'link ' + i + ' points away from the head')
  }
}

test('countdown holds the actual starting pose; a confirmed glide cannot run backwards', () => {
  const state = {}
  const g = board()
  const idle = makeTrail(g)
  const pose = followPhase(state, idle, 2000, g.interval, 0)
  assert.equal(pose, 1)
  g.body.forEach((c, i) => atCell(sampleTrail(idle, i * steps, pose), c))
  const path = makeTrail(move(g))
  assert.equal(followPhase(state, path, 2000, g.interval, 1990), 0)
  close(followPhase(state, path, 2000, g.interval, 2118), 0.4)
  // Repeated snapshot arrives with a later estimate for the same cell.
  close(followPhase(state, makeTrail(move(g)), 2040, g.interval, 2120), 0.4)
  close(followPhase(state, path, 2040, g.interval, 2217), 0.6)
  assert.equal(followPhase(state, path, 2040, g.interval, 3000), 1)
  assert.equal(followPhase(state, makeTrail(move(move(g))), 3000, g.interval, 3000), 0)
})

test('in each cardinal direction the whole straight body travels exactly one tile, tip included', () => {
  for (const [dir, dx, dy] of [
    [north, 0, -1],
    [east, 1, 0],
    [south, 0, 1],
    [west, -1, 0],
  ]) {
    const body = Array.from({ length: 5 }, (_, i) => cell(6 - i * dx, 6 - i * dy))
    const path = makeTrail(move(board(body, dir)))
    assert.equal(path.pieces.length, (body.length - 1) * steps + 1)
    assert.equal(path.pieces[0].part, 'head')
    assert.equal(path.pieces.at(-1).part, 'tail')
    for (const phase of [0, 0.25, 0.5, 0.75, 1]) {
      const points = visible(path, phase)
      assert.equal(points.length, path.pieces.length)
      connected(points)
      points.forEach((point, i) => {
        close(point.x, 6 + dx * (phase - i / steps))
        close(point.y, 6 + dy * (phase - i / steps))
        close(point.angle, dir * 90)
      })
    }
  }
})

// Independently check which portions of a sprite can intersect the viewport.
// The board is clipped half a cell beyond the first and last cell centres.
function checkCopies(piece, point) {
  const radius = piece.part === 'head' ? 0.6 : piece.part === 'tail' ? 0.48 : 0.33
  const offsets = (value) => {
    const primary = Math.round((mod(value + 0.5, size) - 0.5 - value) / size) * size
    const x = value + primary
    const result = [primary]
    if (x + radius > size - 0.5) result.push(primary - size)
    if (x - radius < -0.5) result.push(primary + size)
    return result
  }
  for (const x of offsets(point.x)) {
    for (const y of offsets(point.y)) {
      assert.ok(
        piece.copies.some(([a, b]) => a === x && b === y),
        'missing wrap at ' + [point.x, point.y, x, y],
      )
    }
  }
}

test('both axes wrap in both directions, including diagonal copies and the departing tip', () => {
  for (const [x, y, dir, turn] of [
    [0, 0, east, north],
    [11, 11, west, south],
    [0, 11, north, west],
    [11, 0, south, east],
  ]) {
    function lane(x, y) {
      const body = [cell(x, y)]
      while (body.length < 5) body.push(ahead(body.at(-1), (dir + 2) % 4))
      return board(body, dir)
    }
    let edge = lane(x, y),
      middle = lane(6, 6)
    for (let k = 0; k < 6; k++) {
      edge = move(edge, turn)
      middle = move(middle, turn)
      const path = makeTrail(edge),
        reference = makeTrail(middle)
      if (!k) assert.equal(path.pieces[0].copies.length, 4)
      for (const piece of path.pieces) {
        const offsets = piece.copies
        assert.equal(new Set(offsets.map(String)).size, offsets.length)
        for (const [dx, dy] of offsets) {
          close(dx % size, 0)
          close(dy % size, 0)
        }
        for (const phase of [0, 0.1, 0.49, 0.5, 0.51, 0.9, 1]) {
          const point = sampleTrail(path, piece.i, phase)
          const local = sampleTrail(reference, piece.i, phase)
          close(error(point.x, local.x + x - 6, size), 0)
          close(error(point.y, local.y + y - 6, size), 0)
          close(error(point.angle, local.angle, 360), 0)
          checkCopies(piece, point)
        }
      }
      connected(visible(path, 0.5))
    }
  }
})

test('a bend travels from neck to tip without a jump between ticks or a reversed tangent', () => {
  let g = board()
  let previous = visible(makeTrail(g), 1)
  for (const dir of [north, west, north, east, north, north, north, north, north]) {
    g = move(g, dir)
    const path = makeTrail(g)
    const current = visible(path, 0)
    for (let i = 0; i < current.length; i++) {
      close(error(current[i].x, previous[i].x, size), 0, 0.01)
      close(error(current[i].y, previous[i].y, size), 0, 0.01)
      // A new turn can reach the first scale, never the rest of the body.
      if (i) close(error(current[i].angle, previous[i].angle, 360), 0, 7)
    }
    previous = current
    for (let n = 1; n <= 60; n++) {
      const phase = n / 60
      const points = visible(path, phase)
      connected(points)
      points.forEach((p, i) => {
        const old = previous[i]
        assert.ok(gap(old, p) <= 1 / 60 + 1e-8)
        assert.ok(error(old.angle, p.angle, 360) < 9, 'sudden swivel at link ' + i)
        if (i === points.length - 1) return
        // Numerically differentiate position instead of reproducing the
        // drawing algorithm. A scale must face along its own velocity.
        const yaw = (p.angle * Math.PI) / 180
        const alignment = ((p.x - old.x) * Math.sin(yaw) - (p.y - old.y) * Math.cos(yaw)) / gap(old, p)
        assert.ok(alignment > 0.99, 'wrong tangent at link ' + i)
      })
      previous = points
    }
    atCell(previous[0], g.body[0])
    atCell(previous.at(-1), g.body.at(-1))
  }
  assert.equal(unwrap(270, 0), 360)
  assert.equal(unwrap(0, 270), -90)
  assert.equal(unwrap(-90, 0), 0)
})

test('growth keeps one stationary tip and releases the extra links progressively', () => {
  // The tail lies just across the horizontal seam from its neighbour.
  const g = board([3, 2, 1, 0, 11])
  const grown = move({ ...g, food: ahead(3, north) }, north)
  assert.equal(grown.body.length, g.body.length + 1)
  const path = makeTrail(grown)
  const motion = {}
  let length = 0
  for (let ms = 0; ms <= grown.interval; ms++) {
    const phase = followPhase(motion, path, 0, grown.interval, ms)
    const points = visible(path, phase, motion.hold)
    connected(points)
    const tip = points.at(-1)
    atCell(tip, 11)
    close(tip.angle, 90)
    assert.ok(points.length >= length)
    if (!ms) assert.equal(points.length, makeTrail(g).pieces.length)
    length = points.length
  }
  assert.equal(length, path.pieces.length)
  const next = makeTrail(move(grown))
  const tip = next.pieces.at(-1)
  for (const phase of [0, 0.25, 0.5, 0.75, 1]) {
    const point = sampleTrail(next, tip.i, phase)
    close(error(point.x, 11 + phase, size), 0)
    checkCopies(tip, point)
  }
})

test('a late corner into food holds an already moving tip across the seam until travel catches up', () => {
  const start = 2000
  const g = {
    ...board([3, 2, 1, 0, 11]),
    tick: 12,
    medal: true,
    count: 7,
    interval: intervalFor(true, 7, 0),
    food: ahead(3, north),
    latency: 100,
    nextRemaining: 50_000,
    end: start + 50_000 + commitDelay,
  }
  const motion = {}
  const now = start + cornerGrace
  const before = project(g, [], now)
  const path = makeTrail(before.frame)
  const phase = followPhase(motion, path, start, before.frame.interval, now)
  const tip = sampleTrail(path, path.pieces.at(-1).i, phase)
  assert.ok(phase > 0 && phase < 1)
  const sent = [{ tick: g.tick + 1, dir: north, seq: 1 }]
  const after = project(g, sent, now)
  assert.ok(after.frame.grew)
  const turn = makeTrail(after.frame)
  const interval = after.frame.interval
  for (const at of [now, now + 30, start + interval]) {
    const progress = followPhase(motion, turn, after.start, interval, at)
    const points = visible(turn, progress, motion.hold)
    // The north turn also crosses the vertical seam, changing the trail's unwrapped origin.
    close(error(points.at(-1).x, tip.x, size), 0)
    close(error(points.at(-1).y, tip.y, size), 0)
    connected(points)
    checkCopies(turn.pieces.at(-1), points.at(-1))
  }
  const next = makeTrail(move(after.frame))
  for (const elapsed of [0, 15, cornerGrace - 1, cornerGrace, cornerGrace + 1, interval]) {
    const progress = followPhase(motion, next, start + interval, interval, start + interval + elapsed)
    const points = visible(next, progress, motion.hold)
    const tail = points.at(-1)
    close(error(tail.x, 11 + Math.max(progress, phase), size), 0)
    connected(points)
    checkCopies(next.pieces.at(-1), tail)
  }
  close(motion.hold, 0)
})

test('a snow pickup changes the speed without reversing the rendered body on a late turn', () => {
  const g = board()
  const before = move(g)
  const after = move({ ...g, power: { cell: ahead(77, north), kind: 'snow', steps: 1 } }, north)
  assert.ok(after.interval > before.interval)
  const motion = {}
  const phase = followPhase(motion, makeTrail(before), 0, before.interval, cornerGrace)
  const path = makeTrail(after)
  const changed = followPhase(motion, path, 0, after.interval, cornerGrace)
  close(changed, phase)
  close(motion.hold, 0)
  close(followPhase(motion, path, 0, after.interval, after.interval / 2), 0.5)
  close(followPhase(motion, path, 0, after.interval, after.interval), 1)
})

test('a leaf or saved bite discards the old loop instead of dragging the cut tip across the field', () => {
  const leaf = board([85, 84, 95, 94, 93, 92, 91, 90])
  leaf.power = { kind: 'leaf', cell: 86, steps: 1 }
  const shield = board([1, 2, 14, 13, 12, 24], west)
  shield.shield = 1
  const exposed = { ...shield, shield: 0 }
  assert.equal(glide(exposed, south), exposed)
  for (const [g, dir, expected, from] of [
    [leaf, east, [86, 85, 84, 95, 94], 93],
    [shield, south, [13, 1, 2, 14], 13],
  ]) {
    const next = move(g, dir)
    assert.equal(next.shield, 0)
    assert.deepEqual(next.body, expected)
    const path = makeTrail(next)
    const motion = {}
    followPhase(motion, makeTrail(g), 0, g.interval, 0)
    const tip = path.pieces.at(-1)
    atCell(sampleTrail(path, tip.i, 0), from)
    for (let ms = 0; ms < next.interval; ms += 5) {
      const phase = followPhase(motion, path, 0, next.interval, ms)
      close(motion.hold, 0)
      const points = visible(path, phase)
      assert.equal(points.length, (expected.length - 1) * steps + 1)
      connected(points)
      checkCopies(tip, points.at(-1))
    }
    atCell(sampleTrail(path, tip.i, 1), expected.at(-1))
  }
})

test('moving into a vacated tip is legal, with no duplicate tail at either endpoint', () => {
  const g = board([1, 2, 14, 13], west)
  const path = makeTrail(move(g, south))
  for (const phase of [0, 0.25, 0.5, 0.75, 1]) {
    const points = visible(path, phase)
    connected(points)
    assert.ok(gap(points[0], points.at(-1)) > 0.65)
  }
  atCell(visible(path, 0).at(-1), 13)
  atCell(visible(path, 1)[0], 13)
})

test('a late turn that avoids a leaf or a shield cut restores every link at its natural phase', () => {
  const leaf = board([85, 84, 95, 94, 93, 92, 91, 90])
  leaf.power = { kind: 'leaf', cell: 86, steps: 4 }
  const shield = board([25, 24, 12, 13, 14, 26, 38, 39, 40])
  shield.shield = 3
  const start = 2000
  for (const [source, dir] of [
    [leaf, north],
    [shield, south],
  ]) {
    const g = {
      ...source,
      tick: 23,
      count: 4,
      interval: intervalFor(false, 4, 0),
      latency: 100,
      nextRemaining: 80_000,
      end: start + 80_000 + commitDelay,
    }
    const now = start + cornerGrace
    const predicted = project(g, [], now)
    assert.ok(predicted.frame.body.length < g.body.length)
    const motion = {}
    followPhase(motion, makeTrail(predicted.frame), start, predicted.frame.interval, now)
    const sent = [{ tick: g.tick + 1, dir, seq: 1 }]
    const { frame } = project(g, sent, now)
    assert.equal(frame.body.length, g.body.length)
    if (source === shield) assert.equal(frame.shield, 2)
    else assert.equal(frame.power.kind, 'leaf')
    const path = makeTrail(frame)
    for (const elapsed of [cornerGrace, 70, 120, frame.interval]) {
      const phase = followPhase(motion, path, start, frame.interval, start + elapsed)
      const actual = visible(path, phase, motion.hold)
      const natural = visible(path, elapsed / frame.interval)
      assert.equal(actual.length, natural.length, 'a skipped pickup must not remove a scale')
      close(gap(actual.at(-1), natural.at(-1)), 0)
      connected(actual)
    }
  }
})

test('the winning packet finishes the last wrap at the predicted pace even when snow expires', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 })
  const round = { medal: true }
  let outcome
  snake(round, {
    send() {},
    finish: (_, result) => {
      outcome = result
    },
  })
  // Put the last snack on the opposite edge. The final snow charge is
  // spent on that step, so the glide into it must use the fast pace.
  Object.assign(round.state, {
    body: [83, 82, 81, 80, 79, 78],
    dir: east,
    tick: 61,
    food: 72,
    count: 9,
    slow: 1,
    interval: intervalFor(true, 9, 1),
  })
  const packet = () => ({ ...structuredClone(round.state), end: round.deadline, medal: true })
  const before = packet()
  const start = Date.now() + 2000
  const forecast = project(before, [], start)
  assert.equal(forecast.frame.count, 10)
  t.mock.timers.tick(2000 + commitDelay)
  assert.equal(outcome, 'win')
  const after = packet()
  assert.equal(after.interval, intervalFor(true, 10, 0))
  const state = {}
  for (const elapsed of [commitDelay, after.interval - 1, after.interval, after.interval + 100]) {
    const now = start + elapsed
    const path = project(after, [], now, before)
    assert.equal(path.start, forecast.start)
    assert.equal(path.frame.tick, forecast.frame.tick)
    assert.equal(path.center.count, elapsed >= after.interval ? 10 : 9)
    const trail = makeTrail(path.frame)
    const progress = followPhase(state, trail, path.start, path.frame.interval, now)
    const points = visible(trail, progress, state.hold)
    connected(points)
    close(error(points[0].x, 11 + Math.min(elapsed / after.interval, 1), size), 0)
    atCell(points.at(-1), 78)
  }
})

test('pickup effects wait for contact only when the server is ahead', () => {
  const g = { end: 5000 + commitDelay, nextRemaining: 3000, interval: 190 }
  for (const event of [
    { grew: true },
    { saved: true },
    { picked: 'leaf' },
    { grew: true, result: 'win' },
  ]) {
    assert.equal(contactDelay({ ...g, ...event }, 1910), 90)
    assert.equal(contactDelay({ ...g, ...event }, 500), 190)
    assert.equal(contactDelay({ ...g, ...event }, 2100), 0)
  }
  assert.equal(contactDelay(g, 1910), 0)
  assert.equal(contactDelay({ ...g, grew: true, result: 'crash' }, 1910), 0)
})
