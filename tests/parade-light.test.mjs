import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Mesh, Scene, ShaderMaterial, Vector3 } from 'three'
import { canopyShade, fieldLight } from '../src/fieldLight.js'
import { actorLight } from '../src/parade/actorLight.js'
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
  shadow.close()
  assert.equal(layer.removed, true)
})
