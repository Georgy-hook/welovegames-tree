import assert from 'node:assert/strict'
import { test } from 'node:test'
import { scenes } from '../src/parade/catalog.js'
import { playForest } from '../src/parade/forest.js'
import { visitorStop } from '../src/parade/visitorStop.js'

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

test('Elf strides have a flight phase and do not drag either boot along the ground', () => {
  for (const id of ['elf-mail', 'elf-gifts', 'elf-juggle']) {
    const layout = layouts[1]
    let planted
    const seen = new Set()
    for (let i = 0; i < 1000; i++) {
      const { hero, feet } = capture(id, layout, i / 1000)
      if (hero.frame >= 4 || feet.hero.lift) {
        planted = undefined
        continue
      }
      assert.ok(hero.frame === 1 || hero.frame === 3)
      seen.add(hero.frame)
      if (planted !== undefined) assert.ok(Math.abs(feet.hero.x - planted) < 0.008 * hero.width)
      planted = feet.hero.x
    }
    assert.deepEqual([...seen].sort(), [1, 3])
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

test('After the obstacle the skater faces the path again in view on both banks', () => {
  for (const side of ['left', 'right'])
    for (const layout of layouts) {
      for (const id of ['penguin-race', 'penguin-avalanche']) {
        const race = id === 'penguin-race'
        let checked = false,
          forward = false
        for (let i = 0; i < 1000; i++) {
          const { skater, feet, bunny } = capture(id, { ...layout, side }, i / 1000)
          if (race && Math.abs(bunny.x - skater.x) < skater.width * 0.06) {
            assert.equal(skater.frame, 1)
            assert.ok(skater.angle < -6)
          }
          if (skater.frame === (race ? 5 : 4)) checked = true
          if (checked && skater.frame < 4) {
            assert.equal(feet.skater.lift, 0)
            assert.ok(skater.x + skater.width * 0.33 < layout.w, id + ' gaze returns offscreen')
            forward = true
            break
          }
        }
        assert.ok(forward)
      }
    }
})

test('A narrow bank keeps the skater visible when the rabbit passes overhead', () => {
  for (const side of ['left', 'right']) {
    const layout = {
      w: 390,
      size: 67,
      stop: 47,
      floor: 342,
      h: 501,
      top: 202,
      rail: 0,
      treeWidth: 322,
      side,
    }
    const horn = { left: 21, right: 88, bottom: 489 }
    const id = 'penguin-race'
    Object.assign(layout, visitorStop(id, side, layout, { ...layout, gramophone: horn }))
    let crossed = false
    let turned = false
    let forward = false
    for (let frame = 0; frame < 1000; frame++) {
      const { skater, bunny } = capture(id, layout, frame / 1000)
      if (Math.abs(skater.x - bunny.x) < 0.06 * skater.width) {
        assert.ok(skater.x - 0.24 * skater.width > layout.w / 2 + 0.4 * layout.treeWidth)
        assert.equal(skater.frame, 1)
        crossed = true
      }
      if (crossed && skater.frame === 5) turned = true
      if (turned && skater.frame < 4) {
        assert.ok(skater.x + skater.width * 0.33 < layout.w)
        forward = true
        break
      }
    }
    assert.ok(crossed && turned && forward)
  }
})

test('A bell already behind the skater never holds its gaze', () => {
  for (const layout of layouts)
    for (let i = 0; i <= 500; i++) {
      const shot = capture('penguin-bells', layout, i / 500)
      if (shot.skater.frame !== 4) continue
      assert.ok(
        Object.values(shot).some(
          (item) =>
            item.asset === 'bell' &&
            item.x > shot.skater.x &&
            item.x - shot.skater.x < 0.86 * layout.size,
        ),
      )
    }
})

test('Elf follows the outgoing angle, then looks ahead before setting off', () => {
  assert.equal(capture('elf-mail', layouts[0], 0.51).hero.frame, 4)
  assert.equal(capture('elf-mail', layouts[2], 0.51).hero.frame, 5)
  for (const layout of layouts) {
    assert.equal(capture('elf-mail', layout, 0.55).hero.frame, 6)
    assert.equal(capture('elf-juggle', layout, 0.617).hero.frame, 4)
    assert.equal(capture('elf-gifts', layout, 0.59).hero.frame, 7)
    assert.equal(capture('elf-gifts', layout, 0.66).hero.frame, 6)
  }
})

test('Envelope travels continuously through the catch, wind-up and throw at different frame rates', () => {
  for (const layout of layouts) {
    const read = (p) => capture('elf-mail', layout, p).letter
    const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) / layout.size
    for (const cut of [0.19, 0.205, 0.268, 0.311, 0.34, 0.369, 0.437, 0.46]) {
      assert.ok(distance(read(cut - 1e-7), read(cut + 1e-7)) < 0.001)
    }
    for (const fps of [15, 30, 60, 120]) {
      const dt = 1000 / (scenes.find((s) => s.id === 'elf-mail').duration * fps)
      for (let p = 0.34; p < 0.46; p += dt) {
        assert.ok(distance(read(p), read(p + dt)) * fps < 1.4)
      }
    }
  }
})

test('The last gift has settled on the lid before it rolls away', () => {
  for (const layout of layouts) {
    const rest = capture('elf-gifts', layout, 0.462)
    const settled = capture('elf-gifts', layout, 0.51)
    const gap = ({ parcel1, parcel2 }) => parcel1.y - parcel2.y
    assert.ok(Math.abs(gap(rest) - gap(settled)) < 0.005 * layout.size)
  }
})

test('The body follows the jump across both airborne pose changes', () => {
  // Alpha centroids in the spring, tuck and extension drawings.
  const centers = { 7: [175, 135], 8: [164, 174], 9: [183, 152] }
  function center({ x, y, width, angle, frame }) {
    const [u, v] = centers[frame]
    const c = (Math.cos((angle * Math.PI) / 180) * width) / 320
    const s = (Math.sin((angle * Math.PI) / 180) * width) / 320
    return [x + c * (u - 160) - s * (v - 160), y + s * (u - 160) + c * (v - 160)]
  }
  for (const layout of layouts) {
    const read = (p) => capture('penguin-avalanche', layout, p).skater
    let last = read(0)
    let cuts = 0
    for (let i = 1; i <= 200; i++) {
      const skater = read(i / 200)
      if (last.frame >= 7 && skater.frame === last.frame + 1) {
        let start = (i - 1) / 200
        let end = i / 200
        while (end - start > 1e-6) {
          const mid = (start + end) / 2
          if (read(mid).frame === last.frame) start = mid
          else end = mid
        }
        const [x, y] = center(read(end))
        const [px, py] = center(read(start))
        assert.ok(Math.hypot(x - px, y - py) < 0.028 * skater.width)
        cuts++
      }
      last = skater
    }
    assert.equal(cuts, 2)
  }
})
