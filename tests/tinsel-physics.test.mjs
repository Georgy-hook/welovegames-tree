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
