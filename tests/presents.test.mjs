import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import { Box3, Color, Scene, ShaderLib, Texture, TextureLoader, Vector2, Vector3, Vector4 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import {
  packages,
  fallbackYaw,
  pitch,
  presentBase,
  presentCount,
  presentLayout,
  presentSink,
  presentSpread,
  snowLine,
} from '../src/tree/presentLayout.js'
import { createPresentStage } from '../src/tree/presentStage.js'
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

test('The snow lip follows the actual front panel in 3D and mirrored stills', () => {
  for (const spread of [0.76, 1])
    for (let seed = 0; seed < 35; seed++) {
      for (const p of presentLayout(seed, 5, spread)) {
        for (const still of [false, true]) {
          const base = presentBase(p, still)
          const round = p.shape === 'Round'
          const turn = round ? 0 : still ? fallbackYaw[p.shape] * Math.sign(p.yaw) : p.yaw
          const half = (packages[p.shape].depth * p.width) / 2
          const across = base.width * base.across
          near(base.x, p.x)
          near(base.y, 100 - p.bottom)
          near(base.depth, p.width * presentSink)
          assert.ok(base.y + across * Math.sin(pitch) + base.depth < 100)
          for (const side of [-1, 1]) {
            const x = side * p.width * 0.475
            const projectedX = p.x + Math.cos(turn) * x + Math.sin(turn) * half
            const projectedZ = Math.cos(turn) * half - Math.sin(turn) * x
            const face = base.face
            near(face.x + (side * face.width) / 2, projectedX)
            near(face.y + face.slope * (projectedX - face.x), base.y + projectedZ * Math.sin(pitch))
            if (base.side && side === -Math.sign(turn)) {
              near(base.side.x - (side * base.side.width) / 2, projectedX)
              near(
                base.side.y + base.side.slope * (projectedX - base.side.x),
                base.y + projectedZ * Math.sin(pitch),
              )
            }
            assert.ok(Math.abs(projectedX - base.x) <= base.width / 2 + 0.001)
            assert.ok(across + 0.001 >= projectedZ)
          }
        }
      }
    }
})

test('New parcels retain the original wrapping, use different colours and fit the lower whorls', () => {
  const limits = [110, 150, 220, 350, 540, 880]
  const model = (length) => ({
    height: 900,
    branches: [-1, 1].map((side) => ({
      i: 0,
      yaw: (side * Math.PI) / 2,
      pitch: Math.PI / 2,
      length,
      needles: 7,
    })),
  })
  for (const [i, h] of limits.entries()) {
    assert.equal(presentCount(h), i)
    assert.equal(presentCount(h - 1), Math.max(0, i - 1))
  }
  assert.equal(presentCount(20000), 5)
  for (let seed = 0; seed < 100; seed++) {
    const wide = presentLayout(seed, 5, presentSpread(model(37)))
    const narrow = presentLayout(seed, 5, presentSpread(model(17)))
    for (let count = 0; count <= 5; count++) {
      assert.deepEqual(presentLayout(seed, count), wide.slice(0, count))
    }
    assert.deepEqual(wide.slice(0, 3), narrow.slice(0, 3))
    assert.equal(new Set(wide.map((p) => p.palette)).size, 5)
    assert.equal(new Set(wide.map((p) => p.pattern)).size, 4)
    for (const i of [3, 4]) {
      assert.ok(narrow[i].width < wide[i].width)
      assert.ok(Math.abs(narrow[i].x) < Math.abs(wide[i].x))
      assert.equal(narrow[i].palette, wide[i].palette)
      assert.notEqual(wide[i].shape, wide[i === 3 ? 0 : 2].shape)
      near(wide[i].bottom, snowLine - Math.sin(pitch) * wide[i].z)
    }
  }
})

test('Only visible gifts load, grow and bend the needles. Switching to a bare sapling clears all supports', async (t) => {
  const stage = new Scene()
  const loader = t.mock.method(GLTFLoader.prototype, 'loadAsync', async () => ({ scene }))
  const print = t.mock.method(TextureLoader.prototype, 'loadAsync', async () => new Texture())
  const uniforms = {
    parcels: { value: Array.from({ length: 5 }, () => new Vector4()) },
    parcelRoll: { value: new Vector3() },
    parcelSides: { value: new Vector2() },
  }
  const ready = []
  const controller = createPresentStage(
    stage,
    null,
    () => {},
    (status) => ready.push(status),
    { animate: () => true },
  )
  t.after(() => controller.dispose())
  const update = (model, now = 0) => controller.update(now, model, false, uniforms)
  const tree = (height, treeKey = 'own') => ({ seed: 77, height, treeKey, branches: [] })
  update(tree(110))
  assert.ok(uniforms.parcels.value.every((p) => p.w === 0))
  assert.equal(loader.mock.callCount(), 0)
  assert.equal(print.mock.callCount(), 0)
  const young = tree(150)
  update(young)
  assert.equal(loader.mock.callCount(), 1)
  assert.equal(print.mock.callCount(), 4)
  // The pending response belongs to the stage, not to the previous player.
  update(tree(110, 'guest'))
  await new Promise((resolve) => setImmediate(resolve))
  update(tree(110, 'guest'))
  assert.equal(controller.group.children.length, 0)
  update(young)
  const gift = controller.group.children[0]
  assert.equal(controller.group.children.length, 1)
  assert.deepEqual(
    uniforms.parcels.value.map((p) => p.w > 0),
    [true, false, false, false, false],
  )
  const grown = tree(880)
  assert.equal(update(grown), true)
  update(grown, 80)
  assert.equal(controller.group.children.length, 5)
  assert.equal(controller.group.children[0], gift)
  assert.ok(uniforms.parcelSides.value.length() > 0)
  assert.equal(update(grown, 1200), false)
  controller.group.updateMatrixWorld()
  for (const [i, spec] of presentLayout(grown.seed, 5, presentSpread(grown)).entries()) {
    const box = controller.group.children[i]
    near(box.position.y, -spec.width * presentSink)
    const lid = box.localToWorld(new Vector3(0, packages[spec.shape].lid, 0))
    const support = uniforms.parcels.value[i]
    near(support.x, lid.x)
    near(support.y, lid.y)
    near(support.z, lid.z)
  }
  update(tree(220))
  assert.equal(controller.group.children.length, 2)
  assert.deepEqual(
    uniforms.parcels.value.map((p) => p.w > 0),
    [true, true, false, false, false],
  )
  update(tree(110))
  assert.ok(uniforms.parcels.value.every((p) => p.w === 0))
  assert.equal(uniforms.parcelSides.value.length(), 0)
  assert.equal(uniforms.parcelRoll.value.length(), 0)
  assert.equal(controller.group.children.length, 0)
  assert.equal(loader.mock.callCount(), 1)
  assert.deepEqual(ready, [true, undefined, true])
})

test('Each parcel retains its own snow through loading and growth, then sheds it without rebuilding materials', async (t) => {
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async () => ({ scene }))
  t.mock.method(TextureLoader.prototype, 'loadAsync', async () => new Texture())
  const uniforms = {
    snow: { value: new Color() },
    parcels: { value: Array.from({ length: 5 }, () => new Vector4()) },
    parcelRoll: { value: new Vector3() },
    parcelSides: { value: new Vector2() },
  }
  const stage = createPresentStage(
    new Scene(),
    null,
    () => {},
    () => {},
    { animate: () => false },
  )
  t.after(() => stage.dispose())
  const update = (height) =>
    stage.update(0, { seed: 77, height, treeKey: 'own', branches: [] }, false, uniforms)
  update(150)
  const levels = [0.75, 0.2]
  assert.equal(stage.cover(levels), false)
  await new Promise((resolve) => setImmediate(resolve))
  update(150)
  levels[1] = 0.5
  assert.equal(stage.cover(levels), false, 'The second box is still hidden')
  levels.fill(0)
  update(880)
  const materials = []
  const snow = stage.group.children.map((box) => {
    const coats = new Set()
    for (const mesh of box.children) {
      const { material } = mesh
      materials.push([mesh, material, material.version])
      const shader = { ...ShaderLib.standard, uniforms: {} }
      material.onBeforeCompile(shader)
      assert.equal(shader.uniforms.parcelIce, uniforms.snow)
      coats.add(shader.uniforms.parcelSnow)
    }
    assert.equal(coats.size, 1, 'The lid and ribbons share the same deposit')
    return [...coats][0]
  })
  const read = () => snow.map((coat) => coat.value)
  assert.deepEqual(read(), [0.75, 0.5, 0, 0, 0])
  assert.equal(stage.cover([0, 0.5, 1, 0.6, 1]), true)
  assert.deepEqual(read(), [0, 0.5, 1, 0.6, 1])
  assert.equal(stage.cover([0, 0.5, 1, 0.6, 1]), false)
  assert.equal(stage.cover([]), true)
  assert.deepEqual(read(), [0, 0, 0, 0, 0])
  for (const [mesh, material, version] of materials) {
    assert.equal(mesh.material, material)
    assert.equal(material.version, version)
  }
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

test('Outer parcels clear their rear neighbours even at the narrowest spacing', () => {
  for (const seed of [0, 1, 17, 42, 99, 271]) {
    const row = presentLayout(seed, 5, 0.76)
    for (const side of [-1, 1]) {
      const centre = vertices(row[1 + side], side)
      const outer = vertices(row[side === -1 ? 3 : 4], -side)
      const gap = [0, 0.25, 0.5, 0.75, 1].some((k) => {
        const axis = (p) => p.z + side * k * p.x
        return Math.max(...centre.map(axis)) < Math.min(...outer.map(axis))
      })
      assert.ok(gap, 'No separation for seed ' + seed + ', side ' + side)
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
