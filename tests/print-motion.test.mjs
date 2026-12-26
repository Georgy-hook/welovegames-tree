import test from 'node:test'
import assert from 'node:assert/strict'
import { Group, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three'
import { createPrints } from '../src/tree/prints.js'

function ornament(id, ...patches) {
  const object = new Group().add(...patches)
  object.matrix.makeTranslation(id, 1, 0)
  return { decal: { object }, mount: { x: 2 * id, y: 1, z: 1, size: 1 } }
}

test('repeated spins touch only the moved poses and upload a single span per affected mesh', () => {
  const group = new Group()
  const prints = createPrints(group, true, undefined, () => {})
  const glass = new PlaneGeometry()
  const front = new MeshBasicMaterial()
  const back = new MeshBasicMaterial()
  const toys = Array.from({ length: 150 }, (_, i) =>
    ornament(i, new Mesh(glass, i < 140 ? front : back)),
  )
  prints.bind(toys)
  prints.commit(new Set())
  const [a, b] = group.children.map((mesh) => mesh.instanceMatrix)
  const version = b.version
  const moved = new Set([67, 3, 104].map((i) => toys[i].decal.object))
  // Check work independently of CPU speed. No full set scan for these spins.
  let checks = 0
  moved.has = function (pose) {
    checks++
    return Set.prototype.has.call(this, pose)
  }
  for (let frame = 2; frame <= 30; frame++) {
    for (const pose of moved) pose.matrix.elements[13] = frame
    const before = a.version
    prints.commit(moved)
    assert.equal(a.version, before + 1)
    assert.deepEqual(a.updateRanges, [{ start: 3 * 16, count: 102 * 16 }])
    assert.equal(b.version, version)
  }
  assert.equal(checks, 0)
  for (let i = 0; i < 140; i++) assert.equal(a.array[i * 16 + 13], [67, 3, 104].includes(i) ? 30 : 1)
  const pose = toys[67].decal.object
  pose.matrix.elements[13] = 42
  prints.commit(new Set([pose]))
  assert.deepEqual(a.updateRanges, [{ start: 67 * 16, count: 16 }])
  assert.equal(a.array[67 * 16 + 13], 42)
  prints.dispose()
})

test('multi-piece prints follow every slot through decode, removal, refits and mesh replacement', () => {
  const geometry = Array.from({ length: 4 }, () => new PlaneGeometry().toNonIndexed())
  const ink = new MeshBasicMaterial()
  const trim = new MeshBasicMaterial()
  const toys = Array.from({ length: 150 }, (_, i) => ornament(i, new Mesh(geometry[i % 3], ink)))
  const pose = toys[17].decal.object
  pose.add(new Mesh(geometry[0], ink), new Mesh(geometry[3], trim))
  const matrix = new Matrix4()
  for (const hardware of [true, false, true]) {
    const group = new Group()
    const renderer = { extensions: { has: (name) => name === 'WEBGL_multi_draw' } }
    const prints = createPrints(group, hardware, renderer, () => {})
    function bind(items) {
      prints.bind(items)
      prints.commit(new Set())
    }
    function check(expected) {
      let shown = 0
      for (const mesh of group.children) {
        const count = mesh.isBatchedMesh ? mesh.instanceCount : mesh.count
        for (let i = 0; i < count; i++) {
          mesh.getMatrixAt(i, matrix)
          const id = matrix.elements[12]
          assert.deepEqual(matrix.elements, toys[id].decal.object.matrix.elements)
          if (id === 17) shown++
        }
      }
      assert.equal(shown, expected)
    }
    function spin(expected) {
      pose.matrix.elements[13]++
      prints.commit(new Set([pose]))
      check(expected)
    }

    pose.visible = false
    bind(toys.slice(0, 30))
    spin(0)
    pose.visible = true
    bind(toys.slice(0, 30))
    check(3)
    assert.equal(
      group.children.some((mesh) => mesh.isBatchedMesh),
      hardware,
    )
    spin(3)
    bind(toys)
    spin(3)
    toys[1].from = { ...toys[2].mount }
    bind(toys.slice().reverse())
    spin(3)
    toys[1].from = null
    bind(toys.filter((toy) => toy.decal.object !== pose))
    spin(0)
    bind(toys)
    check(3)
    spin(3)
    prints.dispose()
    prints.commit(new Set([pose]))
    assert.equal(group.children.length, 0)
  }
})
