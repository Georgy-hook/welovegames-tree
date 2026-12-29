import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Mesh, Scene, ShaderMaterial, Vector3 } from 'three'
import { canopyShade, fieldLight } from '../src/fieldLight.js'
import { actorLight } from '../src/parade/actorLight.js'
import { foxLamp, rimLight, shineSprite } from '../src/parade/visitorLight.js'
import { paradeShadows, projectShadow } from '../src/parade/paradeShadows.js'

test('one twig does not darken the entire visitor as they cross the fir footprint', () => {
  assert.equal(canopyShade({}, 480, 560, 140), 0)
  const branch = { firShade: (x, y) => (y === 560 && Math.abs(480 - x) <= 1 ? 1 : 0) }
  assert.equal(canopyShade(branch, 480, 560, 140), 0.5)
  assert.equal(canopyShade({ firShade: () => 1 }, 480, 560, 140), 1)
})

test('a tilted paw stays registered on either bank, and casts away from the sky light in a leap', () => {
  for (const day of [true, false]) {
    const light = fieldLight(day)
    for (const spin of [-30, -5, 0, 60, 170]) {
      for (const facing of [-1, 1]) {
        const rad = (spin * Math.PI) / 180
        const ground = 470
        for (const lift of [0, 16, 105]) {
          const x = 25
          const y = 41
          const worldX = 400 + x * facing * Math.cos(rad) - y * Math.sin(rad)
          const middle = ground - lift - (x * facing * Math.sin(rad) + y * Math.cos(rad))
          const p = projectShadow({ center: 400, middle, spin, facing }, ground, light)
          assert.ok(Math.abs(p.x + p.a * x + p.c * y - (worldX + lift * light.castX)) < 1e-8)
          assert.ok(Math.abs(p.y + p.b * x + p.d * y - (ground + lift * light.castY)) < 1e-8)
          if (lift) {
            assert.ok(p.x + p.a * x + p.c * y < worldX)
            assert.ok(p.y + p.b * x + p.d * y > ground)
          }
        }
      }
    }
  }
})

test('a mirrored PBR rider and a rigid actor share the same world direction and half vector', () => {
  const scene = new Scene()
  const rider = actorLight(scene, true)
  const cast = new Scene()
  const coat = new Mesh(undefined, new ShaderMaterial())
  cast.add(coat)
  const costume = actorLight(cast, false)
  for (const day of [false, true, false]) {
    for (const facing of [1, -1]) {
      const { key, fill } = fieldLight(day)
      scene.scale.x = facing
      rider(day, facing)
      const gleam = costume(day, facing, 0.6)
      const { uniforms } = coat.material
      const [sun, lamp] = scene.children.filter((child) => child.isDirectionalLight)
      assert.equal(scene.children.length, 3)
      assert.ok(sun.getWorldPosition(new Vector3()).distanceTo(new Vector3(...key).normalize()) < 1e-8)
      assert.ok(lamp.getWorldPosition(new Vector3()).distanceTo(new Vector3(...fill).normalize()) < 1e-8)
      assert.ok(uniforms.keyDir.value.distanceTo(sun.getWorldPosition(new Vector3())) < 1e-8)
      assert.ok(
        gleam.distanceTo(
          uniforms.lampDir.value
            .clone()
            .add(new Vector3(0, 0, 1))
            .normalize(),
        ) < 1e-8,
      )
      assert.equal(uniforms.shelter.value, 0.6)
      costume(day, facing, 0)
      assert.equal(uniforms.shelter.value, 0)
    }
  }
})

test('a changing lantern lights the correct side of the rig and resets on exit or sunrise', () => {
  const cast = new Scene()
  const coat = new Mesh(undefined, new ShaderMaterial())
  cast.add(coat)
  const costume = actorLight(cast, false)
  const scene = new Scene()
  const rider = actorLight(scene, true)
  const source = { r: 0.79, g: 0.4, b: 0.11, side: 1 }
  const uniforms = coat.material.uniforms
  for (const facing of [-1, 1]) {
    scene.scale.x = facing
    for (const sign of [-1, 1]) {
      source.side = sign
      costume(false, facing, 0.05, source)
      rider(false, facing, 0.05, source)
      const light = scene.children[2]
      assert.equal(scene.children.length, 3)
      assert.equal(Math.sign(light.getWorldPosition(new Vector3()).x), sign)
      assert.equal(Math.sign(uniforms.spillDir.value.x), sign)
      assert.equal(Math.sign(uniforms.spillHalf.value.x), sign)
      source.side = -sign
      assert.equal(Math.sign(uniforms.spillDir.value.x), sign)
      assert.equal(uniforms.spillTint.value.r, source.r)
    }
    costume(false, facing)
    assert.equal(uniforms.spillTint.value.r, 0)
    costume(true, facing, 0, source)
    assert.equal(uniforms.spillTint.value.r, 0)
  }
})

test('a roll does not rotate the rim from the sun or the moon', () => {
  const vars = {}
  const body = { el: { style: { setProperty: (name, value) => (vars[name] = parseFloat(value)) } } }
  for (const day of [true, false]) {
    for (const facing of [1, -1]) {
      for (const spin of [0, 90, 180, 270, 360]) {
        Object.assign(body, { spin, facing })
        rimLight(body, day)
        const a = (spin * Math.PI) / 180
        const x = vars['--edge-x'] * facing
        const y = vars['--edge-y']
        const worldX = x * Math.cos(a) - y * Math.sin(a)
        const worldY = x * Math.sin(a) + y * Math.cos(a)
        assert.ok(Math.abs(worldX / 1.65 + fieldLight(day).castX) < 0.01)
        assert.ok(Math.abs(worldY + 1.65) < 0.01)
      }
    }
  }
})

test('the same light follows mirrored, rolling fallback art and is removed with its last cel', () => {
  const properties = new Map()
  const track = {
    style: { setProperty: (name, value) => properties.set(name, value) },
    setAttribute: (name, value) => properties.set(name, value),
    removeAttribute: (name) => properties.delete(name),
  }
  const body = {
    track,
    el: {
      src: 'frame.webp',
      style: { width: '160px', height: '192px', objectPosition: '-160px -384px' },
    },
    sheet: true,
    cell: 9,
    facing: 1,
    spin: 0,
    opacity: 1,
  }
  const lamp = { r: 0.8, g: 0.38, b: 0.12, side: -1 }
  shineSprite(body, lamp)
  const west = parseFloat(properties.get('--spill-angle'))
  assert.ok(west < 0)
  assert.equal(properties.get('--spill-cell'), body.el.style.objectPosition)
  body.facing = -1
  body.cell++
  body.el.style.objectPosition = '-320px -384px'
  shineSprite(body, lamp)
  assert.equal(parseFloat(properties.get('--spill-angle')), -west)
  assert.equal(properties.get('--spill-cell'), body.el.style.objectPosition)
  body.spin = 48
  shineSprite(body, lamp)
  assert.equal(parseFloat(properties.get('--spill-angle')), 48 - west)
  assert.ok(properties.has('data-spill'))
  shineSprite(body)
  assert.ok(!properties.has('data-spill'))
  assert.equal(foxLamp('fox-hide', { p: 0.5, time: 1 }), 0)
  assert.equal(foxLamp('fox-star', { p: 0.7525, time: 1 }), 0)
})

test('the fallback and WebGL guest share a projection, with one silhouette per active cel', (t) => {
  const calls = []
  const ctx = {
    drawImage(...args) {
      calls.push(args)
    },
    fillRect() {},
  }
  function node() {
    return {
      style: {},
      dataset: {},
      children: [],
      append(child) {
        this.children.push(child)
      },
      getContext: () => ctx,
      remove() {
        this.removed = true
      },
    }
  }
  const village = node()
  const prior = globalThis.document
  t.after(() => (prior ? (globalThis.document = prior) : delete globalThis.document))
  globalThis.document = { createElement: node }
  const shadow = paradeShadows({ querySelector: () => village }, 'keeper-tea')
  const stage = { day: true, w: 900, mapHeight: 600 }
  const body = {
    key: 'model',
    actor: 'keeper',
    width: 200,
    center: 550,
    middle: 360,
    spin: 0,
    facing: 1,
    image: {},
    cell: 9,
    sheet: { width: 160, height: 192 },
    opacity: 1,
  }
  shadow.place(body, 440, 0, 1, stage)
  const [layer] = village.children
  const [plane] = layer.children
  assert.deepEqual(calls[0].slice(1, 5), [160, 384, 160, 192])
  const first = plane.style.transform
  body.center += 15
  shadow.place(body, 440, 0, 2, stage)
  assert.equal(calls.length, 1)
  assert.notEqual(plane.style.transform, first)
  body.cell++
  shadow.place(body, 440, 0, 3, stage)
  assert.equal(calls.length, 2)
  const day = plane.style.transform
  stage.day = false
  shadow.place(body, 440, 0, 4, stage)
  assert.equal(calls.length, 3)
  assert.notEqual(plane.style.transform, day)
  const matrix = plane.children[0].style.transform
  Object.assign(body, {
    live: true,
    facing: -1,
    spin: 41,
    sheet: null,
    image: { width: 512, height: 512 },
  })
  shadow.place(body, 440, 0, 5, stage)
  shadow.place(body, 440, 0, 6, stage)
  assert.equal(calls.length, 5)
  assert.equal(plane.children[0].style.transform, matrix)
  shadow.finish(6)
  assert.equal(plane.hidden, false)
  shadow.finish(7)
  assert.equal(plane.hidden, true)
  Object.assign(body, { width: 320, spin: 0, facing: 1, center: 500 })
  shadow.lantern(body, 440, 0.42, 8)
  shadow.finish(8)
  const pool = layer.children[1]
  assert.ok(pool.style.opacity > 0.37 && pool.style.opacity < 0.45)
  assert.ok(plane.style.opacity <= 0.3)
  assert.ok(pool.style.transform.includes('595px,440px'))
  body.facing = -1
  shadow.lantern(body, 440, 0.42, 9)
  assert.ok(pool.style.transform.includes('405px,440px'))
  assert.equal(layer.children.length, 2)
  shadow.finish(10)
  assert.equal(pool.hidden, true)
  shadow.close()
  assert.equal(layer.removed, true)
})
