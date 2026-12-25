import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Euler, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { shapes } from '../shared/baubles.mjs'
import { glassBody, threadRadius } from '../src/tree/tinselShapes.js'

async function model(name) {
  const bytes = await readFile(new URL('../public/tree/' + name + '.glb', import.meta.url))
  return (await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')).scene
}

for (const lod of ['baubles', 'baubles-small']) {
  test(lod + ' glass and trim stay inside their moving spheres', async () => {
    const scene = await model(lod)
    const p = new Vector3()
    for (const shape of shapes) {
      const orb = scene.getObjectByName('Orb_' + shape)
      for (const tilt of [-0.14, 0, 0.14]) {
        const m = { x: 27, y: 58, z: 12, size: 5.3, pin: 11 }
        const body = tilt ? glassBody(m, shape, tilt) : glassBody(m, shape)
        const rotation = new Euler(-0.115 - 0.4 * tilt, m.x / 110 + 1.55 * tilt, -tilt, 'ZXY')
        const hook = new Vector3(m.x, m.y + 0.012 * m.size, m.z)
        let farthest = 0
        orb.traverse((part) => {
          if (!part.isMesh) return
          const position = part.geometry.attributes.position
          for (let i = 0; i < position.count; i++) {
            p.fromBufferAttribute(position, i)
            // Exclude the hanging loop above the glass shoulder.
            if (part.material.name.startsWith('Gold') && p.y > -0.168) continue
            p.applyEuler(rotation).multiplyScalar(m.size).add(hook)
            farthest = Math.max(farthest, p.distanceTo(body))
          }
        })
        assert.ok(farthest <= body.r, shape + ' at tilt ' + tilt)
        assert.ok(farthest > 0.9 * body.r, shape + ' has excessive clearance')
      }
    }
  })
}

test('thread radii cover the widest cross-sections, including stretched pearls', async () => {
  const width = 2.4
  for (const kind of ['foil', 'ribbon', 'beads']) {
    const scene = await model(kind === 'foil' ? 'tinsel' : 'tinsel-' + kind)
    const position = scene.getObjectByProperty('isMesh', true).geometry.attributes.position
    let radius = 0
    for (let i = 0; i < position.count; i++) {
      radius = Math.max(radius, Math.hypot(position.getY(i), position.getZ(i)))
    }
    // A single repeat just before rounding up to two, divided by GLB length.
    const scale = kind === 'beads' ? (1.5 * 1.96 * 0.9 * width) / 2 : width
    const limit = threadRadius(kind, width)
    assert.ok(radius * scale <= limit && radius * scale > 0.95 * limit, kind)
  }
})
