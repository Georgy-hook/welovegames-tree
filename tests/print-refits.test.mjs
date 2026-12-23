import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Group, Matrix4, Mesh, PlaneGeometry, OrthographicCamera, Vector3 } from 'three'
import { printMaterial } from '../src/tree/decal.js'
import { createPrints } from '../src/tree/prints.js'

test('Refitting keeps shaped print batches and the transparent draw order across repeated growth', () => {
  const renderer = { extensions: { has: (name) => name === 'WEBGL_multi_draw' } }
  const camera = new OrthographicCamera(-40, 40, 100, 0, 0.1, 220)
  camera.position.z = 120
  camera.updateMatrixWorld()
  const original = new Group()
  const actual = new Group()
  const base = createPrints(original, false, renderer)
  const prints = createPrints(actual, true, renderer)
  const inks = Array.from({ length: 6 }, () => printMaterial(null))
  const shapes = Array.from({ length: 42 }, (_, i) => new PlaneGeometry(1 + i / 42, 1).toNonIndexed())
  const toys = Array.from({ length: 150 }, (_, i) => {
    const pose = new Group()
    pose.add(new Mesh(shapes[i % 42], inks[i % 6]))
    const mount = { x: i * 2, y: 5, z: 1, size: 1 }
    return { mount, decal: { object: pose }, node: { toggleAttribute() {} }, id: i }
  })
  const matrix = new Matrix4()
  function order(group) {
    // Match Three's transparent sort, using the sphere each mesh acquired on
    // its first frame. Compare all toy IDs, geometry ranges and transforms.
    const calls = group.children
      .map((mesh) => {
        if (!mesh.boundingSphere) mesh.computeBoundingSphere()
        const z = new Vector3().copy(mesh.boundingSphere.center).project(camera).z
        return { mesh, z }
      })
      .sort((a, b) => a.mesh.renderOrder - b.mesh.renderOrder || b.z - a.z || a.mesh.id - b.mesh.id)
    const result = []
    for (const { mesh } of calls) {
      const n = mesh.isBatchedMesh ? mesh.instanceCount : mesh.count
      for (let i = 0; i < n; i++) {
        mesh.getMatrixAt(i, matrix)
        const id = matrix.elements[13] - 1
        const src = toys[id].decal.object.children[0]
        assert.equal(src.material, mesh.material)
        const geometry = mesh.geometry.attributes.position
        const range = mesh.isBatchedMesh
          ? mesh.getGeometryRangeAt(mesh.getGeometryIdAt(i))
          : { vertexStart: 0, vertexCount: geometry.count }
        assert.deepEqual(
          geometry.array.subarray(range.vertexStart * 3, (range.vertexStart + range.vertexCount) * 3),
          src.geometry.attributes.position.array,
        )
        result.push([...matrix.elements])
      }
    }
    return result
  }
  let saved
  function move(items, frame, refitting = true) {
    for (const {
      id,
      decal: { object },
    } of items) {
      // Use a distinct Y to identify the pose. Include exact depth ties
      // and depths so close that rounding a matrix to float changes order.
      object.position.set(
        frame ? id % 3 : id,
        id + 1,
        frame === 2 ? 1 + (id % 7) * 1e-10 : ((id * 19 + frame * 11) % 23) - 11,
      )
      object.rotation.z = frame * 0.03
      object.updateMatrix()
    }
    toys[0].from = refitting ? { ...toys[1].mount } : null
    const sorted = refitting || toys[0].mount.x === toys[1].mount.x
    base.bind(sorted ? items : [])
    base.commit()
    prints.bind(items)
    prints.commit()
    assert.equal(prints.deferred, refitting)
    assert.equal(original.children.length, sorted ? 42 : 0)
    assert.equal(actual.children.length, 6)
    saved ??= actual.children.slice()
    assert.ok(saved.every((mesh, i) => mesh === actual.children[i]))
    if (sorted) assert.deepEqual(order(actual), order(original))
    else assert.equal(order(actual).length, items.length)
  }
  move(toys.slice(0, 84), 0, false)
  move(toys.slice(0, 84), 1)
  move(toys.slice(0, 130), 2)
  move(toys.slice(0, 140).reverse(), 3)
  move(toys, 4)
  move(toys, 5, false)
  move(toys, 2)
  toys[0].mount.x = toys[1].mount.x
  move(toys, 3, false)
  toys[0].mount.x = 0
  move(toys, 0, false)
  prints.dispose()
  base.dispose()
  assert.equal(actual.children.length, 0)
})
