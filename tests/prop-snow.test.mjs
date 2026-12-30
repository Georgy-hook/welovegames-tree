import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  snowContact,
  snowSources,
  trailLimit,
  trailLife,
  trailPressure,
} from '../src/valley/snowContact.js'

const foot = (x, y = 210, id = 'lamb') => ({ id, x, y, width: 20, depth: 2 })
function slide() {
  const game = {}
  const figures = snowContact(game, 'figure')
  figures.update([foot(52)])
  return { figures, base: [...snowSources(game)][0] }
}

test('Soles survive a delayed valley load and keep cached hits until they move', () => {
  const game = {}
  const lamps = snowContact(game, 'lantern')
  const parcels = snowContact(game, 'gift')
  lamps.update([foot(10), foot(20), foot(30)])
  parcels.update([foot(110)])
  const [glass, paper] = snowSources(game)
  const old = glass.points
  let draws = 0
  game.snowBed = {
    invalidate() {
      ++draws
    },
  }
  lamps.update([foot(10), foot(20), foot(30)])
  assert.equal(draws, 0)
  assert.equal(glass.points, old)
  lamps.update([foot(11), foot(20), foot(30)], 'lamb')
  assert.notEqual(glass.points[0], old[0])
  assert.equal(glass.points[2], old[2])
  assert.equal(glass.trail.length, 0)
  assert.equal(draws, 1)
  parcels.dispose()
  parcels.update([foot(115)])
  assert.equal(draws, 2)
  assert.deepEqual(paper.points, [])
  assert.deepEqual([...snowSources(game)], [glass])
  lamps.update([foot(NaN), { ...foot(10), width: 0 }, { ...foot(12), across: Infinity }])
  assert.deepEqual(glass.points, [])
  lamps.dispose()
  assert.equal(snowSources(game).size, 0)
})

test('One fast move and many small ones leave the same continuous groove from the old foot', () => {
  const single = slide()
  const slow = slide()
  single.figures.update([foot(172)], 'lamb')
  for (let x = 53; x <= 172; x++) slow.figures.update([foot(x)], 'lamb')
  const marks = single.base.trail
  assert.ok(marks.length >= 10)
  assert.ok(marks[0].head)
  assert.deepEqual(
    slow.base.trail.filter((p) => p.head),
    [slow.base.trail[0]],
  )
  assert.equal(marks.length, slow.base.trail.length)
  let end = 52
  for (const [i, p] of marks.entries()) {
    assert.ok(Math.abs(p.x - p.dx / 2 - end) < 1e-6)
    assert.ok(Math.abs(p.x - slow.base.trail[i].x) < 1e-6)
    assert.equal(p.dy, 0)
    end = p.x + p.dx / 2
  }
  assert.ok(172 - end < 10)
  single.figures.update([foot(172)], 'lamb')
  assert.equal(marks.length, slow.base.trail.length)
  single.figures.update([foot(172, 125)], 'lamb')
  assert.ok(marks.at(-1).dy < 0)
})

test('No trail across a relocation, changed tree, resized base, swap or turn', () => {
  const { figures, base } = slide()
  figures.update([foot(53)], 'lamb')
  figures.update([foot(615)])
  figures.update([foot(617)], 'lamb')
  figures.update([{ ...foot(100), width: 15 }], 'lamb')
  figures.update([foot(200, 218, 'frog')], 'frog')
  figures.update([foot(200, 218, 'frog')])
  assert.deepEqual(base.trail, [])
  figures.update([foot(175, 218, 'frog')], 'frog')
  assert.ok(base.trail.length > 0)
  assert.ok(base.trail.every((p) => p.x > 175 && p.x < 200))
  figures.reset()
  figures.update([foot(200, 218, 'frog')], 'frog')
  assert.deepEqual(base.trail, [])
  assert.equal(base.cursor, null)
})

test('A fast sweep has bounded memory and its snow settles smoothly', () => {
  const { figures, base } = slide()
  for (let i = 0; i < 42; i++) figures.update([foot(i % 2 ? 10 : 800)], 'lamb')
  assert.equal(base.trail.length, trailLimit)
  assert.ok(base.trail.at(-1).x < 25)
  assert.equal(trailPressure(0), 1)
  assert.equal(trailPressure(0.34), 1)
  let prior = 1
  for (let ms = 0; ms <= 3400; ms += 16) {
    const current = trailPressure(ms / 1000)
    assert.ok(current <= prior && prior - current < 0.01)
    prior = current
  }
  assert.equal(trailPressure(trailLife), 0)
  assert.equal(prior, 0)
  figures.dispose()
  assert.deepEqual(base.trail, [])
})
