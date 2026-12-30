import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { bearing, depression, flight, maxTracks, snowHistory } from '../src/parade/snowPressure.js'
import { snowTracks } from '../src/parade/snow.js'

test('Snow patch has a recessed bed and lifted bank, with a stationary perimeter', async () => {
  const glb = await readFile(new URL('../public/valley/pressure.glb', import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(glb).buffer, '')
  const patch = scene.getObjectByName('Patch')
  const surface = patch.geometry
  assert.ok(surface.morphTargetsRelative)
  const shape = surface.morphAttributes.position[patch.morphTargetDictionary.Press]
  assert.equal(surface.attributes.position.count, shape.count)
  assert.equal(surface.morphAttributes.normal[0].count, shape.count)
  let bed = 0,
    lip = 0
  for (let i = 0; i < shape.count; i++) {
    const p = surface.attributes.position
    const dy = shape.getY(i)
    bed = Math.min(bed, dy)
    lip = Math.max(lip, dy)
    if (Math.max(Math.abs(p.getX(i)), Math.abs(p.getZ(i))) > 0.999) assert.ok(Math.abs(dy) < 0.001)
  }
  assert.ok(bed < -0.4 && lip > 0.14)
  assert.ok(scene.getObjectByName('Crumb').geometry.index.count <= 144)
})

test('Pressure responds to weight, travel, landing speed and the lift of an individual sole', () => {
  const paw = bearing('kitten', 'cat')
  const boot = bearing('hero', 'elf')
  const skate = bearing('skater', 'penguin')
  const box = bearing('box')
  const depth = (profile) => depression(profile, 24, 0, 0, 1)
  assert.ok(depth(skate) < depth(boot) && depth(boot) < depth(box))
  assert.ok(depth(paw) < depth(box))
  assert.ok(depth(box) > depth(bearing('envelope')))
  assert.ok(depression(paw, 24, 0, 1, 1) > depth(paw))
  assert.ok(depression(paw, 24, 0.6, 0, 1) < depth(paw))
  assert.equal(depression(paw, 24, 3, 1, 1), 0)
  assert.equal(depression(paw, 24, 0, 1, 0), 0)
  assert.equal(bearing('cloud'), undefined)
  assert.equal(bearing('model-cane').grains, 0)
})

test('One landing releases particles once, from the original impact even as the subject moves', () => {
  const h = snowHistory('cat', 'right')
  const tracks = snowTracks(undefined, h)
  for (const key of ['kitten', 'kitten-other', 'cloud', 'model-cane']) {
    for (let i = 0; i <= 36; i++)
      tracks.touch(key, i / 60, 300 - i * 0.25, 210, 21, Math.max(0, 20 - i), 1)
  }
  assert.equal(h.marks.length, 1)
  const [mark] = h.marks
  assert.equal(mark.direction, -1)
  assert.equal(mark.x, 295)
  assert.ok(mark.spray > 0)
  const path = (t, wind = 0) => {
    const particle = {}
    return flight(particle, mark, 0, t, wind) ? particle : null
  }
  assert.equal(path(-0.05), null)
  assert.equal(path(0).y, 0)
  assert.ok(path(0.08).y > 0)
  assert.ok(path(0.1, 1).x > path(0.1).x)
  assert.equal(path(0.5), null)
  const state = path(0.13)
  path(0.18)
  assert.deepEqual(state, path(0.13))
  h.clear()
  assert.equal(h.marks.length, 0)
})

test('Skate and snowball furrows are continuous, never bridge a jump, and have a fixed budget', () => {
  for (const key of ['skater', 'snow', 'drift']) {
    const h = snowHistory('penguin', 'left')
    const point = { profile: bearing(key), opacity: 1, lift: 0, width: 16, y: 220 }
    const draw = (x, time, lift = 0) => h.glide(key, { ...point, x, lift }, time)
    draw(10, 0)
    draw(62, 0.12)
    assert.ok(h.marks.length >= 5)
    let end = 10
    for (const mark of h.marks) {
      assert.ok(Math.abs(mark.x - mark.dx / 2 - end) < 1e-6)
      assert.equal(mark.spray, 0)
      end = mark.x + mark.dx / 2
    }
    const before = h.marks.length
    draw(72, 0.14, 10)
    draw(108, 0.17)
    assert.equal(h.marks.length, before)
    draw(168, 2)
    draw(600, 2.1)
    assert.equal(h.marks.length, before)
    for (let i = 0; i < 1000; i++) draw(600 + 11 * i, 2.2 + i * 0.05)
    assert.equal(h.marks.length, maxTracks)
    assert.equal(new Set(h.marks).size, maxTracks)
    const endOfRun = 600 + 11 * 999
    const stride = 16 * 0.59
    assert.ok(h.marks.every((mark) => mark.x > endOfRun - (maxTracks + 1) * stride))
  }
})

test('A resting prop, a cane and a held pose cannot make a travelling wake', () => {
  for (const key of ['bunny', 'drift0', 'bell1', 'snowman', 'model-cane', 'cloud']) {
    const h = snowHistory('rabbit', 'right')
    for (let x = 0; x < 100; x++)
      h.glide(key, { profile: bearing(key), width: 10, lift: 0, opacity: 1, x, y: 15 }, x / 60)
    assert.equal(h.marks.length, 0)
  }
})
