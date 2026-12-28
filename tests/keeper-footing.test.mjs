import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { AnimationMixer, Group } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { scenes } from '../src/parade/catalog.js'
import { createKeeperContacts } from '../src/parade/keeperContacts.js'
import { createKeeperPose, keeperMixerClip } from '../src/parade/keeperPose.js'
import { keeperSheet, keeperPoseAt } from '../src/parade/keeperSheets.js'
import { keeperFooting, playVisitors, visitorTrip } from '../src/parade/visitors.js'
import tracks from '../src/parade/keeperFrames.json' with { type: 'json' }
import contacts from '../src/parade/keeperContacts.json' with { type: 'json' }

const bytes = await readFile(new URL('../public/parade/keeper.glb', import.meta.url))
const { scene, animations } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')

function live(clip, facing, joints) {
  const body = scene.clone()
  // Capture the visible palms before createKeeperPose gives their names to the IK targets.
  const targets = joints?.map((joint) => body.getObjectByName(joint))
  const root = body.getObjectByName('Miro')
  const mixer = new AnimationMixer(body)
  const take = animations.find((a) => a.name === clip)
  const action = mixer.clipAction(keeperMixerClip(body, take)).play()
  const pose = createKeeperPose(body, animations)
  const measure = createKeeperContacts(body, 2.07)
  const yaw = clip === 'Window' ? -0.09 : 0.68
  const pivot = new Group().add(body)
  pivot.rotation.set(0.061, yaw, 0, 'ZXY')
  const world = new Group().add(pivot)
  world.scale.x = facing
  return (time) => {
    action.time = time
    mixer.update(0)
    pose(clip, time)
    const x = clip === 'Window' ? root.position.x : 0
    body.position.set(-x, -0.875, -root.position.z)
    world.updateMatrixWorld(true)
    const dx = (x * Math.cos(yaw) + root.position.z * Math.sin(yaw)) / 2.07
    const points = targets?.map(({ matrixWorld }) => [
      facing * dx + matrixWorld.elements[12] / 2.07,
      -matrixWorld.elements[13] / 2.07,
    ])
    return { dx, contacts: measure(clip, facing), points }
  }
}

test('Repeating the inspection approach keeps the swinging boot and hands in phase', () => {
  const act = scenes.find((s) => s.id === 'keeper-window')
  const trip = visitorTrip({ ...act, size: 130, stop: 410, w: 1366 })
  assert.ok(trip.before > 0)
  const { start, cycle, stride } = trip.first
  const sheet = keeperSheet(act.clip)
  const joints = ['AnkleL', 'AnkleR', 'HandL', 'HandR', 'Head']
  for (const facing of [-1, 1]) {
    const sample = live(act.clip, facing, joints)
    // Measure both continuous poses and the actual instants captured for
    // the two fallback cells. The planted boot alone cannot reveal this cut.
    for (const mode of ['live', 'sheet']) {
      const read = (t) => sample(mode === 'sheet' ? sheet.seconds(sheet.frame(t)) : t)
      const before = read(start + cycle - 1e-7)
      const after = read(start + 1e-7)
      for (const anchor of [before, after]) {
        assert.ok(anchor.contacts[0][3] > 0)
        assert.equal(anchor.contacts[1][3], 0)
      }
      joints.forEach((name, i) => {
        const [x, y] = before.points[i]
        const [u, v] = after.points[i]
        const jump = Math.hypot(x - u - facing * stride, y - v)
        // The live rig can span 256 px. The uncropped sheet spans 192 px.
        const pixels = jump * (mode === 'live' ? 256 : sheet.height)
        assert.ok(pixels < 3, [mode, facing, name, pixels].join(' '))
      })
    }
  }
})

for (const act of scenes.filter((s) => s.actor === 'keeper')) {
  const { clip } = act
  const sheet = keeperSheet(clip)
  const fallback = (t) => keeperPoseAt(sheet, tracks[clip], contacts[clip], t)
  for (const mode of ['live', 'sheet']) {
    test(`Keeper ${clip} ${mode} transfers weight on both banks and through turns`, () => {
      for (const facing of [-1, 1]) {
        const sample = mode === 'live' ? live(clip, facing) : fallback
        for (const size of [74, 160]) {
          const w = size * 7
          const screen = (x) => (facing === 1 ? x : w - x)
          const flat = size === 74
          const bank = (x) => (flat ? 0 : 0.16 * size * Math.sin(screen(x) / size))
          const planted = new Map()
          let anchor,
            centre,
            top,
            scale,
            last = 0,
            count = 0
          const stage = {
            ...act,
            size,
            w,
            h: 5 * size,
            stop: w * 0.28,
            floor: 4 * size,
            cue() {},
            model(x, y, width, time) {
              anchor = sample(time)
              scale = width
              centre = x + anchor.dx * width
              anchor.landingY = keeperFooting(anchor, width, x, this, bank)
              top = y + bank(centre) + anchor.landingY
              const [left, right] = anchor.contacts
              if (!left[3] && !right[3]) assert.equal(anchor.landingY, 0)
              // Bound the handover even at a cut between repeated strides.
              const change = Math.abs(anchor.landingY - last)
              assert.ok(change < scale * (mode === 'live' ? 0.003 : 0.012))
              last = anchor.landingY
              return anchor
            },
            ground(key, x, y, span, lift, alpha, origin) {
              const i = ['model-left', 'model-right', 'model-cane'].indexOf(key)
              const [dx, dy] = anchor.contacts[i]
              const at = [facing, size, key, this.time].join(' ')
              const py = y + bank(origin)
              assert.ok(Math.abs(py - (top + dy * scale)) < 1e-7, at)
              assert.ok(Math.abs(x - (centre + dx * scale)) < 1e-7, at)
              if (i === 2) return
              if (lift) return planted.delete(key)
              if (!planted.has(key)) planted.set(key, { x: screen(x) })
              const p = planted.get(key)
              assert.ok(Math.abs(screen(x) - p.x) < 0.05, at)
              // The body climbs the bank during transfer. Measure vertical
              // slip while the other boot is well clear of the snow.
              if (anchor.contacts[1 - i][3] < 0.018) return
              p.y ??= py
              assert.ok(Math.abs(py - p.y) < scale * (flat ? 0.001 : 0.003), at)
              count++
            },
          }
          stage.trip = visitorTrip(stage)
          for (let frame = 0; frame < stage.trip.duration * 0.06; frame++) {
            stage.time = frame / 60
            stage.p = (stage.time * 1000) / stage.trip.duration
            playVisitors(stage)
          }
          assert.ok(count > 120)
        }
      }
    })
  }
}
