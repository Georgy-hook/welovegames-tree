import test from 'node:test'
import assert from 'node:assert/strict'
import { skyState } from '../src/valley/solar.js'
import { airPath, stormDensity } from '../src/valley/air.js'
import { blizzardFlight, snowCount, snowFlight, snowDrift } from '../src/snowfall.js'

test('A blizzard uses a bounded extra layer of fine crystals on phones and desktops', () => {
  for (const [w, h] of [
    [320, 568],
    [390, 844],
    [1366, 768],
    [3840, 2160],
  ]) {
    assert.equal(snowCount(0, w, h, true), 0)
    assert.equal(snowCount(1, w, h, true), snowCount(1, h, w, true))
    const normal = snowCount(1, w, h)
    const dense = snowCount(1, w, h, true)
    assert.ok(normal < dense && dense <= normal * 1.25 + 1 && dense <= 50)
    for (let i = 0; i < dense; i++) {
      const random = () => (i + 1) / (dense + 1)
      const storm = blizzardFlight(i, 600, 0, w / h, random)
      const calm = snowFlight(i, 600, 0, random)
      assert.ok(storm.size < calm.size && storm.duration < calm.duration)
      assert.ok(storm.frames.length <= 41)
    }
  }
})

test('Blizzard gusts travel diagonally across the clearing and stop at the edge or on the ground', () => {
  for (const aspect of [390 / 844, 844 / 390, 1366 / 768, 32 / 9]) {
    let fromSide = 0,
      toGround = 0
    for (let i = 0; i < 80; i++) {
      const f = blizzardFlight(i, 600, 0, aspect, () => (i % 5) / 5)
      const points = f.frames.map(({ transform, opacity }) => {
        assert.ok(opacity >= 0 && opacity <= 1)
        const [, dx, dy] = transform.match(/translate3d\(([-.\d]+)vw,([-.\d]+)dvh,0\)/)
        return [100 * f.lane + Number(dx), Number(dy)]
      })
      assert.equal(f.frames[0].opacity, 0)
      assert.equal(f.frames.at(-1).opacity, 0)
      if (points[0][1] > -4) {
        assert.ok(Math.abs(points[0][0] + 2) < 0.01)
        fromSide++
      }
      const last = points.at(-1)
      if (last[0] < 101.99) {
        assert.deepEqual(points.at(-3), last)
        assert.ok(last[1] >= 57 && last[1] <= 86)
        toGround++
      } else assert.ok(Math.abs(last[0] - 102) < 0.01)
      const travel = (aspect * (last[0] - points[0][0])) / (last[1] - points[0][1])
      assert.ok(travel > 0.8 && travel < 1.22)
      for (let n = 1; n < points.length; n++) {
        assert.ok(points[n][0] >= points[n - 1][0] && points[n][1] >= points[n - 1][1])
      }
    }
    assert.ok(fromSide > 0 && fromSide < 80 && toGround > 0 && toGround < 80)
  }
})

test('Nearby crystals cross the ground in front of the lamps in portrait and landscape', () => {
  for (const aspect of [390 / 844, 844 / 390, 1366 / 768]) {
    const covered = new Set()
    for (let i = 0; i < 128; i++) {
      const flight = blizzardFlight(i, 600, 0, aspect, () => 0.5, false, true)
      assert.ok(flight.duration < 6500 && flight.frames.length <= 25)
      for (const { transform, opacity } of flight.frames) {
        assert.ok(opacity >= 0 && opacity <= 1)
        const [, dx, dy] = transform.match(/translate3d\(([-.\d]+)vw,([-.\d]+)dvh,0\)/)
        const x = flight.lane * 100 + Number(dx)
        if (opacity > 0.25 && dy > 55 && dy < 78 && x >= 0 && x < 100) covered.add(Math.floor(x / 20))
      }
    }
    assert.equal(covered.size, 5)
  }
})

test('Clear weather restores the same brass. The distant lamp is veiled before the gifts', () => {
  const front = airPath(790, 1000),
    rear = airPath(630, 1000)
  assert.ok(rear > front && front > 0)
  assert.equal(airPath(1260, 2000), rear)
  for (const time of [0, 420, 720, 1020]) {
    const opacity = (weather) => stormDensity(skyState(time, weather).light.haze) * rear
    assert.equal(opacity('clear'), 0)
    assert.equal(opacity('snow'), 0)
    assert.ok(opacity('blizzard') > 0.35 && opacity('blizzard') < opacity('fog'))
    assert.ok(airPath(0, 1000) * stormDensity(1) < 1)
  }
})

test('Switching into a blizzard keeps the gust clock and skips expired compositor keys', () => {
  for (const progress of [0, 0.12, 0.38, 0.79, 0.97, 1]) {
    const args = [2, 600, progress, 0.46, () => 0.5]
    const full = blizzardFlight(...args)
    const active = blizzardFlight(...args, true)
    assert.ok(active.frames.length >= 2)
    assert.deepEqual(active.frames, full.frames.slice(-active.frames.length))
    assert.ok(active.delay <= active.duration * progress + 1e-8)
    assert.ok(Math.abs(active.start + (active.duration * progress) / 1000 - 600) < 1e-8)
    const flake = {
      index: 2,
      left: 50,
      landAt: active.landAt,
      animation: { currentTime: active.duration * progress },
    }
    const wind = snowDrift(flake, { direction: 1, startedAt: 10, duration: 6600 }, 10)
    if (flake.landAt - flake.animation.currentTime < 180) assert.equal(wind, undefined)
    else assert.ok(wind.duration <= flake.landAt - flake.animation.currentTime)
  }
})
