import test from 'node:test'
import assert from 'node:assert/strict'
import { snowCount, snowFlight } from '../src/snowfall.js'

test('Snow respects a dry scene, viewport rotation and the maximum layer budget', () => {
  assert.equal(snowCount(0, 1920, 1080), 0)
  assert.equal(snowCount(1, 0, 0), 0)
  const phone = snowCount(1, 390, 844)
  assert.ok(phone >= 6 && phone <= 20)
  assert.equal(snowCount(1, 844, 390), phone)
  assert.ok(snowCount(0.62, 390, 844) < phone)
  assert.ok(snowCount(0.62, 1366, 768) > phone)
  assert.ok(snowCount(1, 7680, 4320) <= 40)
})

test('All depths share one clock, with smaller, slower flakes in the distance', () => {
  const flights = [1, 0, 2].map((i) => snowFlight(i, 600, 0.3, () => 0.5))
  for (const [i, flight] of flights.entries()) {
    assert.equal(flight.start + (0.3 * flight.duration) / 1000, 600)
    if (!i) continue
    assert.ok(flight.size > flights[i - 1].size)
    assert.ok(flight.duration < flights[i - 1].duration)
  }
  assert.notDeepEqual(flights[0].frames, snowFlight(1, 623, 0.3, () => 0.5).frames)
})

test('A crystal changes direction, lands once and melts in place before recycling', () => {
  for (let i = 0; i < 80; i++) {
    const { frames, lane } = snowFlight(i, i * 1.17, i / 80, () => ((i * 13) % 80) / 80)
    assert.ok(lane >= 0 && lane < 1)
    assert.equal(frames[0].opacity, 0)
    assert.equal(frames.at(-1).opacity, 0)
    const points = frames.map(({ transform, opacity }) => {
      assert.ok(opacity >= 0 && opacity <= 1)
      const [, x, y] = transform.match(/translate3d\(([-.\d]+)vmin,([-.\d]+)dvh,0\)/)
      return [+x, +y]
    })
    const contact = points.at(-4)
    assert.ok(contact[1] > 55 && contact[1] < 91)
    assert.ok(points.some(([x], n) => n && points[n - 1][0] > x))
    assert.ok(points.some(([x], n) => n && points[n - 1][0] < x))
    for (let n = 1; n <= points.length - 4; n++) assert.ok(points[n][1] > points[n - 1][1])
    for (const point of points.slice(-3)) assert.deepEqual(point, contact)
    assert.ok(frames.at(-3).opacity > frames.at(-4).opacity)
    assert.ok(frames.at(-2).opacity < frames.at(-3).opacity)
  }
})
