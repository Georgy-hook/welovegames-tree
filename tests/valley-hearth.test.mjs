import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Scene, ShaderLib } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { joinPrototype } from '../src/valley/geometry.js'
import { illumination } from '../src/valley/illumination.js'
import { street } from '../src/valley/street.js'
import { room, nextRoom, hearthLevels, nearSquare } from '../src/valley/hearth.js'
import { skyState } from '../src/valley/solar.js'

test('All panes and moving bakery door parts stay whole on the real village mesh', async () => {
  const file = await readFile(new URL('../public/valley/hamlet.glb', import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(file).buffer, '')
  const circuits = {}
  for (const house of scene.children) {
    const shape = joinPrototype(house)
    const parts = shape.attributes.finish.array
    const ids = shape.index.array
    for (let i = 0; i < ids.length; i += 3) {
      const id = parts[ids[i] * 2]
      if (parts[ids[i + 1] * 2] !== id || parts[ids[i + 2] * 2] !== id)
        assert.fail(house.name + ' has a torn triangle at ' + i)
      if (!id || id === 255) continue
      circuits[id] ??= house.name
      assert.equal(circuits[id], house.name)
      if (id === room.door || id === room.door + 1) {
        for (let j = i; j < i + 3; j++) {
          const pos = shape.attributes.position
          assert.ok(pos.getY(ids[j]) > 0.285, 'door clears stone landing')
          assert.ok(pos.getX(ids[j]) < -0.59 && pos.getX(ids[j]) > -1.54)
        }
      }
    }
    shape.dispose()
  }
  assert.deepEqual(Object.values(circuits), [
    'Chalet',
    'Chalet',
    'Bakery',
    'Bakery',
    'Inn',
    'Inn',
    'Workshop',
    'Bakery',
    'Bakery',
    'Bakery',
  ])
})

test('Neighbours change rooms independently without blacking out either facade', () => {
  const levels = hearthLevels()
  let last
  for (let i = 0; i < 300; i++) {
    const id = nextRoom(levels, last, () => ((i * 37) % 109) / 109)
    assert.ok(id > 0 && id < room.door && id !== last)
    levels[id] = 1 - levels[id]
    for (const a of [room.chalet, room.bakery, room.innLeft]) assert.ok(levels[a] || levels[a + 1])
    last = id
  }
})

test('Windows, ground bounce and threshold share power across time changes. No idle or hidden redraws', (t) => {
  let now = 0
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(performance, 'now', () => now)
  let frame
  globalThis.requestAnimationFrame = (draw) => {
    frame = draw
    return 1
  }
  globalThis.cancelAnimationFrame = () => {
    frame = null
  }
  const tick = (ms) => {
    now += ms
    t.mock.timers.tick(ms)
    const fn = frame
    frame = null
    fn?.(now)
  }
  const game = new EventTarget()
  game.hasAttribute = () => false
  const doc = (globalThis.document = Object.assign(new EventTarget(), {
    documentElement: { dataset: {} },
    hidden: false,
  }))
  globalThis.window = { matchMedia: () => ({ matches: false }) }
  globalThis.MutationObserver = class {
    observe() {}
    disconnect() {}
  }
  t.after(() => {
    delete globalThis.document
    delete globalThis.window
    delete globalThis.MutationObserver
    delete globalThis.requestAnimationFrame
    delete globalThis.cancelAnimationFrame
  })
  const light = illumination(new Scene())
  const shader = { ...ShaderLib.lambert, uniforms: {} }
  light.material.onBeforeCompile(shader)
  const { rooms, lightsInSnow, doorTurn } = shader.uniforms
  let frames = 0
  light.start(game, () => ++frames)
  const { lamps } = street(1.7)
  const near = lamps.filter(nearSquare)
  const sources = near.map(() => ({ r: 1, g: 0.6, b: 0.3 }))
  light.layout(1.7, lamps, sources)
  const uniformPower = (id) => {
    const lamp = lamps.find((p) => p[4] === id)
    const spot = lightsInSnow.value.find((p) => p.x === lamp[0] && p.y === lamp[1] && p.z === lamp[2])
    const projection = sources[near.indexOf(lamp)]
    assert.ok(Math.abs(spot.w / lamp[3] - projection.r) < 0.00001)
    return projection.r
  }
  assert.equal(uniformPower(room.bakeryLoft), 0)
  tick(4500)
  assert.equal(frames, 0)
  for (let i = 0; i < 7; i++) {
    const before = uniformPower(room.bakeryLoft)
    tick(65)
    light.update(skyState(i % 2 ? 0 : 720, i % 2 ? 'blizzard' : 'clear'))
    assert.ok(uniformPower(room.bakeryLoft) > before)
    assert.equal(uniformPower(room.bakeryLoft), rooms.value[room.bakeryLoft])
    assert.equal(uniformPower(room.chalet), 1)
  }
  assert.equal(uniformPower(room.bakeryLoft), 1)
  tick(2500)
  assert.equal(frames, 7)
  const door = (open, immediate) =>
    game.dispatchEvent(new CustomEvent('door-light', { detail: { name: 'Bakery', open, immediate } }))
  const start = frames
  door(true)
  for (let ms = 0; ms < 240; ms += 8) tick(8)
  assert.ok(Math.abs(doorTurn.value[1] - Math.SQRT1_2) < 0.00001)
  assert.ok(uniformPower(room.door) > 1)
  tick(240)
  assert.ok(frames - start <= 8, 'A fast screen cannot force extra landscape draws')
  assert.equal(doorTurn.value[1], 1)
  doc.hidden = true
  doc.dispatchEvent(new Event('visibilitychange'))
  doc.hidden = false
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(doorTurn.value[1], 1)
  door(false)
  tick(200)
  door(false, true)
  assert.equal(uniformPower(room.door), 1)
  assert.equal(doorTurn.value[1], 0)
  doc.hidden = true
  doc.dispatchEvent(new Event('visibilitychange'))
  const done = frames
  tick(30000)
  assert.equal(frames, done)
  doc.documentElement.dataset.motion = 'off'
  doc.hidden = false
  doc.dispatchEvent(new Event('visibilitychange'))
  const still = frames
  door(true)
  tick(30000)
  assert.equal(doorTurn.value[1], 0)
  assert.equal(frames, still)
  light.dispose()
  door(true)
  tick(600)
  assert.equal(frames, still)
})

test('The bakery threshold reaches the travelling visitor even on narrow phones', () => {
  const light = illumination(new Scene())
  const shader = { ...ShaderLib.lambert, uniforms: {} }
  light.material.onBeforeCompile(shader)
  for (const aspect of [0.39, 0.462, 0.65, 1, 1.3, 1.31, 1.8, 2.4, 3.55]) {
    const { lamps } = street(aspect)
    const dynamic = lamps.filter((lamp) => lamp[4]).map((lamp) => lamp[4])
    assert.deepEqual(dynamic.sort(), Object.values(room).sort())
    assert.ok(lamps.filter(nearSquare).some((lamp) => lamp[4] === room.door))
    light.layout(aspect, lamps)
    const { lightsInSnow, lightBounds, litWindows } = shader.uniforms
    const active = lightsInSnow.value.slice(0, litWindows.value)
    for (const [i, p] of active.entries()) {
      if (i) assert.ok(active[i - 1].z >= p.z)
      const reach = 2.5 * Math.sqrt(p.w)
      assert.ok(p.z - reach >= lightBounds.value.x && p.z + reach <= lightBounds.value.y)
      assert.ok(reach <= lightBounds.value.z)
    }
    for (const [x, y, z, , id] of lamps)
      if (id) assert.ok(active.some((p) => p.x === x && p.y === y && p.z === z))
  }
  light.dispose()
})
