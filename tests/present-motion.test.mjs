import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRock } from '../src/tree/presentMotion.js'

const rest = { active: false, x: 0, y: 0, angle: 0, bow: 0 }

test('The lid tips toward the tap, the bow lags and rebounds, then both ease to rest', () => {
  for (const side of [-1, 1]) {
    const rock = createRock()
    assert.deepEqual(rock.sample(0), rest)
    rock.tap(1000, side)
    assert.equal(rock.sample(1000).angle, 0)
    const peak = rock.sample(1080)
    assert.ok(peak.angle * side < -0.12)
    assert.ok(peak.bow * side > 0.04)
    assert.ok(rock.sample(1160).bow * side < 0)
    assert.ok(rock.sample(1260).angle * side > 0.05)
    assert.ok(Math.abs(rock.sample(1450).angle) < 0.03)
    const last = rock.sample(1959)
    assert.ok(last.active && Math.abs(last.angle) + Math.abs(last.bow) < 1e-6)
    assert.deepEqual(rock.sample(1960), rest)
    assert.deepEqual(rock.sample(100000), rest)
  }
})

test('Rounded bottom edges stay on snow after yaw, with no slip at the pivot', () => {
  const rock = createRock()
  rock.tap(0)
  for (const yaw of [-0.4, 0, 0.32]) {
    for (const round of [false, true]) {
      const depth = round ? 1 : 0.76
      for (let t = 0; t <= 960; t += 7) {
        const { angle, x, y } = rock.sample(t, yaw, depth, round)
        const r = 0.032
        // Rotate the centers of the four corner fillets (two rims for a cylinder).
        const corners = round
          ? [r - 0.5, 0.5 - r]
          : [r - 0.5, 0.5 - r].flatMap((u) =>
              [r - depth / 2, depth / 2 - r].map((v) => u * Math.cos(yaw) + v * Math.sin(yaw)),
            )
        const bottom = corners.map((u) => y + u * Math.sin(angle) + r * Math.cos(angle) - r)
        assert.ok(Math.abs(Math.min(...bottom)) < 1e-12)
        const pivot = corners[bottom.indexOf(Math.min(...bottom))]
        const contact = x + pivot * Math.cos(angle) - r * Math.sin(angle)
        assert.ok(Math.abs(contact - (pivot - r * angle)) < 1e-12)
      }
    }
  }
})

test('Repeated impulses preserve the pose and stay bounded even at high tap rates', () => {
  const rock = createRock()
  for (let t = 0; t < 5000; t += 3) {
    const before = rock.sample(t, 0.4, 1)
    if (t % 9 === 0) {
      rock.tap(t, t % 370 < 185 ? 1 : -1)
      if (t) assert.deepEqual(rock.sample(t, 0.4, 1), before)
    }
    assert.ok(Math.abs(before.angle) <= 0.2 && Math.abs(before.bow) <= 0.13)
    assert.ok(Math.abs(before.x) < 0.018 && before.y >= 0 && before.y < 0.13)
  }
  assert.deepEqual(rock.sample(6000), rest)
})

test('Skipped frames and resets leave no stale momentum', () => {
  const a = createRock()
  const b = createRock()
  a.tap(0)
  b.tap(0)
  for (let t = 0; t < 125; t++) a.sample(t)
  a.tap(125, -1)
  b.tap(125, -1)
  assert.deepEqual(a.sample(200), b.sample(200))
  a.reset()
  assert.deepEqual(a.sample(200), rest)
  assert.ok(b.sample(200).active)
  a.tap(201)
  b.tap(2001)
  assert.deepEqual(a.sample(281), b.sample(2081))
})
