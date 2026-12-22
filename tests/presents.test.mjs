import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import { Box3, Texture, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { packages, pitch, presentLayout, snowLine } from '../src/tree/presentLayout.js'
import { posePresent, presentLight, wrapPresent } from '../src/tree/presentModels.js'
import { createRock } from '../src/tree/presentMotion.js'

const asset = (path) => readFile(new URL('../public/tree/' + path, import.meta.url))
const glb = await asset('presents.glb')
const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(glb).buffer, '')
const shapes = Object.keys(packages)
const patterns = [0, 1, 2, 3]
const palettes = [0, 1, 2, 3, 4, 5]
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.001, a + ' expected near ' + b)

test('Blender meshes match the base, lid, bow pivot and printable paper contract', () => {
  for (const shape of shapes) {
    const gift = scene.getObjectByName(shape)
    const dims = packages[shape]
    const parts = new Map(gift.children.map((m) => [m.material.name, m]))
    for (const kind of ['Paper', 'Ribbon', 'Gold', 'Lid', 'Bow'])
      assert.ok(parts.get(kind)?.isMesh, shape + kind)
    assert.equal(parts.get('Bow').name, shape + '_Bow')
    assert.equal(parts.get('Bow').position.length(), 0)
    const body = new Box3().setFromObject(parts.get('Paper'))
    near(body.min.y, 0)
    near(body.max.x - body.min.x, 0.95)
    near(body.max.z - body.min.z, dims.depth)
    near(new Box3().setFromObject(parts.get('Lid')).max.y, dims.lid)
    near(new Box3().setFromObject(gift).max.y, dims.height)
    const { position, uv } = parts.get('Paper').geometry.attributes
    assert.equal(uv.count, position.count)
    assert.equal(uv.itemSize, 2)
    for (const axis of [0, 1]) {
      const values = Array.from({ length: uv.count }, (_, i) => uv.getComponent(i, axis))
      assert.ok(Math.max(...values) - Math.min(...values) > 0.9)
    }
  }
})

test('Wrapping is stable per tree, varied across trees and registered to the pitched snow plane', () => {
  const combos = new Set()
  for (let seed = 0; seed < 512; seed++) {
    const row = presentLayout(seed)
    assert.deepEqual(row, presentLayout(seed))
    for (const key of ['shape', 'palette', 'pattern'])
      assert.equal(new Set(row.map((p) => p[key])).size, 3)
    for (const p of row) {
      assert.ok(patterns.includes(p.pattern) && palettes.includes(p.palette))
      combos.add([p.shape, p.palette, p.pattern].join('/'))
      near(p.bottom, snowLine - Math.sin(pitch) * p.z)
      near(p.lid, p.bottom + Math.cos(pitch) * p.width * packages[p.shape].lid)
      near(p.top, p.bottom + Math.cos(pitch) * p.width * packages[p.shape].height)
    }
  }
  assert.equal(combos.size, shapes.length * patterns.length * palettes.length)
})

test('Day/night switches preserve the original tint and leave the shared template untouched', () => {
  const ink = patterns.map(() => new Texture())
  for (const spec of presentLayout(0)) {
    const gift = wrapPresent({ scene, ink }, spec, true)
    const paper = gift.children.find((m) => m.material.name === 'Paper')
    const color = paper.material.color.clone()
    assert.equal(paper.material.map.source, ink[spec.pattern].source)
    assert.notEqual(paper.material.map, ink[spec.pattern])
    assert.equal(scene.getObjectByName(paper.name).material.map, null)
    presentLight(gift, false)
    const night = paper.material.color.clone()
    assert.ok(night.r + night.g + night.b < color.r + color.g + color.b)
    presentLight(gift, false)
    assert.deepEqual(paper.material.color, night)
    presentLight(gift, true)
    assert.deepEqual(paper.material.color, color)
  }
})

// The common pitch is a rigid rotation, so test separation in the snow plane.
// Project actual mesh vertices, including the moving loops, onto candidate
// axes. One gap on any axis proves the two full solids are disjoint.
function vertices(spec, side) {
  const { shape, width, yaw } = spec
  const dims = packages[shape]
  const rock = createRock()
  rock.tap(0, side)
  const pose = rock.sample(side ? 80 : 0, yaw, dims.depth / 0.95, shape === 'Round')
  const gift = scene.getObjectByName(shape).clone()
  gift.scale.setScalar(width)
  const bow = gift.getObjectByName(shape + '_Bow')
  posePresent(gift, bow, spec, dims, pose)
  gift.updateMatrixWorld()
  const points = gift.children.flatMap((m) => {
    const pos = m.geometry.attributes.position
    return Array.from({ length: pos.count }, (_, i) =>
      new Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld),
    )
  })
  near(Math.min(...points.map((p) => p.y)) / width, 0)
  return points
}

test('Parcels clear their neighbours at rest and when tipped towards each other', () => {
  for (const seed of [0, 1, 2, 17, 42, 102, 199, 200, 271, 478, 517, 1760, 0xffffffff]) {
    const row = presentLayout(seed)
    for (const i of [0, 2]) {
      for (const side of [0, 1 - i]) {
        const back = vertices(row[i], side)
        const front = vertices(row[1], -side)
        const gap = [0, 0.25, 0.5, 0.75, 1].some((k) => {
          const project = (p) => p.z + (1 - i) * k * p.x
          return Math.max(...back.map(project)) < Math.min(...front.map(project))
        })
        assert.ok(gap, 'No separation for seed ' + seed + ', side ' + i + ', push ' + side)
      }
    }
  }
})

test('All print masks and fallback sheets decode and every selectable frame is populated', async () => {
  for (const pattern of patterns) {
    const mask = sharp(await asset('wrap/' + pattern + '.webp'))
    assert.equal((await mask.metadata()).format, 'webp')
    const [red] = (await mask.stats()).channels
    assert.ok(red.max > red.min)
  }
  for (const shape of shapes)
    for (const palette of palettes) {
      const sheet = sharp(await asset('presents/' + shape + '-' + palette + '.webp'))
      const { format, width, height, hasAlpha } = await sheet.metadata()
      assert.equal(format, 'webp')
      assert.ok(hasAlpha && width === height * patterns.length)
      const alpha = await sheet.extractChannel('alpha').raw().toBuffer()
      for (const pattern of patterns) {
        const offset = pattern * height
        assert.ok(alpha.some((a, i) => a > 0 && i % width >= offset && i % width < offset + height))
      }
    }
})
