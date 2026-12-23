import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BufferGeometry, Group, Mesh, ShaderLib, UniformsUtils } from 'three'
import { printMaterial } from '../src/tree/decal.js'
import { createPrints } from '../src/tree/prints.js'

test('Batches preserve source maps and transforms across delayed decode, motion, removal and slot reuse', () => {
  const parent = new Group()
  const prints = createPrints(parent)
  const geometry = Array.from({ length: 7 }, () => new BufferGeometry())
  const materials = Array.from({ length: 150 }, () => printMaterial(null))
  const toys = materials.map((material, i) => {
    const object = new Group()
    object.add(new Mesh(geometry[i % 7], material))
    object.position.x = i
    object.updateMatrix()
    return { decal: { object }, node: { toggleAttribute() {} } }
  })
  const alive = new Set()
  const owned = new Set()
  let disposed = 0
  for (const item of [...materials, ...materials.map((m) => m.map), ...geometry])
    item.addEventListener('dispose', () => disposed++)
  function inspect(items, moved = new Set()) {
    prints.bind(items)
    prints.commit(moved)
    const expected = new Set(items.filter((t) => t.decal.object.visible))
    for (const mesh of parent.children) {
      if (!alive.has(mesh)) {
        alive.add(mesh)
        mesh.addEventListener('dispose', () => assert.ok(alive.delete(mesh)))
      }
      const shader = { ...ShaderLib.lambert, uniforms: UniformsUtils.clone(ShaderLib.lambert.uniforms) }
      mesh.material.onBeforeCompile(shader)
      const maps = shader.uniforms.art?.value
      if (maps && !owned.has(mesh.material)) {
        owned.add(mesh.material)
        mesh.material.addEventListener('dispose', () => assert.ok(owned.delete(mesh.material)))
      }
      for (let i = 0; i < mesh.count; i++) {
        const id = mesh.instanceMatrix.array[i * 16 + 12]
        const toy = toys[id]
        assert.ok(expected.delete(toy))
        const pose = toy.decal.object
        assert.equal(mesh.geometry, pose.children[0].geometry)
        assert.equal(
          maps ? maps[mesh.instanceColor.getX(i)] : mesh.material.map,
          pose.children[0].material.map,
        )
        assert.deepEqual([...mesh.instanceMatrix.array.slice(i * 16, i * 16 + 16)], pose.matrix.elements)
      }
    }
    assert.equal(expected.size, 0)
    assert.equal(alive.size, parent.children.length)
    assert.equal(owned.size, parent.children.filter((mesh) => mesh.instanceColor).length)
  }
  for (const kinds of [6, 8, 24, 150, 1, 2, 3]) {
    for (const [i, toy] of toys.entries()) toy.decal.object.children[0].material = materials[i % kinds]
    for (const n of [24, 48, 72, 96, 130, 150, 130, 96, 48, 2, 0]) {
      const items = toys.slice(0, n)
      inspect(items)
      const moved = new Set()
      for (const [j, item] of items.entries()) {
        const pose = item.decal.object
        if (j % 9 === 1) pose.visible = false
        if (j % 3 === 0) {
          pose.position.y++
          pose.updateMatrix()
          moved.add(pose)
        }
      }
      inspect(items, moved)
      inspect(items.reverse())
      for (const toy of items) toy.decal.object.visible = true
      inspect(items)
    }
  }
  inspect(toys)
  prints.dispose()
  prints.dispose()
  assert.equal(owned.size, 0)
  assert.equal(alive.size, 0)
  assert.equal(disposed, 0)
})

test('Only large compatible patches batch, with original order retained across refits and on software', () => {
  const shape = new BufferGeometry()
  const toys = Array.from({ length: 10 }, (_, i) => {
    const object = new Group()
    object.add(new Mesh(shape, printMaterial(null)))
    return { decal: { object }, mount: { x: i * 2, y: 1, size: 1 }, node: { toggleAttribute() {} } }
  })
  for (const hardware of [true, false]) {
    const root = new Group()
    const prints = createPrints(root, hardware)
    const update = (n, expected, deferred = false) => {
      prints.bind(toys.slice(0, n))
      prints.commit()
      assert.equal(prints.deferred, hardware && deferred)
      assert.equal(root.children.length, hardware ? expected : n)
    }
    update(6, 6)
    update(7, 1)
    update(10, 2)
    toys[2].from = toys[3].mount
    update(10, 10, true)
    update(6, 6)
    toys[2].from = null
    update(10, 2)
    toys[5].mount.size = 3
    update(10, 10)
    toys[5].mount.size = 1
    update(10, 2)
    prints.dispose()
  }
})
