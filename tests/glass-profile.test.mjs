import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Vector3, Euler } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { shapes } from '../shared/baubles.mjs'
import { contactRadius } from '../src/tree/glassProfile.js'

test('glass contact profiles track supports of both GLB levels along world normals', async () => {
  const vertices = new Map(shapes.map((shape) => [shape, []]))
  for (const name of ['baubles', 'baubles-small']) {
    const bytes = await readFile(new URL('../public/tree/' + name + '.glb', import.meta.url))
    const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
    for (const shape of shapes) {
      scene.getObjectByName('Orb_' + shape).traverse((part) => {
        if (!part.isMesh) return
        const { position } = part.geometry.attributes
        for (let i = 0; i < position.count; i++) {
          const p = new Vector3().fromBufferAttribute(position, i)
          if (part.material.name.startsWith('Gold') && p.y > -0.168) continue
          p.y += 0.59
          vertices.get(shape).push(p.applyAxisAngle(new Vector3(1, 0, 0), -0.115))
        }
      })
    }
  }
  const size = 5.3
  for (const [shape, points] of vertices) {
    const support = (n) => {
      let extent = 0
      for (const p of points) extent = Math.max(extent, p.dot(n))
      return extent
    }
    let planar = 0
    for (let i = -4; i <= 4; i++)
      for (let j = -4; j <= 4; j++)
        for (let k = -4; k <= 4; k++) {
          if (Math.max(Math.abs(i), Math.abs(j), Math.abs(k)) !== 4) continue
          const n = new Vector3(i, j, k).normalize()
          const expected = support(n)
          if (!k && (!i || !j)) planar = Math.max(planar, expected)
          const radius = contactRadius(shape, size, n.x, n.y, n.z) / size
          assert.ok(
            Math.abs(radius - expected) <= 0.035,
            shape + ' ' + [i, j, k] + ' ' + radius + ' vs ' + expected,
          )
        }
    assert.ok(Math.abs(contactRadius(shape, size) / size - planar) < 0.02, shape)
    // Project the same supports after rotating the complete hanging model.
    for (const tilt of [-0.14, 0.11]) {
      const yaw = 0.18 + 1.55 * tilt
      const pose = new Euler(-0.115 - 0.4 * tilt, yaw, -tilt, 'ZXY')
      for (const n of [
        new Vector3(1, 0, 0),
        new Vector3(-0.6, 0.8, 0),
        new Vector3(0.3, -0.4, 0.866).normalize(),
      ]) {
        const world = n
          .clone()
          .applyAxisAngle(new Vector3(1, 0, 0), 0.115)
          .applyEuler(pose)
        const r = contactRadius(shape, size, world.x, world.y, world.z, tilt, yaw)
        assert.ok(Math.abs(r / size - support(n)) <= 0.035, shape + ' tilted ' + tilt)
      }
    }
  }
})
