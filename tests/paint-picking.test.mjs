import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Group, OrthographicCamera, Raycaster } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { shapes } from '../shared/baubles.mjs'
import { glassPicker } from '../src/paint/glassPicker.js'

test('accelerated brush picking matches Three on both workshop libraries, including metal occlusion', async () => {
  const camera = new OrthographicCamera(-0.545, 0.545, 0.042, -1.048, 0.1, 10)
  camera.position.z = 4
  camera.updateMatrixWorld()
  const caster = new Raycaster()
  for (const name of ['baubles-detail', 'baubles']) {
    const bytes = await readFile(new URL('../public/tree/' + name + '.glb', import.meta.url))
    const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
    for (const shape of shapes) {
      const holder = new Group()
      holder.add(scene.getObjectByName('Orb_' + shape).clone())
      const parts = []
      holder.traverse((part) => {
        if (part.isMesh) parts.push(part)
      })
      const pick = glassPicker(parts, holder, camera)
      let painted = 0,
        metal = 0,
        missed = 0
      for (const [yaw, pitch] of [
        [0, 0],
        [Math.PI, 0],
        [0.25, 1.37],
        [1.32, -0.41],
      ]) {
        const angle = -0.115 + pitch
        holder.rotation.set(angle, yaw, 0, 'ZXY')
        holder.position.set(0, 0.59 * (Math.cos(angle) - Math.cos(-0.115)), 0.59 * Math.sin(angle))
        holder.updateMatrixWorld(true)
        for (const u of [0.1, 0.33, 0.5, 0.75, 0.9]) {
          for (const v of [0.08, 0.16, 0.24, 0.5, 0.63, 0.91]) {
            caster.setFromCamera({ x: u * 2 - 1, y: 1 - v * 2 }, camera)
            const nearest = caster.intersectObjects(parts, false)[0]
            const actual = pick(u, v)
            if (nearest?.object.material.name.startsWith('Glass')) {
              painted++
              assert.deepEqual(actual, holder.worldToLocal(nearest.point))
            } else {
              if (nearest) metal++
              else missed++
              assert.equal(actual, undefined)
            }
          }
        }
      }
      assert.ok(painted && metal && missed, [name, shape, painted, metal, missed].join(' '))
    }
  }
})
