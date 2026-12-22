import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import { AnimationMixer, Box3, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { scenes } from '../src/parade/catalog.js'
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
    const { duration } = scenes.find((s) => s.actor === 'keeper' && s.clip === clip)
    assert.equal(path.length, 8 * Math.round(duration / 800))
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
    const pose = createKeeperPose(body, animations)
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

test('Keeper supports each step on a planted sole, clears the cane and carries momentum through turns', () => {
  const body = scene.clone()
  const node = (name) => body.getObjectByName(name)
  const pose = createKeeperPose(body, animations)
  const mixer = new AnimationMixer(body)
  const root = node('Miro')
  const stick = node('Walking_stick')
  const feet = ['L', 'R'].map((side) => {
    const foot = node('Ankle' + side)
    return {
      foot,
      sole: foot.children.find((child) => child.name.startsWith('Lug_sole')),
      knee: node('Thigh' + side),
      shin: node('Shin' + side),
    }
  })
  const bounds = new Box3()
  const clearance = new Box3(new Vector3(-0.097, -0.096, -0.107), new Vector3(0.105, 0.058, 0.203))
  const point = new Vector3()
  for (const clip of animations) {
    mixer.stopAllAction()
    const action = mixer.clipAction(clip).play()
    let last, velocity
    for (let frame = 0; frame < clip.duration * 60; frame++) {
      action.time = frame / 60
      mixer.update(0)
      pose(clip.name, action.time)
      body.updateMatrixWorld(true)
      const at = clip.name + ' at ' + action.time
      const floor = Math.min(
        ...feet.map(({ foot, sole, knee, shin }) => {
          assert.ok(foot.position.distanceTo(shin.position) < 1e-6, 'ankle gap ' + at)
          for (const limb of [knee, shin])
            assert.ok(Math.abs(limb.scale.y - 0.259) < 0.006, 'leg stretch ' + at)
          if (clip.name === 'Greet') {
            foot.worldToLocal(stick.getWorldPosition(point))
            assert.ok(clearance.distanceToPoint(point) > 0.025, 'cane in boot ' + at)
          }
          return bounds.setFromObject(sole, true).min.y
        }),
      )
      assert.ok(Math.abs(floor) < 1e-4, 'lost ground ' + at)
      assert.ok(feet[0].knee.position.distanceTo(feet[1].knee.position) > 0.225, 'crossed knees ' + at)
      for (const f of feet) {
        const position = f.foot.getWorldPosition(new Vector3())
        if (position.y < 0.09601 && f.previous?.y < 0.09601)
          assert.ok(position.distanceTo(f.previous) < 0.0001, 'sliding foot ' + at)
        f.previous = position
      }
      if (last) {
        const delta = root.position.clone().sub(last)
        if (velocity) assert.ok(delta.distanceTo(velocity) * 3600 < 6, 'jerky root ' + at)
        velocity = delta
      }
      last = root.position.clone()
    }
    for (const f of feet) delete f.previous
  }
})
