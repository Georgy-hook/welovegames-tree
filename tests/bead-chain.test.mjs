import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { InstancedMesh, Matrix4, ShaderLib, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { beadChain } from '../src/tree/beadChain.js'
import { growth } from '../src/tree/growth.js'
import { foilScale, tinselPath } from '../src/tree/tinselPath.js'

async function chain() {
  const file = await readFile(new URL('../public/tree/tinsel-beads.glb', import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(file).buffer, '')
  const { geometry, material } = scene.getObjectByProperty('isMesh', true)
  const mesh = new InstancedMesh(geometry, material, 1024)
  const wrap = beadChain(mesh, 1024, () => {})
  const snapshot = () =>
    [mesh.instanceMatrix, geometry.attributes.leftLink, geometry.attributes.rightLink].map((attr) =>
      attr.array.slice(0, mesh.count * attr.itemSize),
    )
  return { mesh, wrap, snapshot }
}

test('pearl shells stay round and the two gold sleeves meet at every bend', async () => {
  const { mesh, wrap } = await chain()
  const shader = { vertexShader: ShaderLib.standard.vertexShader }
  mesh.material.onBeforeCompile(shader)
  assert.ok(shader.vertexShader.includes('smoothstep(.760'))
  const { leftLink, rightLink } = mesh.geometry.attributes
  const transform = new Matrix4()
  for (const [height, crown, turns, phase] of [
    [140, 'classic', 3, 0],
    [110, 'spire', 1, 231],
    [880, 'cushion', 5, 175],
  ]) {
    const model = growth({ height, crown, species: 'fir', seed: 123 })
    const path = tinselPath(model, { turns, phase, sag: 71 })
    const width = foilScale(model, turns) * 0.9
    wrap(path, width, [path.length - 1], phase, model.seed)
    let previous, tip
    assert.ok(mesh.count > 10)
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, transform)
      const scale = new Vector3().setFromMatrixScale(transform)
      assert.ok(scale.distanceTo(new Vector3(width, width, width)) < 1e-5)
      const p = new Vector3().setFromMatrixPosition(transform)
      if (i) {
        const spacing = p.distanceTo(previous) / width
        assert.ok(spacing > 1.8 && spacing < 2.1, 'spacing ' + spacing)
        const left = new Vector3().fromBufferAttribute(leftLink, i)
        left.x -= 1
        assert.ok(left.applyMatrix4(transform).distanceTo(tip) < 1e-5)
      }
      tip = new Vector3().fromBufferAttribute(rightLink, i)
      tip.x += 1
      tip.applyMatrix4(transform)
      previous = p
    }
  }
})

test('dragging through a tight return and saving a new pin preserve the visible phase', async () => {
  const { mesh, wrap, snapshot } = await chain()
  const model = growth({ height: 140, seed: 123, species: 'fir' })
  const path = tinselPath(model, { turns: 3, sag: 71, phase: 0 })
  const width = foilScale(model, 3) * 0.9
  let previous, held
  const transform = new Matrix4()
  for (let n = 0; n <= 250; n++) {
    const offset = 7 + n * 0.02
    held = path.map((p, i) => {
      const w = Math.max(0, 1 - Math.abs(i - 36) / 11)
      return { ...p, x: p.x + offset * w * w, y: p.y - offset * w * 0.3, z: p.z + w * 2 }
    })
    wrap(held, width, [25, 48, 216], 0, model.seed)
    const front = []
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, transform)
      const p = new Vector3().setFromMatrixPosition(transform)
      if (p.z <= 0 || p.y <= 55) continue
      if (previous && p.z > 1 && p.y > 56)
        assert.ok(
          previous.some((q) => p.distanceTo(q) < width * 0.2),
          'phase jump',
        )
      front.push(p)
    }
    assert.ok(front.length >= 4)
    previous = front
  }
  const expected = snapshot()
  wrap(held, width, [25, 36, 48, 216], 0, model.seed)
  assert.deepEqual(snapshot(), expected)
  const fresh = await chain()
  fresh.wrap(held, width, [25, 36, 48, 216], 0, model.seed)
  assert.deepEqual(fresh.snapshot(), expected)
})

test('crossing the short rear lead keeps the front coil in place', async () => {
  const { mesh, wrap } = await chain()
  const model = growth({ height: 140, crown: 'classic', seed: 2, species: 'fir' })
  const cut = 270 - (0.27 * Math.sin(model.seed % 51) * 180) / Math.PI
  function front(phase) {
    const path = tinselPath(model, { turns: 3, sag: 71, phase })
    wrap(path, 0.9 * foilScale(model, 3), [216], phase, model.seed)
    const points = []
    for (let i = 0; i < mesh.count; i++) {
      const p = new Vector3().fromArray(mesh.instanceMatrix.array, 16 * i + 12)
      if (p.z > 0 && p.y > 55) points.push(p)
    }
    return points
  }
  const before = front(cut - 0.0001),
    after = front(cut + 0.0001)
  assert.ok(after.length > 2)
  for (const p of after) assert.ok(before.some((q) => p.distanceTo(q) < 0.001))
})

test('the needle offset cannot push gold links through a lifted ornament', async () => {
  const { mesh, wrap } = await chain()
  const points = [-7.84, 7.84].map((x) => ({ x, y: 50, z: 10, front: true }))
  const body = { x: 0, y: 50, z: 13.6, lift: 1, r: 2 }
  const center = new Vector3(body.x, body.y, body.z + body.lift)
  const width = 2
  wrap(points, width, [1], 0, 0, [body])
  const transform = new Matrix4()
  const { position, leftLink, rightLink } = mesh.geometry.attributes
  const p = new Vector3(),
    link = new Vector3()
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, transform)
    const distance = p.setFromMatrixPosition(transform).distanceTo(center)
    assert.ok(distance >= body.r + 1.1 * width)
    for (let j = 0; j < position.count; j++) {
      p.fromBufferAttribute(position, j)
      link.fromBufferAttribute(p.x < 0 ? leftLink : rightLink, i)
      const t = Math.max(0, Math.min(1, (Math.abs(p.x) - 0.76) / 0.229))
      p.addScaledVector(link, t * t * (3 - 2 * t)).applyMatrix4(transform)
      assert.ok(p.distanceTo(center) > body.r)
    }
  }
})

test('the open end of a shortened strand forgets its previous connection', async () => {
  const { wrap, snapshot } = await chain()
  const model = growth({ height: 140, species: 'fir', seed: 123 })
  for (const turns of [5, 1]) {
    const path = tinselPath(model, { turns, phase: 10, sag: 55 })
    wrap(path, 0.9 * foilScale(model, turns), [path.length - 1], 10, model.seed)
    const [, left, right] = snapshot()
    assert.deepEqual([...left.slice(0, 3)], [0, 0, 0])
    assert.deepEqual([...right.slice(-3)], [0, 0, 0])
  }
})
