import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Vector3, AnimationMixer } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { dressCostume } from '../src/parade/actors.js'
import { aviatorReflections } from '../src/parade/aviators.js'
import { createFlamingoGaze } from '../src/parade/gaze.js'

test('both lens reflections follow the glass during a bank, a mirrored turn and a seek', async () => {
  const bytes = await readFile(new URL('../public/parade/flamingo.glb', import.meta.url))
  const { scene, animations } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
  await dressCostume(scene, animations, 'flamingo')
  const gaze = createFlamingoGaze(scene, 3.69)
  const reflect = aviatorReflections(scene)
  assert.ok(reflect)
  const mixer = new AnimationMixer(scene)
  mixer.clipAction(animations[0]).play()
  const lenses = ['Shades1', 'Shades-1'].map((name) => {
    const frame = scene.getObjectByName(name)
    const lens = frame.children.find((o) => o.name.startsWith('Lens'))
    const marks = frame.children.filter((o) => /^(Glint|Sky_reflection)/.test(o.name))
    assert.equal(marks.length, 2)
    return { frame, lens, marks }
  })
  function pose(i, sign) {
    const t = i / 30
    mixer.setTime(t)
    scene.rotation.set(0.16 * Math.cos(t), -0.26 * Math.sin(t), 0.46 * Math.sin(t * 2), 'ZXY')
    gaze({ weight: 1, x: 0.82, y: -0.18, lookBack: 0.5 - 0.5 * Math.cos(t), trail: -0.08 * Math.sin(t) })
    reflect(sign)
    const matrices = []
    for (const { frame, lens, marks } of lenses) {
      for (const mark of marks) {
        const p = mark.position.clone().sub(lens.position).divide(lens.scale)
        assert.ok(Math.abs(p.length() - 1) < 1e-6)
        assert.equal(Math.sign(p.z), Math.sign(frame.position.z))
        const normal = p.divide(lens.scale).normalize()
        const tangent = new Vector3(0, 0, Math.sign(frame.position.z)).applyQuaternion(mark.quaternion)
        assert.ok(normal.dot(tangent) > 0.99999)
        matrices.push(...mark.matrix.elements)
      }
    }
    return matrices
  }
  const first = pose(37, 1)
  assert.notDeepEqual(first, pose(37, -1))
  assert.notDeepEqual(first, pose(71, 1))
  for (let i = 0; i < 384; i++) pose(i, i % 2 ? 1 : -1)
  const repeat = pose(37, 1)
  for (const [i, n] of repeat.entries()) assert.ok(Math.abs(n - first[i]) < 1e-7)
})
