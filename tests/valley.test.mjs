import test from 'node:test'
import assert from 'node:assert/strict'
import { InstancedMesh, Matrix4, Vector3 } from 'three'
import { readMinute, manualMinute, localMinute, skyState, weathers } from '../src/valley/solar.js'
import { setClock } from '../src/valley/clockHands.js'
import { street } from '../src/valley/street.js'

test('Only explicit civil minutes override the local clock, including midnight', () => {
  for (const val of [null, '', 'auto', '0', '720', 'manual:012', 'manual:NaN', 'manual:1440', 'manual:'])
    assert.equal(manualMinute(val), null)
  for (const n of [0, 1, 721, 1439]) assert.equal(manualMinute('manual:' + n), n)
  assert.equal(localMinute(new Date(2026, 11, 30, 7, 5, 45)), 425)
  for (const val of ['', '-1', '012', '1440', '3.5', '0x11', 'auto', null, undefined])
    assert.equal(readMinute(val), null)
  for (const val of [0, 1, 719, 1439]) assert.equal(readMinute(String(val)), val)
})

test('All four skies have continuous sun, sky and shadow directions including midnight', () => {
  for (const weather of weathers) {
    let last = skyState(1439, weather)
    for (let n = 0; n < 1440; n++) {
      const next = skyState(n, weather)
      assert.equal(next.day, n >= 420 && n < 1020)
      assert.equal(next.light.daylight, next.daylight)
      assert.ok(next.daylight >= 0 && next.daylight <= 1)
      assert.ok(Math.abs(next.daylight - last.daylight) < 0.013)
      assert.ok(next.horizon.every((v, i) => v >= 0 && v <= 1 && Math.abs(v - last.horizon[i]) < 0.025))
      assert.ok(next.light.key.every((v, i) => Math.abs(v - last.light.key[i]) < 0.01))
      last = next
    }
  }
  assert.ok(skyState(720, 'fog').light.opacity < skyState(720, 'clear').light.opacity)
  assert.ok(skyState(420, 'clear').dusk > skyState(420, 'blizzard').dusk)
})

test('All four tower faces keep the selected minute across noon, midnight and return to local time', () => {
  const tower = new Matrix4()
    .makeTranslation(-4, -0.054, -38)
    .multiply(new Matrix4().makeRotationY(0.18))
    .scale(new Vector3(0.69, 0.69, 0.69))
  const parts = new Map(
    ['Clocktower', 'HourHand', 'MinuteHand'].map((k) => [k, new InstancedMesh(undefined, undefined, 6)]),
  )
  parts.get('Clocktower').setMatrixAt(0, tower)
  const now = new Date(2026, 11, 30, 17, 47)
  const pivot = new Vector3(0, 4.44, 1.8)
  for (const [saved, hourAngle, minuteAngle] of [
    ['manual:195', 97.5, 90],
    ['manual:720', 0, 0],
    ['manual:1439', 359.5, 354],
    ['manual:0', 0, 0],
    ['manual:1', 0.5, 6],
    ['auto', 173.5, 282],
  ]) {
    const state = skyState(manualMinute(saved) ?? localMinute(now))
    setClock(parts, state.minute)
    for (let i = 0; i < 4; i++) {
      const frame = tower.clone().multiply(new Matrix4().makeRotationY((i * Math.PI) / 2))
      for (const [name, degrees] of [
        ['HourHand', hourAngle],
        ['MinuteHand', minuteAngle],
      ]) {
        const hand = new Matrix4()
        parts.get(name).getMatrixAt(i, hand)
        const relative = frame.clone().invert().multiply(hand)
        assert.ok(pivot.clone().applyMatrix4(relative).distanceTo(pivot) < 0.00001)
        const angle = (degrees * Math.PI) / 180
        assert.ok(
          new Vector3(0, 1, 0)
            .transformDirection(relative)
            .distanceTo(new Vector3(Math.sin(angle), Math.cos(angle), 0)) < 0.00001,
          saved + ' ' + name + ' on face ' + i,
        )
      }
    }
  }
})

test('Landscape, phone and ultrawide layouts fit their GPU batches and each have one tower', () => {
  for (const aspect of [0.39, 0.462, 0.65, 1, 1.3, 1.31, 1.8, 2.4, 3.55]) {
    const { set, lamps } = street(aspect)
    const counts = {}
    for (const { name, scale, x, y, z, yaw } of set) {
      counts[name] = (counts[name] || 0) + 1
      assert.ok(counts[name] <= (['Spruce', 'Fir'].includes(name) ? 24 : 6), name)
      assert.ok(scale > 0 && [scale, x, y, z, yaw].every(Number.isFinite))
    }
    assert.equal(counts.Clocktower, 1)
    assert.equal(counts.Lamp, 4)
    assert.equal(counts.Snowfield, 1)
    assert.ok(lamps.every(([x, y, z, energy]) => Number.isFinite(x) && y > 0 && z < 0 && energy > 0))
  }
})
