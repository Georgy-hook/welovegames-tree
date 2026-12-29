import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from 'three'
import { fieldLight, fieldLightStyle } from '../src/fieldLight.js'
import { firLights, sunVector } from '../src/tree/firLights.js'
import { footprint, shadowSeat, shadeAt } from '../src/tree/shadeField.js'
import { pitch, snowLine } from '../src/tree/presentLayout.js'
import { growth } from '../src/tree/growth.js'
import { lampSpill } from '../src/tree/needles.js'

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, a + ' vs ' + b)

test('Moon and sun each land on the same snow plane for glass, foliage and flat shadows', () => {
  const scene = new Scene()
  const lights = firLights(scene)
  for (const day of [true, false, true]) {
    const source = fieldLight(day)
    const style = fieldLightStyle(day)
    lights.set(day)
    const dir = lights.key.position.clone().sub(lights.key.target.position).normalize()
    const [x, y, z] = sunVector(source)
    near(dir.x / dir.y, x / y)
    near(dir.z / dir.y, z / y)
    const t = 1 / (dir.y + Math.tan(pitch) * dir.z)
    near(-t * dir.x, style['--cast-x'])
    near(t * dir.y - 1, style['--cast-y'])
    assert.ok(source.castX < 0 && source.castY > 0)
  }
  assert.equal(scene.children.length, 4)
})

test('Shadow footprint keeps its root as a sapling grows and the camera moves', () => {
  for (const treeWidth of [60, 211.3, 705, 1432]) {
    const treeLeft = -0.21 * treeWidth
    const treeTop = 619 - treeWidth
    const seat = shadowSeat({ treeWidth, treeLeft, treeTop })
    near(seat.x - (seat.width * footprint.left) / footprint.span, treeLeft + treeWidth / 2)
    near(
      seat.y - (seat.height * footprint.top) / footprint.depth,
      treeTop + (treeWidth * (100 - snowLine)) / 80,
    )
    for (const day of [true, false]) {
      const { castX, castY } = fieldLight(day)
      for (const height of [0, 45, 100]) {
        assert.ok(height * castX > footprint.left && height * castX < footprint.left + footprint.span)
        assert.ok(height * castY > footprint.top && height * castY < footprint.top + footprint.depth)
      }
    }
  }
})

test('Walking across the soft edge samples four texels and sees clear snow outside it', () => {
  const seat = { x: -23, y: 569, width: footprint.width * 2, height: footprint.height * 2 }
  const index = 3 + 4 * (2 * footprint.width + 2)
  const next = index + 4 * footprint.width
  const samples = { [index]: 0, [index + 4]: 255, [next]: 255, [next + 4]: 0 }
  const light = (x, y) => shadeAt(samples, seat, seat.x + x, seat.y + y)
  near(light(5, 5), 0)
  near(light(6, 5), 0.5)
  near(light(5.5, 6.5), 0.625)
  near(light(-1, 6), 0)
  near(light(seat.width, 6), 0)
  near(light(5, seat.height), 0)
})

test('Coloured bulbs stay on their branches and do not leave spill on a different tree', () => {
  const tree = growth({ seed: 725, height: 1830, species: 'pine', color: 'green' })
  const values = new Float32Array(tree.branches.length * 4)
  assert.ok(tree.bulbs.length > 10)
  assert.equal(new Set(tree.bulbs.map((b) => b.branch)).size, tree.bulbs.length)
  for (const palette of ['honey', 'ice', 'aurora', 'berry', 'unknown']) {
    lampSpill(values, tree, palette)
    const [r, g, b] = values.slice(tree.bulbs[0].branch * 4)
    if (palette === 'ice') assert.ok(b > g && g > r)
    else if (palette === 'aurora') assert.ok(g > b && b > r)
    else if (palette === 'berry') assert.ok(r > b && b > g)
    else assert.ok(r > g && g > b)
    for (const { branch, fraction } of tree.bulbs) {
      const twig = tree.branches[branch]
      near(values[branch * 4 + 3], twig.length * Math.sin(twig.pitch) * fraction)
    }
  }
  lampSpill(values, { ...tree, bulbs: [] }, 'ice')
  assert.ok(values.every((value) => value === 0))
})
