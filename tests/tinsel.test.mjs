import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { growth, sameTree } from '../src/tree/growth.js'
import { stageFor, crowns, stages } from '../src/tree/stages.js'
import { CROWN_IDS } from '../shared/genes.mjs'
import {
  branchHooks,
  foilScale,
  onStrand,
  pullStyle,
  shuffleTinsel,
  strandAnchors,
  tinselPath,
  withPin,
} from '../src/tree/tinselPath.js'

const base = { seed: 3821, species: 'fir', height: 110, color: 'green' }
const style = { turns: 3, sag: 60, phase: 110 }
test('Blender foil carries vertex colours and has no stray scene objects', () => {
  const glb = readFileSync(new URL('../public/tree/tinsel.glb', import.meta.url))
  const document = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)))
  assert.equal(document.meshes.length, 1)
  const { POSITION, COLOR_0 } = document.meshes[0].primitives[0].attributes
  assert.equal(document.accessors[POSITION].count, document.accessors[COLOR_0].count)
  assert.ok(glb.length < 30000)
})
test('new graft silhouettes replace stale branch projections even at the same height and seed', () => {
  assert.deepEqual(
    crowns.map((c) => c.id),
    CROWN_IDS,
  )
  const old = growth(base)
  const sibling = growth({ ...base, crown: 'cascade' })
  assert.equal(sameTree(old, sibling), false)
  assert.equal(sameTree(sibling, growth({ ...base, crown: 'cascade', tinsel: style })), true)
})
test('front and back coils stay inside the frame and grow on every silhouette', () => {
  for (const crown of CROWN_IDS)
    for (const species of ['pine', 'fir', 'spruce']) {
      let last = 0
      for (const { from: height } of stages) {
        const model = growth({ ...base, species, crown, height })
        const width = foilScale(model, 3)
        assert.ok(width > last)
        last = width
        for (const turns of [1, 3, 5]) {
          const path = tinselPath(model, { ...style, turns })
          const pins = strandAnchors(path)
          assert.ok(pins.length >= 1 && pins.length <= 15)
          assert.ok(path.some((p) => p.z > 3) && path.some((p) => p.z < -3))
          assert.ok(path.every((p) => Math.abs(p.x) < 38 && p.y > 10 && p.y < 80))
          for (const pin of pins) {
            const choices = branchHooks(model, pin, pins)
            assert.ok(choices.length, JSON.stringify({ turns, height, crown, species, pin }))
            assert.ok(choices.every((p) => Math.hypot((p.x - pin.x) * 0.8, p.y - pin.y) >= 9))
          }
        }
      }
    }
})
test('both ends stay tucked for all starting angles without hiding existing pins', () => {
  const tree = growth(base)
  for (const turns of [1, 2, 3, 4, 5]) {
    for (let phase = 0; phase < 360; phase += 4) {
      const path = tinselPath(tree, { ...style, turns, phase })
      const handles = strandAnchors(path)
      assert.ok(handles.length)
      assert.ok(handles.every(({ slot }) => slot >= 10 && slot <= path.length - 11))
      assert.ok(strandAnchors(path, [{ slot: 4 }]).some((h) => h.slot === 4 && h.pinned))
    }
  }
})

test('one pinned point survives a second attachment, redraw, growth, and individual undo', () => {
  const tree = growth({ ...base, crown: 'pagoda', height: 460 })
  const anchors = strandAnchors(tinselPath(tree, style))
  const a = anchors[0],
    b = anchors.at(-1)
  const p = branchHooks(tree, a, anchors)[0],
    q = branchHooks(tree, b, anchors)[0]
  const next = withPin(style, a.slot, p)
  const both = withPin(next, b.slot, q)
  assert.deepEqual(withPin(both, b.slot, null), next)
  assert.deepEqual(withPin(next, a.slot, null), style)
  const cord = tinselPath(tree, both)
  for (const [h, point] of [
    [a, p],
    [b, q],
  ]) {
    const pos = cord[h.slot]
    assert.ok(Math.abs(pos.x / 0.8 + 50 - point.x) < 1e-6)
    assert.ok(Math.abs(100 - pos.y - point.y) < 1e-6)
    assert.ok(onStrand(cord, { width: 800, height: 1000, top: 0, left: 0 }, point.x * 8, point.y * 10))
  }
  const grown = growth({ ...tree, height: 900 })
  assert.deepEqual(
    strandAnchors(tinselPath(grown, both), both.pins)
      .filter((p) => p.pinned)
      .map((p) => p.slot),
    both.pins.map((p) => p.slot),
  )
  assert.equal(stageFor(grown.height).index, 4)
  assert.equal(shuffleTinsel(tree, both, () => 0.5).pins, undefined)
  assert.deepEqual(pullStyle(style, -1, 1), { turns: 3, sag: 100, phase: 20 })
})

test('growth and grafts preserve distinct pins on every pair of silhouettes', () => {
  const shape = { ...base, seed: 4381, height: 550, species: 'spruce' }
  for (const crown of CROWN_IDS) {
    const model = growth({ ...shape, crown })
    let value = { ...style, turns: 5, sag: 30 }
    for (let i = 0; i < 15; i++) {
      const handles = strandAnchors(tinselPath(model, value), value.pins)
      const h = handles.find((h) => !h.pinned)
      if (!h) break
      const [hook] = branchHooks(model, h, handles)
      assert.ok(hook)
      value = withPin(value, h.slot, hook)
    }
    const before = structuredClone(value)
    assert.ok(before.pins.length >= 5)
    for (const other of CROWN_IDS) {
      const grown = growth({ ...shape, crown: other, height: 1760, species: 'fir' })
      const handles = strandAnchors(tinselPath(grown, value), value.pins).filter((x) => x.pinned)
      assert.equal(handles.length, before.pins.length)
      for (const [i, p] of handles.entries())
        for (const q of handles.slice(i + 1))
          assert.ok(Math.hypot((p.x - q.x) * 0.8, p.y - q.y) >= 8.99, crown + ' to ' + other)
      assert.deepEqual(value, before)
    }
  }
})

test('crossing the phase slider seam leaves the same drape after one turn', () => {
  const tree = growth(base)
  const before = tinselPath(tree, { ...style, phase: 0 })
  const after = tinselPath(tree, { ...style, phase: 360 })
  for (const [i, p] of before.entries()) {
    const q = after[i]
    assert.equal(p.front, q.front)
    assert.ok(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < 1e-8)
  }
})

test('steep front spans do not double back between fastenings or hang past the shoulder', () => {
  const model = growth({ ...base, species: 'pine', height: 140 })
  // An orthographic picking pass with a wide lower tier and a narrower shoulder.
  const width = 400,
    height = 500
  const pixels = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    const radius = y < 280 ? 76 : 109
    for (let x = width / 2 - radius; x <= width / 2 + radius; x++) pixels[(x + y * width) * 4 + 3] = 155
  }
  const map = { width, height, pixels, model }
  const pins = [
    { slot: 25, x: 51, y: 32 },
    { slot: 36, x: 53, y: 50 },
    { slot: 47, x: 53, y: 66 },
    { slot: 97, x: 32, y: 81 },
    { slot: 108, x: 40, y: 48 },
    { slot: 119, x: 66, y: 39 },
  ]
  const path = tinselPath(model, { turns: 2, phase: 0, sag: 47, pins }, map)
  for (const { slot, x, y } of pins) {
    assert.ok(path[slot].front)
    assert.ok(Math.abs(path[slot].x - (x - 50) * 0.8) < 1e-7)
    assert.equal(path[slot].y, 100 - y)
  }
  for (const [a, b] of [
    [25, 36],
    [36, 47],
    [97, 108],
    [108, 119],
  ]) {
    for (let j = a + 1; j <= b; j++) {
      assert.ok(path[j].front)
      assert.ok(path[j].x >= path[j - 1].x - 1e-7)
    }
  }
  assert.ok(path.every((p) => Math.abs(p.x) < 22))
  assert.ok(path.every((p) => p.y < 45 || Math.abs(p.x) < 15.25))
})
