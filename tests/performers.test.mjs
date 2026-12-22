import assert from 'node:assert/strict'
import { test } from 'node:test'
import { scenes } from '../src/parade/catalog.js'
import { playForest } from '../src/parade/forest.js'

const layouts = [
  { w: 320, size: 52, stop: 35, floor: 255 },
  { w: 390, size: 67, stop: 47, floor: 405 },
  { w: 844, size: 45, stop: 191, floor: 151 },
  { w: 1366, size: 105, stop: 441, floor: 510 },
  { w: 1440, size: 118, stop: 254, floor: 565, side: 'right', rail: 97, gramophone: { left: 194 } },
  { w: 1920, size: 142, stop: 586, floor: 727 },
]

function capture(id, layout, p) {
  const shot = { p, feet: {} }
  playForest({
    ...scenes.find((scene) => scene.id === id),
    ...layout,
    p,
    cue() {},
    sprite(key, actor, frame, x, y, width, angle) {
      shot[key] = { actor, frame, x, y, width, angle }
    },
    prop(key, asset, x, y, width, angle, opacity, origin = x) {
      shot[key] = { asset, x, y, width, angle, opacity, origin }
    },
    ground(key, x, y, width, lift) {
      shot.feet[key] = { x, y, width, lift }
    },
  })
  return shot
}

test('The elf looks up, receives the envelope on the same slope as the boots, then sends it away', () => {
  for (const layout of layouts) {
    const read = (p) => capture('elf-mail', layout, p)
    assert.equal(read(0.25).hero.frame, 4)
    for (const p of [0.34, 0.36, 0.4, 0.43]) {
      const { hero, letter, feet } = read(p)
      assert.ok([7, 8].includes(hero.frame))
      assert.equal(feet.hero.lift, 0)
      assert.equal(letter.origin, hero.x)
      assert.ok(letter.x - hero.x > 0.26 * hero.width, 'envelope overlaps the face')
      assert.ok(letter.y > hero.y - 0.16 * hero.width, 'envelope is at eye level')
    }
    const launch = read(0.46)
    const free = read(0.46001)
    assert.ok(
      Math.hypot(free.letter.x - launch.letter.x, free.letter.y - launch.letter.y) < layout.size * 0.01,
    )
    assert.ok(read(0.51).letter.y < launch.letter.y)
    assert.equal(read(0.66).letter.origin, read(0.66).letter.x)
  }
})

test('The elf watches a high throw, cushions the last catch and checks each level of the tower', () => {
  for (const layout of layouts) {
    const high = capture('elf-juggle', layout, 0.31)
    assert.equal(high.hero.frame, 4)
    assert.ok(high.toss0.y < high.hero.y - layout.size * 0.6)
    const last = capture('elf-juggle', layout, 0.652)
    assert.equal(last.hero.frame, 7)
    assert.ok(last.toss2.x > last.hero.x + layout.size * 0.24)
    assert.equal(last.toss2.origin, last.hero.x)
    const look = [0.26, 0.37, 0.48].map((p) => capture('elf-gifts', layout, p).hero.frame)
    assert.deepEqual(look, [7, 6, 5])
  }
})

test('A skater reads each marker and checks the runner after the overtake', () => {
  for (const layout of layouts) {
    const markers = new Set()
    let glance = false,
      crossing = false
    for (let i = 0; i < 500; i++) {
      const turn = capture('penguin-bells', layout, i / 500)
      for (let j = 0; turn['bell' + j]; j++) {
        const ahead = turn['bell' + j].x - turn.skater.x
        if (ahead > 0.28 * layout.size && ahead < 0.7 * layout.size) {
          assert.equal(turn.skater.frame, 4)
          markers.add(j)
        }
      }
      const { skater, bunny, feet } = capture('penguin-race', layout, i / 500)
      if (Math.abs(skater.x - bunny.x) < 0.22 * skater.width) {
        assert.ok(feet.bunny.lift > 0.79 * skater.width)
        crossing = true
      }
      if (skater.frame === 5) {
        assert.ok(crossing && skater.x > bunny.x)
        glance = true
      }
    }
    assert.equal(markers.size, layout.stop > layout.size * 1.64 ? 4 : 2)
    assert.ok(crossing && glance)
  }
})

test('The skater spots the snowball before takeoff, tucks over it and lands in view', () => {
  for (const layout of layouts) {
    const seen = []
    let flight = 0,
      landing
    for (let i = 0; i <= 500; i++) {
      const { skater, drift, feet } = capture('penguin-avalanche', layout, i / 500)
      if (skater.frame >= 4 && seen.at(-1) !== skater.frame) seen.push(skater.frame)
      if (feet.skater.lift > 0) flight++
      else if (flight && !landing) landing = skater
      if (Math.abs(skater.x - drift.x) < 0.22 * skater.width) {
        assert.equal(skater.frame, 8)
        assert.ok(feet.skater.lift > drift.width)
      }
    }
    assert.deepEqual(seen, [5, 6, 7, 8, 9, 6, 4])
    assert.ok(flight > 0 && flight / 500 < 0.15)
    assert.ok(landing.x + 0.27 * landing.width < layout.w)
    if (layout.gramophone) {
      // The leading skate lands before the snowbank turns back uphill.
      assert.ok(layout.w - landing.x > layout.gramophone.left - 0.27 * landing.width)
    }
  }
})
