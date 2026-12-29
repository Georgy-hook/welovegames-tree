import test from 'node:test'
import assert from 'node:assert/strict'
import { growth } from '../src/tree/growth.js'
import {
  clearingSources,
  incidentLight,
  lightSource,
  periods,
  porchSources,
  pulseAt,
  strandSources,
  treeSources,
} from '../src/nightLight.js'

const field = { mapWidth: 1672, mapHeight: 941, treeWidth: 400, treeLeft: 630, treeTop: 200 }

test('each strand and the crown share smooth, periodic energy with moving visitors', () => {
  for (const [channel, cycle] of periods.entries()) {
    for (const phase of [0, 0.5, 721]) {
      const centre = phase * cycle
      assert.equal(pulseAt(channel, centre), phase === 0.5 ? 1 : 0)
      for (const dt of [-1, 1])
        assert.ok(Math.abs(pulseAt(channel, centre + dt) - pulseAt(channel, centre)) < 1e-6)
    }
    assert.equal(pulseAt(channel, cycle / 4), 0.5)
    assert.equal(pulseAt(channel, cycle * 0.75), 0.5)
  }
})

test('tree lights follow actual boughs, changing palette does not move them', () => {
  for (const height of [110, 510, 1850]) {
    const model = growth({ seed: 200, height })
    const [left, right] = strandSources(model)
    assert.ok(left.x < 0 && right.x > 0 && left.z > 0 && right.z > 0)
    const honey = treeSources(model, 'honey', 'gold')
    const ice = treeSources(model, 'ice', 'ice')
    for (const [i, warm] of honey.entries()) {
      const cool = ice[i]
      assert.deepEqual([cool.x, cool.y, cool.radius], [warm.x, warm.y, warm.radius])
      assert.ok(warm.r > warm.b && cool.r < cool.b)
    }
  }
})

test('growing about the trunk preserves incidence at the same relative height', () => {
  const sources = treeSources(growth({ seed: 9, height: 900 }), 'aurora', 'ruby')
  const sample = (s) => incidentLight(field, sources, [], [], 830 + s * 60, 680 + s * 10, 49 * s, 111, s)
  assert.deepEqual(sample(0.5), sample(1))
  assert.ok(sample(1).r > 0)
  assert.equal(incidentLight(field, sources, [], [], 0, 0, 45, 0), undefined)
  assert.equal(incidentLight(null, sources, [], [], 0, 0, 45, 0), undefined)
})

test('a moving actor crosses the street lamp smoothly from the correct side', () => {
  const village = porchSources(field)
  const { x, y } = village[0]
  assert.deepEqual([x, y], [439, 564])
  const at = (dx, now) => incidentLight(field, [], [village[0]], [], x + dx, y, 70, now)
  assert.ok(at(-15, 0).side > 0 && at(15, 0).side < 0)
  assert.equal(at(0, 0).channel, null)
  assert.deepEqual(at(0, 0), at(0, 3100))
  assert.ok(at(0, 0).r > at(100, 0).r)
  assert.equal(at(315, 0), undefined)
  assert.equal(porchSources({ mapWidth: 390, mapHeight: 844 }).length, 2)
})

test('only lit lanterns contribute, multiple colours mix without clipping', () => {
  assert.deepEqual(clearingSources(undefined), [])
  const blue = clearingSources([{ key: 'ice', size: 80, x: 900, y: 520 }])
  const red = lightSource(900, 520, 120, 40, 0xff0000, 1.8)
  const sample = (lights, now) => incidentLight(field, [], [], lights, 900, 520, 40, now)
  assert.ok(sample(blue, 0).b < sample(blue, periods[1] / 2).b)
  const mix = sample([...blue, red], 0)
  assert.ok(mix.r < 1 && mix.r > mix.b && mix.b > mix.g && mix.g > 0)
  assert.equal(mix.channel, null)
})
