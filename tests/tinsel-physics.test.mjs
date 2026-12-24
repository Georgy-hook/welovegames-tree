import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { Scene, Vector3, Matrix4, ShaderLib } from 'three'
import { growth } from '../src/tree/growth.js'
import { createStrand } from '../src/tree/tinselPhysics.js'
import { createTinsel } from '../src/tree/tinselStage.js'
import { tinselPath } from '../src/tree/tinselPath.js'

const tree = { ...growth({ height: 880, species: 'fir', seed: 123 }), treeKey: 'my' }
const style = { turns: 3, sag: 71, phase: 0 }
const pins = [{ slot: 24 }, { slot: 48 }]
const path = tinselPath(tree, style)
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-5, x + ' != ' + y)
const editor = (slot, dx, dy) => ({
  slot,
  x: 50 + (path[slot].x + dx) / 0.8,
  y: 100 - path[slot].y - dy,
})

test('putting on a strand has weight, settles exactly and leaves static hooks untouched', () => {
  const strand = createStrand()
  strand.fit(path, pins)
  let above = false,
    below = false
  for (let t = 0; t <= 1700; t += 34) {
    strand.step(t)
    for (const slot of [0, 24, 48, path.length - 1]) assert.deepEqual(strand.points[slot], path[slot])
    above ||= strand.points[36].y > path[36].y + 0.3
    below ||= strand.points[36].y < path[36].y - 0.03
  }
  assert.ok(above && below)
  assert.equal(strand.active, false)
  assert.deepEqual(strand.points, path)
})

test('a grab bends only the selected span, changing direction keeps inertia and release ripples decay', () => {
  for (const fps of [20, 30, 60]) {
    const strand = createStrand()
    strand.fit(path, pins, false)
    strand.step(0, false)
    strand.pull(editor(36, 9, -7))
    strand.step(0)
    near(strand.points[36].x, path[36].x + 9)
    near(strand.points[36].y, path[36].y - 7)
    const trail = strand.points[30].x
    for (let i = 1; i <= fps; i++) strand.step((i * 1000) / fps)
    assert.ok(strand.points[30].x > trail)
    assert.deepEqual(strand.points.slice(0, 25), path.slice(0, 25))
    assert.deepEqual(strand.points.slice(48), path.slice(48))
    strand.pull(null)
    for (let i = 1; i <= 2 * fps; i++) strand.step(1000 + (i * 1000) / fps)
    assert.equal(strand.active, false)
    assert.deepEqual(strand.points, path)
  }
})

test('repinning rests the hook at once while wind, taps, slow frames and reduced motion respect it', () => {
  const strand = createStrand()
  strand.fit(path, pins, false)
  strand.pull(editor(36, 6, 3))
  strand.step(0, false)
  const hook = editor(36, 6, 3)
  const next = path.map((p, i) => (i === 36 ? { ...p, x: p.x + 6, y: p.y + 3 } : p))
  strand.fit(next, [...pins, hook])
  strand.pull(null)
  strand.step(10)
  assert.deepEqual(strand.points[36], next[36])
  strand.step(110)
  assert.notDeepEqual(strand.points[37], next[37])
  strand.step(1400)
  assert.deepEqual(strand.points, next)
  strand.impulse({ x: 0.42, y: 0.38, power: 0.8, kind: 'breeze' })
  strand.step(1410)
  strand.step(1470)
  assert.ok(strand.points.some((p, i) => p.x > next[i].x + 0.1))
  assert.deepEqual(strand.points[36], next[36])
  strand.impulse({ x: 0.48, y: 0.4, power: 0.8, kind: 'rustle' })
  strand.step(1500, false)
  assert.equal(strand.active, false)
  assert.deepEqual(strand.points, next)
  strand.pull(editor(36, 1000, 1000))
  strand.step(1800, false)
  assert.ok(strand.points.every((p) => Math.abs(p.x) < 38 && p.y > 10 && p.y < 87))
  strand.pull(null)
  strand.step(1900, false)
  assert.deepEqual(strand.points, next)
})

test('a changing crown carries the cord with it during wind, including releases and all three pin coordinates', () => {
  const pattern = { ...style, pins: [editor(24, 0, 0), editor(48, 0, 0)] }
  const profile = (height, crown) =>
    tinselPath(growth({ seed: 123, species: 'fir', height, crown }), pattern)
  const narrow = profile(110, 'spire'),
    wide = profile(880, 'cushion')
  const strand = createStrand()
  strand.fit(wide, pins, false)
  strand.step(0, false)
  strand.impulse({ x: 0.25, y: 0.6, power: 1, kind: 'breeze' })
  strand.step(15)
  strand.step(55)
  assert.ok(strand.active)
  function check(next, now) {
    strand.fit(next, pins, true, true)
    strand.step(now)
    for (const slot of [0, 24, 48, next.length - 1]) assert.deepEqual(strand.points[slot], next[slot])
    for (const [i, p] of strand.points.entries()) {
      const expected = next[i]
      assert.ok(
        Math.abs(p.x - expected.x) < 1.1 && Math.abs(p.y - expected.y) < 1.3,
        'new canopy must lead immediately',
      )
      assert.ok(Math.abs(p.z - expected.z) < 0.55, 'bounded depth deviation')
      if (p.front) assert.ok(p.z >= expected.z, 'front foil must not jump behind the new skin')
      else assert.ok(p.z <= expected.z, 'rear foil must stay behind the boughs')
    }
  }
  check(narrow, 75)
  assert.ok(
    strand.points.some((p, i) => Math.abs(p.x - narrow[i].x) > 0.01),
    'wind still moving',
  )
  check(wide, 115)
  for (let i = 1; i <= 12; i++) check(profile(880 + i * 10, 'cushion'), 115 + i * 40)
  strand.step(750)
  strand.step(1800)
  assert.equal(strand.active, false)
  assert.deepEqual(strand.points, profile(1000, 'cushion'))

  strand.pull(editor(36, 12, 10))
  strand.step(1900)
  check(narrow, 1901)
  strand.step(2600)
  assert.deepEqual(strand.points, narrow)
  assert.equal(strand.active, false)
})

test('a late identical depth map cannot restart or damp a gust, or retain targets of an old grip', () => {
  const moving = [createStrand(), createStrand()]
  for (const strand of moving) {
    strand.fit(path, pins, false)
    strand.step(0, false)
    strand.impulse({ x: 0.4, y: 0.32, power: 1, kind: 'breeze' })
    strand.step(1)
  }
  for (let now = 34; now < 1600; now += 34) {
    moving[1].fit(
      path.map((p) => ({ ...p })),
      pins,
      true,
      true,
    )
    for (const strand of moving) strand.step(now)
    assert.deepEqual(moving[1].points, moving[0].points)
    assert.equal(moving[1].active, moving[0].active)
  }
  const strand = moving[1]
  assert.equal(strand.active, false)
  strand.pull(editor(36, 14, -4))
  strand.step(1700, false)
  const locked = [...pins, { slot: 36 }]
  strand.fit(path, locked, false, true)
  strand.step(1800, false)
  assert.deepEqual(strand.points, path)
  strand.impulse({ x: 0.42, y: 0.38, power: 0.8, kind: 'breeze' })
  strand.step(1840)
  strand.step(1900)
  for (const { slot } of locked) assert.deepEqual(strand.points[slot], path[slot])
})

function stage(t, load) {
  globalThis.window = new EventTarget()
  const canvas = Object.assign(new EventTarget(), { dataset: {} })
  const scene = new Scene()
  const trim = createTinsel(scene, canvas, () => {})
  const emit = (detail) => canvas.dispatchEvent(new CustomEvent('fir-thread', { detail }))
  t.mock.method(globalThis, 'fetch', async (path) => {
    await load?.(path)
    return new Response(await readFile(new URL('../public' + path, import.meta.url)))
  })
  t.after(() => {
    trim.dispose()
    delete globalThis.window
  })
  return { scene, canvas, trim, emit }
}
async function ready(trim, model, key, canvas, animate = false) {
  for (let i = 0; i < 200 && canvas.dataset.tinselKey !== key; i++) {
    trim.update(model, true, 0, animate)
    if (canvas.dataset.tinselKey !== key) await delay(4)
  }
  assert.equal(canvas.dataset.tinselKey, key)
}

test('late assets cannot revive a previous owner; editor, guests, shared tree and paused frames are isolated', async (t) => {
  let accept
  const pause = new Promise((done) => {
    accept = done
  })
  const { scene, canvas, trim, emit } = stage(t, (path) => (path.includes('beads') ? pause : undefined))
  trim.update(tree, true, 0, false)
  assert.equal(scene.children.length, 0)
  emit({ ...style, key: 'pearl' })
  trim.update(tree, true, 0, false)
  emit({ ...style, key: 'velvet' })
  await ready(trim, tree, 'velvet', canvas, true)
  const ribbon = scene.children[0]
  assert.equal(canvas.dataset.tinselPhysics, '')
  const { ribbonStart: a, ribbonEnd: b } = ribbon.geometry.attributes
  assert.ok(a.array.every(Number.isFinite))
  const n = ribbon.geometry.instanceCount
  assert.equal(n, 54)
  assert.deepEqual(a.array.slice(16, n * 16), b.array.slice(0, (n - 1) * 16))
  const shader = { vertexShader: ShaderLib.standard.vertexShader }
  ribbon.material.onBeforeCompile(shader)
  assert.ok(shader.vertexShader.includes('mat4 seam'))
  accept()
  const model = { ...tree, tinselKey: 'velvet', tinsel: style }
  trim.update(model, true, 100, false)
  assert.ok(!('tinselPhysics' in canvas.dataset))
  emit(null)
  const version = a.version
  trim.update(model, true, 300, false)
  assert.equal(a.version, version)
  assert.equal(scene.children.length, 1)
  emit({ ...style, key: 'pearl' })
  await ready(trim, model, 'pearl', canvas)
  const pearls = scene.children[0]
  const matrix = new Matrix4()
  for (let i = 0; i < pearls.count; i++) {
    pearls.getMatrixAt(i, matrix)
    const v = new Vector3().setFromMatrixScale(matrix)
    near(v.x, v.y)
    near(v.y, v.z)
  }
  const pinned = { ...style, key: 'pearl', pins: [editor(25, 1, 1), editor(48, -1, 0)] }
  emit(pinned)
  trim.update(model, true, 320, false)
  const tail = () => pearls.instanceMatrix.array.slice((pearls.count - 5) * 16, pearls.count * 16)
  const baseline = tail()
  emit({ ...pinned, pull: editor(36, 15, 12) })
  trim.update(model, true, 370, false)
  assert.deepEqual(tail(), baseline)
  // Commit a new support while the old preview is being held. A late
  // canopy change must not leave the strand chasing its old pick target.
  emit(null)
  const resized = {
    ...growth({
      seed: 123,
      species: 'fir',
      height: 110,
      crown: 'spire',
      tinsel: style,
      tinselKey: 'pearl',
    }),
    treeKey: 'my',
  }
  trim.update(resized, false, 420, true)
  const expected = tinselPath(resized, style)
  for (const [i, p] of canvas.tinselPath.entries()) {
    const next = expected[i]
    assert.ok(
      Math.hypot(p.x - next.x, p.y - next.y, p.z - next.z) < 1.5,
      'stale fit after profile switch',
    )
  }
  trim.update(resized, false, 1200, true)
  assert.deepEqual(canvas.tinselPath, expected)
  const guest = { ...model, treeKey: 'guest', tinselKey: 'champagne' }
  await ready(trim, guest, 'champagne', canvas)
  emit({ ...style, key: 'pearl', pull: editor(36, 4, 0) })
  trim.update(guest, false, 1000, true)
  assert.equal(canvas.dataset.tinselKey, 'champagne')
  assert.deepEqual(canvas.tinselPath, path)
  trim.update({ ...guest, treeKey: 'world' }, false, 1300, true)
  assert.deepEqual(canvas.dataset, {})
  assert.equal(canvas.tinselPath, undefined)
  assert.ok(scene.children.every((mesh) => !mesh.visible))
  trim.hide(false)
  assert.ok(scene.children.every((mesh) => !mesh.visible))
  const draft = { ...style, key: 'peppermint', pins: [editor(27, 1, 1), editor(49, -1, 0)] }
  emit(draft)
  canvas.addEventListener('fir-thread-ready', () => emit(draft), { once: true })
  await ready(trim, tree, draft.key, canvas)
  const seams = scene.children[0].geometry.attributes.ribbonEnd
  for (const { slot } of draft.pins) {
    const p = canvas.tinselPath[slot]
    const m = new Matrix4()
    const where = new Vector3(p.x, p.y, p.z)
    let match = false
    for (let i = 0; i < scene.children[0].geometry.instanceCount; i++) {
      m.fromArray(seams.array, i * 16)
      if (new Vector3().setFromMatrixPosition(m).distanceTo(where) < 1e-4) match = true
    }
    assert.ok(match, 'a hook must remain a real seam')
  }
  trim.dispose()
  assert.equal(scene.children.length, 0)
  assert.deepEqual(canvas.dataset, {})
})

test('growth carries pinned XYZ on the branch clock and ignores a late map from the previous canopy', async (t) => {
  const { trim, canvas } = stage(t)
  const pending = {
    turns: 3,
    sag: 30,
    phase: 110,
    pins: [
      { slot: 14, x: 46, y: 26 },
      { slot: 94, x: 62, y: 46 },
    ],
  }
  const create = (height, crown = 'classic') => ({
    ...growth({ seed: 4381, height, crown, species: 'fir', tinsel: pending, tinselKey: 'pearl' }),
    treeKey: 'my',
  })
  // Flat depth samples separate the two support depths from the spring displacement.
  function sample(model, byte) {
    const pixels = new Uint8Array(400 * 500 * 4)
    for (let i = 3; i < pixels.length; i += 4) pixels[i] = byte
    return { model, pixels, width: 400, height: 500 }
  }
  const a = create(210),
    b = create(220)
  const old = sample(a, 145),
    next = sample(b, 162)
  await ready(trim, a, 'pearl', canvas, false)
  trim.measure(old)
  trim.update(a, false, 0, false)
  const from = structuredClone(canvas.tinselPath)
  trim.update(b, false, 10, true, 0)
  assert.equal(canvas.dataset.tinselFitted, undefined)
  assert.deepEqual(canvas.tinselPath, from)
  trim.measure(next)
  trim.measure(old)
  const target = tinselPath(b, pending, next)
  const frozen = structuredClone(pending)
  for (const [index, progress] of [0.25, 0.5, 0.75, 1].entries()) {
    trim.update(b, false, 45 + index * 35, true, progress)
    for (const { slot } of pending.pins) {
      for (const axis of ['x', 'y', 'z']) {
        near(
          canvas.tinselPath[slot][axis],
          from[slot][axis] * (1 - progress) + target[slot][axis] * progress,
        )
      }
    }
  }
  assert.equal(canvas.dataset.tinselFitted, '220')
  assert.deepEqual(canvas.tinselPath, target)
  assert.deepEqual(tinselPath(b, pending, old), tinselPath(b, pending))
  const graft = create(220, 'cushion')
  trim.update(graft, true, 300, true)
  trim.measure(next)
  trim.update(graft, true, 334, true)
  assert.equal(canvas.dataset.tinselFitted, undefined)
  assert.deepEqual(canvas.tinselPath, tinselPath(graft, pending))
  assert.deepEqual(pending, frozen)
})

test('the resting bead and foil instances are identical after growth or a fresh visit', async (t) => {
  const { trim, canvas, scene } = stage(t)
  function matrices() {
    const part = scene.children[0]
    return part.instanceMatrix.array.slice(0, part.count * 16)
  }
  for (const key of ['pearl', 'champagne']) {
    const make = (height) => ({
      ...growth({
        seed: 42,
        height,
        crown: 'classic',
        species: 'fir',
        tinsel: { turns: 3, phase: 130, sag: 32 },
        tinselKey: key,
      }),
      treeKey: 'my',
    })
    const initial = make(110)
    await ready(trim, initial, key, canvas)
    const grown = make(220)
    for (let height = 120; height < 220; height += 10) trim.update(make(height), true, height, false)
    trim.update(grown, true, 220, false)
    const atHome = matrices()
    trim.update({ ...grown, treeKey: 'world' }, false, 240, false)
    trim.update({ ...grown, treeKey: 'guest' }, false, 260, false)
    assert.ok(atHome.length > 16)
    assert.deepEqual(matrices(), atHome)
  }
})
