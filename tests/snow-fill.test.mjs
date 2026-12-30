import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSnowFill, fillSeconds, snowFill, snowPressure } from '../src/valley/snowFill.js'
import { clearTraces, leaveTracks, prune, snowContact, snowSources } from '../src/valley/snowContact.js'
import { bearing, maxTracks, snowHistory } from '../src/parade/snowPressure.js'
import { snowTracks } from '../src/parade/snow.js'
import { weathers } from '../src/valley/solar.js'

const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-8, x + ' differs from ' + y)

test('Each weather profile fills prints gradually at the same rate on slow and fast displays', () => {
  assert.deepEqual(Object.keys(fillSeconds).sort(), [...weathers].sort())
  assert.ok(
    fillSeconds.blizzard < fillSeconds.snow &&
      fillSeconds.snow < fillSeconds.fog &&
      fillSeconds.fog < fillSeconds.clear,
  )
  for (const [mode, seconds] of Object.entries(fillSeconds)) {
    const field = createSnowFill(mode, 2)
    const start = field.total(50)
    for (const hz of [6, 30, 144]) {
      let last = 1
      for (let frame = 0; frame <= Math.ceil(hz * seconds); frame++) {
        const now = 50 + frame / hz
        const pressure = snowPressure(field.total(now) - start)
        assert.ok(pressure <= last && pressure >= 0)
        if (now < 50 + seconds - 1e-5) assert.ok(pressure > 0)
        last = pressure
      }
      close(last, 0)
    }
    close(field.total(50 + seconds / 2) - start, 0.5)
    close(snowPressure(field.total(3600) - start), 0)
  }
})

test('Clear → blizzard → fog → clear never resets a new or half-covered mark', () => {
  const fill = createSnowFill('clear', 100)
  const first = fill.total(100)
  const next = fill.total(103)
  close(fill.total(106) - first, 0.5)
  fill.change('blizzard', 106)
  close(fill.total(106) - first, 0.5)
  fill.change('fog', 106.45)
  close(fill.total(106.45) - next, 0.5)
  fill.change('clear', 108.7)
  close(fill.total(108.7) - first, 1)
  close(fill.total(108.7) - next, 0.75)
  fill.change('clear', 109)
  close(fill.total(111.7) - next, 1)
  assert.equal(snowPressure(fill.total(112) - first), 0)
})

test('A storm ending halfway does not deepen the old footprint, even with no frames during the switch', () => {
  const fill = createSnowFill('blizzard')
  const before = snowPressure(fill.total(0.9))
  fill.change('clear', 0.9)
  close(snowPressure(fill.total(0.9)), before)
  assert.ok(snowPressure(fill.total(6)) > 0)
  close(snowPressure(fill.total(6.9)), 0)
  for (let i = 0; i < 120; i++) {
    fill.change(weathers[i % 4], 7 + i * 0.012)
    assert.equal(snowPressure(fill.total(7 + i * 0.012)), 0)
  }
})

test('Figure, paws and blades share weather cover, leave on different clocks, and never replay airborne powder', () => {
  const game = { dataset: { weather: 'clear' } }
  const fill = snowFill(game)
  let cover = 0
  fill.total = () => cover
  const figures = snowContact(game, 'figure')
  const pos = (x) => [{ x, y: 30, id: 'frog', width: 20, depth: 2 }]
  figures.update(pos(25))
  figures.update(pos(65), 'frog')
  const [source] = snowSources(game)
  const cat = snowHistory('cat', 'left', fill)
  const paws = snowTracks(undefined, cat)
  paws.touch('kitten', 0, 10, 20, 20, 12, 1)
  paws.touch('kitten', 0.2, 15, 20, 20, 8, 1)
  paws.touch('kitten', 0.3, 25, 20, 20, 0, 1)
  assert.equal(cat.marks.length, 1)
  const fresh = cat.marks[0]
  assert.equal(fresh.cover, source.trail[0].cover)
  const draw = (time) => {
    const items = []
    paws.paint(time, (...args) => items.push(args))
    return items
  }
  assert.equal(draw(0.39).length, 2)
  const [step] = draw(1)
  cover = 0.5
  const [faded] = draw(2)
  close(faded[5] / step[5], snowPressure(cover))
  leaveTracks(game, cat.marks)
  assert.equal(fill.residual[0], fresh)
  assert.equal(cat.marks.length, 0)
  const skate = snowHistory('penguin', 'left', fill)
  const blade = { profile: bearing('skater'), width: 12, lift: 0, opacity: 1, y: 20 }
  skate.impact('skater', { ...blade, x: 0, time: 0, direction: 1, strength: 0.8 }, 10)
  skate.glide('skater', { ...blade, x: 0 }, 0)
  skate.glide('skater', { ...blade, x: 20 }, 0.1)
  leaveTracks(game, skate.marks)
  assert.equal(fill.residual.length, 3)
  assert.equal(new Set(fill.residual.map((m) => m.seed)).size, 3)
  assert.ok(fill.residual.slice(1).every((p) => !p.spray && p.profile.trail))
  cover = 1.01
  prune(fill.residual, cover)
  prune(source.trail, cover)
  assert.equal(fill.residual.length, 2)
  assert.equal(source.trail.length, 0)
  assert.equal(source.points.length, 1)
  clearTraces(game)
  figures.dispose()
  assert.equal(fill.residual.length, 0)
})

test('Back-to-back scenes retain at most one bounded set of departed impressions', () => {
  const game = {}
  const fill = snowFill(game)
  for (let i = 0; i < 5; i++) {
    const act = snowHistory('cat', 'right', fill)
    for (let j = 0; j < maxTracks; j++)
      act.impact('kitten', { x: j, y: 15, width: 12, strength: 0.5, time: j / 30 }, 3)
    leaveTracks(game, act.marks)
    assert.equal(fill.residual.length, maxTracks)
    assert.equal(fill.residual[0].seed, 1 + i * maxTracks)
  }
  prune(fill.residual, fill.total() + 4)
  assert.equal(fill.residual.length, 0)
})
