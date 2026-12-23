import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BufferGeometry, Group, Mesh, ShaderLib, UniformsUtils } from 'three'
import { printMaterial } from '../src/tree/decal.js'
import { createPrints } from '../src/tree/prints.js'

test('Shared prints keep the right source and transform across partial decode, regrouping and refits', () => {
  const parent = new Group()
  const prints = createPrints(parent)
  const shapes = Array.from({ length: 7 }, () => new BufferGeometry())
  const inks = Array.from({ length: 150 }, () => printMaterial(null))
  const toys = inks.map((_, i) => {
    const object = new Group()
    object.add(new Mesh(shapes[i % 7], inks[i % 6]))
    object.position.x = i
    object.updateMatrix()
    return {
      decal: { object },
      mount: { x: 2 * i, y: 1, size: 1 },
      node: { toggleAttribute() {} },
    }
  })
  let sourcesReleased = 0
  for (const resource of [...shapes, ...inks, ...inks.map((ink) => ink.map)])
    resource.addEventListener('dispose', () => sourcesReleased++)
  const live = new Set()
  const seen = new Set()
  function draw(items, moved = new Set()) {
    prints.bind(items)
    prints.commit(moved)
    const expected = new Set(items.map((item) => item.decal.object).filter((object) => object.visible))
    const materials = new Set()
    for (const mesh of parent.children) {
      const material = mesh.material
      materials.add(material)
      const shader = { ...ShaderLib.lambert, uniforms: UniformsUtils.clone(ShaderLib.lambert.uniforms) }
      material.onBeforeCompile(shader)
      const maps = shader.uniforms.art?.value
      if (maps && !seen.has(material)) {
        seen.add(material)
        live.add(material)
        material.addEventListener('dispose', () => assert.ok(live.delete(material)))
      }
      if (maps) assert.ok(live.has(material))
      for (let i = 0; i < mesh.count; i++) {
        const offset = i * 16
        const pose = toys[mesh.instanceMatrix.array[offset + 12]].decal.object
        assert.ok(expected.delete(pose))
        assert.equal(mesh.geometry, pose.children[0].geometry)
        assert.equal(
          maps ? maps[mesh.instanceColor.getX(i)] : material.map,
          pose.children[0].material.map,
        )
        assert.deepEqual([...mesh.instanceMatrix.array.slice(offset, offset + 16)], pose.matrix.elements)
      }
    }
    assert.equal(expected.size, 0)
    assert.equal(sourcesReleased, 0)
    assert.deepEqual(live, new Set([...materials].filter((m) => !inks.includes(m))))
    return materials.size
  }
  assert.equal(draw(toys), 1)
  assert.equal(parent.children.length, 7)
  const meshes = parent.children.slice()
  const pose = toys[13].decal.object
  pose.position.y = 7
  pose.updateMatrix()
  assert.equal(draw(toys, new Set([pose])), 1)
  assert.ok(parent.children.every((mesh, i) => mesh === meshes[i]))
  assert.equal(draw(toys.slice().reverse()), 1)
  for (const i of [1, 3, 5, 6, 8, 33, 39, 81]) toys[i].decal.object.visible = false
  assert.equal(draw(toys), 1)
  toys[4].from = toys[5].mount
  assert.equal(draw(toys), 6)
  assert.equal(prints.deferred, true)
  toys[4].from = null
  toys[4].mount.x = 4
  assert.equal(draw(toys), 6)
  assert.equal(prints.deferred, false)
  toys[4].mount.x = 8
  assert.equal(draw(toys), 1)
  // Three distinct extras across three shapes exceed one palette. Keep
  // the six compatible shapes together and give the last its own set.
  for (const i of [63, 65, 67]) toys[i].decal.object.children[0].material = inks[i]
  assert.equal(draw(toys), 2)
  assert.equal(parent.children.length, 7)
  for (const kinds of [4, 6, 8, 9, 24, 150, 8, 6, 3, 1, 6]) {
    for (const [i, toy] of toys.entries()) toy.decal.object.children[0].material = inks[i % kinds]
    for (const n of [150, 80, 31, 24, 23, 12, 0, 40, 150]) draw(toys.slice(0, n))
  }
  prints.dispose()
  prints.dispose()
  assert.equal(live.size, 0)
  assert.equal(parent.children.length, 0)
  assert.equal(sourcesReleased, 0)
})
