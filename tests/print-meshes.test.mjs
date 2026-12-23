import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Group, Matrix4 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { shapes } from '../shared/baubles.mjs'
import { createDecals } from '../src/tree/decal.js'
import { createPrints } from '../src/tree/prints.js'

// The shop sources have six distinct aspect ratios. Each clips a different
// patch from the same shape. Use real GLB vertices and DecalGeometry.
for (const lod of ['baubles-small', 'baubles'])
  test(lod + ' preserves all 42 clipped patches from the first six toys', async (t) => {
    const file = await readFile(new URL('../public/tree/' + lod + '.glb', import.meta.url))
    const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(file).buffer, '')
    const sizes = [
      [257, 276],
      [106, 99],
      [267, 266],
      [313, 314],
      [314, 313],
      [313, 313],
    ]
    const saved = globalThis.Image
    t.after(() => {
      if (saved === undefined) delete globalThis.Image
      else globalThis.Image = saved
    })
    globalThis.Image = class {
      set src(url) {
        const [width, height] = sizes[Number(url.slice(-1))]
        this.naturalWidth = width
        this.naturalHeight = height
        queueMicrotask(() => this.onload())
      }
    }
    const decals = createDecals(() => {})
    const toys = Array.from({ length: 150 }, (_, i) => {
      const shape = shapes[i % shapes.length]
      const decal = decals.create(scene.getObjectByName('Orb_' + shape), shape, '/art/' + (i % 6))
      decal.object.position.set(i, 2, 1)
      decal.object.updateMatrix()
      return { decal, node: { toggleAttribute() {} }, mount: { x: 2 * i, y: 1, size: 1 } }
    })
    await Promise.resolve()
    const sources = new Set(toys.map(({ decal }) => decal.object.children[0].geometry))
    assert.equal(sources.size, 42)
    let freed = 0
    for (const source of sources) source.addEventListener('dispose', () => freed++)
    for (const [hardware, extension] of [
      [false, true],
      [true, false],
      [true, true],
    ]) {
      const group = new Group()
      const renderer = { extensions: { has: (name) => extension && name === 'WEBGL_multi_draw' } }
      const prints = createPrints(group, hardware, renderer)
      const inspect = (items, expected) => {
        prints.bind(items)
        prints.commit(new Set())
        assert.equal(group.children.length, expected)
        const seen = new Set()
        for (const mesh of group.children) {
          assert.equal(mesh.renderOrder, mesh.material.id + 2)
          const matrix = new Matrix4()
          assert.equal(!!mesh.isBatchedMesh, expected === 6)
          for (let i = 0; i < (mesh.isBatchedMesh ? mesh.instanceCount : mesh.count); i++) {
            mesh.getMatrixAt(i, matrix)
            const pose = toys[matrix.elements[12]].decal.object
            assert.ok(!seen.has(pose))
            seen.add(pose)
            assert.deepEqual(matrix.elements, pose.matrix.elements)
            const original = pose.children[0]
            assert.equal(mesh.material, original.material)
            if (!mesh.isBatchedMesh) {
              assert.equal(mesh.geometry, original.geometry)
              continue
            }
            const { vertexStart, vertexCount } = mesh.getGeometryRangeAt(mesh.getGeometryIdAt(i))
            for (const name of ['position', 'normal', 'uv']) {
              const attr = mesh.geometry.attributes[name]
              const start = vertexStart * attr.itemSize
              const end = start + vertexCount * attr.itemSize
              assert.deepEqual(attr.array.subarray(start, end), original.geometry.attributes[name].array)
            }
          }
        }
        assert.equal(seen.size, items.length)
      }
      const calls = hardware && extension ? 6 : 42
      inspect(toys, calls)
      if (calls === 6) {
        const moving = toys[101].decal.object
        moving.position.y = 7
        moving.updateMatrix()
        prints.commit(new Set([moving]))
        inspect(toys, 6)
        inspect(toys.slice(0, 94), 6)
        inspect(toys.slice().reverse(), 6)
        toys[21].from = toys[20].mount
        inspect(toys, 42)
        toys[21].from = null
        toys[21].mount.x = 40
        inspect(toys, 42)
        toys[21].mount.x = 42
        inspect(toys, 6)
        inspect([], 0)
      }
      prints.dispose()
      assert.equal(group.children.length, 0)
      assert.equal(freed, 0)
    }
    decals.dispose()
    assert.equal(freed, 42)
  })
