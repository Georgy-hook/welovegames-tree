import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import { AnimationMixer, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createKeeperPose } from '../src/parade/keeperPose.js'

const bytes = await readFile(new URL('../public/parade/keeper.glb', import.meta.url))
const { scene, animations } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
const grips = {
  Greet: { L: 'Walking_stick' },
  Tea: { L: 'Porcelain', R: 'Red_kettle' },
  Window: {},
}
const axis = (node) => new Vector3(0, 1, 0).applyQuaternion(node.quaternion)
const degrees = Math.PI / 180

test('Keeper fallback sheets contain eight camera poses and their matching walk offsets', async () => {
  const tracks = JSON.parse(
    await readFile(new URL('../src/parade/keeperFrames.json', import.meta.url), 'utf8'),
  )
  for (const clip of Object.keys(grips)) {
    const path = tracks[clip]
    assert.ok(path.length >= 8 && path.length % 8 === 0)
    assert.ok(path.every(Number.isFinite))
    for (let sheet = 0; sheet < path.length / 8; sheet++) {
      const file = new URL(`../public/parade/fallback/${clip}/${sheet}.webp`, import.meta.url)
      const image = await sharp(await readFile(file)).metadata()
      assert.deepEqual([image.width, image.height, image.hasAlpha], [840, 420, true])
    }
  }
})

for (const [clip, props] of Object.entries(grips)) {
  test('Keeper ' + clip + ' preserves reach, wrist alignment and grip when seeking', () => {
    const body = scene.clone()
    const node = (name) => body.getObjectByName(name)
    // Keep references to the rendered palms, not the mixer's driver nodes.
    const arms = ['L', 'R'].map((side) => ({
      side,
      shoulder: node('Bicep' + side),
      elbow: node('Forearm' + side),
      palm: node('Hand' + side),
      prop: props[side] && node(props[side]),
    }))
    const pose = createKeeperPose(body)
    const mixer = new AnimationMixer(body)
    const action = mixer.clipAction(animations.find((a) => a.name === clip)).play()
    function seek(time) {
      action.time = time
      mixer.update(0)
      pose(clip, time)
    }

    // Sample at the stage frame rate, including both endpoints and the old
    // Greet discontinuity at 8.0 seconds as the hand drops after the wave.
    const samples = new Map()
    for (let frame = 0; frame <= action.getClip().duration * 30; frame++) {
      const t = frame / 30
      seek(t)
      for (const arm of arms) {
        const { side, shoulder, elbow, palm, prop } = arm
        const at = clip + ' ' + side + ' at ' + t.toFixed(3) + 's'
        const upper = elbow.position.clone().sub(shoulder.position)
        const lower = palm.position.clone().sub(elbow.position)
        for (const segment of [upper, lower]) {
          assert.ok(segment.length() > 0.19 && segment.length() < 0.34, 'reach: ' + at)
        }
        assert.ok(upper.angleTo(lower) < 160 * degrees, 'elbow: ' + at)
        const waving = clip === 'Greet' && side === 'R'
        assert.ok(axis(palm).angleTo(lower) < (waving ? 25 : 45) * degrees, 'wrist: ' + at)
        if (waving && t === 5) assert.ok(palm.position.y > shoulder.position.y, 'wave: ' + at)
        if (arm.last) {
          assert.ok(palm.position.distanceTo(arm.last.position) < 0.09, 'jump: ' + at)
          assert.ok(palm.quaternion.angleTo(arm.last.quaternion) < 22 * degrees, 'twist: ' + at)
        }
        arm.last = { position: palm.position.clone(), quaternion: palm.quaternion.clone().normalize() }
        if (prop) {
          // A grip must stay at the same point in the moving handle's space.
          const local = palm.position
            .clone()
            .sub(prop.position)
            .applyQuaternion(prop.quaternion.clone().invert())
          if (!arm.grip) {
            assert.ok(
              palm.position.distanceTo(node('Hand' + side).position) < 0.005,
              'initial grip: ' + at,
            )
            arm.grip = local
          }
          assert.ok(local.distanceTo(arm.grip) < 0.005, 'slip: ' + at)
        }
      }
      if (frame % 15 === 0)
        samples.set(
          t,
          arms.map((a) => a.last),
        )
    }

    for (const [t, expected] of [...samples].reverse()) {
      seek(t)
      arms.forEach(({ palm }, i) => {
        assert.ok(palm.position.distanceTo(expected[i].position) < 1e-6)
        assert.ok(palm.quaternion.clone().normalize().angleTo(expected[i].quaternion) < 1e-5)
      })
    }
  })
}
