import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import { AnimationMixer, Box3, Group, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { scenes } from '../src/parade/catalog.js'
import { createKeeperContacts } from '../src/parade/keeperContacts.js'
import { playVisitors } from '../src/parade/visitors.js'
import { createKeeperPose } from '../src/parade/keeperPose.js'
import { keeperSheet, keeperPoseAt } from '../src/parade/keeperSheets.js'
import tracks from '../src/parade/keeperFrames.json' with { type: 'json' }
import contacts from '../src/parade/keeperContacts.json' with { type: 'json' }

const bytes = await readFile(new URL('../public/parade/keeper.glb', import.meta.url))
const { scene, animations } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
const grips = {
  Greet: { L: 'Walking_stick' },
  Tea: { L: 'Porcelain', R: 'Red_kettle' },
  Window: {},
}
const axis = (node) => new Vector3(0, 1, 0).applyQuaternion(node.quaternion)
const degrees = Math.PI / 180

test('Every cropped keeper cell matches its GLB pose, walk offset and projected supports', async () => {
  for (const clip of Object.keys(grips)) {
    const sheet = keeperSheet(clip)
    const { width, height, pages, cells } = sheet
    assert.equal(cells, 12)
    assert.equal(tracks[clip].length, pages * cells)
    assert.equal(contacts[clip].length, pages * cells)
    const body = scene.clone()
    const pose = createKeeperPose(body, animations)
    const mixer = new AnimationMixer(body)
    const action = mixer.clipAction(animations.find((a) => a.name === clip)).play()
    const measure = createKeeperContacts(body, 2.07)
    const root = body.getObjectByName('Miro')
    const stage = new Group().add(body)
    const yaw = clip === 'Window' ? -0.09 : 0.68
    stage.rotation.set(0.061, yaw, 0, 'ZXY')
    for (let page = 0; page < pages; page++) {
      const file = new URL(`../public/parade/fallback/${clip}-v2/${page}.webp`, import.meta.url)
      const image = sharp(await readFile(file))
      const { width: stride, height: rows, hasAlpha } = await image.metadata()
      assert.deepEqual([stride, rows, hasAlpha], [width * 4, height * 3, true])
      const alpha = await image.extractChannel('alpha').raw().toBuffer()
      for (let cell = 0; cell < cells; cell++) {
        const at = [clip, page, cell].join(' ')
        const seconds = sheet.seconds(page * cells + cell)
        const frame = keeperPoseAt(sheet, tracks[clip], contacts[clip], seconds)
        assert.deepEqual([frame.page, frame.cell], [page, cell])
        action.time = seconds
        mixer.update(0)
        pose(clip, seconds)
        const x = clip === 'Window' ? root.position.x : 0
        body.position.set(-x, -0.875, -root.position.z)
        stage.updateMatrixWorld(true)
        const dx = (x * Math.cos(yaw) + root.position.z * Math.sin(yaw)) / 2.07
        // Offsets and contacts are rounded to five decimal places on export.
        assert.ok(Math.abs(frame.dx - dx) <= 0.0000051, at)
        const points = frame.contacts
        const projected = measure(clip, 1)
        assert.equal(points.length, projected.length)
        projected.forEach((point, i) =>
          point.forEach((n, j) => assert.ok(Math.abs(points[i][j] - n) <= 0.0000051, at)),
        )
        assert.ok(points[0][3] === 0 || points[1][3] === 0)
        // The end of the shaft extends 0.8 px below the rubber cane tip.
        // Allow one more pixel for multisampling the visible edge of a cell.
        const edge = height / 2 + 210 * Math.max(...points.map(([, y, , lift]) => y - lift))
        const start = (cell % 4) * width + Math.floor(cell / 4) * height * stride
        let bottom = height
        while (bottom > 0) {
          const row = start + (bottom - 1) * stride
          if (alpha.subarray(row, row + width).some((value) => value > 100)) break
          bottom--
        }
        assert.ok(Math.abs(bottom - edge) < 1.8, at)
      }
    }
  }
})

test('Keeper playback keeps each planted boot fixed between cells on both approaches', () => {
  for (const scene of scenes.filter((s) => s.actor === 'keeper')) {
    const { clip, duration } = scene
    const sheet = keeperSheet(clip)
    for (const fps of [24, 30, 60, 120]) {
      for (const facing of [1, -1]) {
        const planted = new Map()
        const seen = new Set()
        const stage = {
          ...scene,
          stop: 300,
          floor: 600,
          size: 160,
          w: 1366,
          h: 610,
          cue() {},
          model(x, y, width, seconds) {
            const pose = keeperPoseAt(sheet, tracks[clip], contacts[clip], seconds)
            const i = pose.page * sheet.cells + pose.cell
            seen.add(i)
            assert.equal(pose.dx, tracks[clip][i])
            assert.deepEqual(pose.contacts, contacts[clip][i])
            return pose
          },
          ground(key, x, y, width, lift) {
            if (key === 'model-cane') return
            if (lift > 0) return planted.delete(key)
            const px = facing === 1 ? x : this.w - x
            if (!planted.has(key)) planted.set(key, px)
            assert.ok(Math.abs(planted.get(key) - px) < 0.05, [clip, fps, key, this.time].join(' '))
          },
        }
        for (let frame = 0; frame < (duration * fps) / 1000; frame++) {
          stage.time = frame / fps
          stage.p = (stage.time * 1000) / duration
          playVisitors(stage)
        }
        assert.equal(seen.size, sheet.pages * sheet.cells, [clip, fps].join(' '))
      }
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
        // A straight-down sleeve can twist abruptly while the cuff
        // centre and the palm still travel on perfectly smooth paths.
        if (arm.last) {
          assert.ok(shoulder.quaternion.angleTo(arm.last.upper) < 12 * degrees, 'upper twist: ' + at)
          assert.ok(elbow.quaternion.angleTo(arm.last.lower) < 12 * degrees, 'sleeve twist: ' + at)
          assert.ok(palm.position.distanceTo(arm.last.position) < 0.09, 'jump: ' + at)
          assert.ok(palm.quaternion.angleTo(arm.last.quaternion) < 22 * degrees, 'twist: ' + at)
        }
        arm.last = {
          position: palm.position.clone(),
          quaternion: palm.quaternion.clone().normalize(),
          upper: shoulder.quaternion.clone(),
          lower: elbow.quaternion.clone(),
        }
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

test('Keeper snow anchors follow the posed soles and use stage-local coordinates in either direction', () => {
  const body = scene.clone()
  const pose = createKeeperPose(body, animations)
  const mixer = new AnimationMixer(body)
  const measure = createKeeperContacts(body, 2.07)
  const soles = ['Lug_sole', 'Lug_sole001', 'Non_slip_foot'].map((name) => body.getObjectByName(name))
  const stage = new Group().add(body)
  const bounds = new Box3()
  for (const clip of animations) {
    mixer.stopAllAction()
    const action = mixer.clipAction(clip).play()
    const moving = new Set()
    for (let frame = 0; frame < clip.duration * 10; frame++) {
      action.time = frame / 10
      mixer.update(0)
      pose(clip.name, action.time)
      stage.scale.x = 1
      stage.updateMatrixWorld(true)
      const points = measure(clip.name, 1)
      assert.equal(points.length, clip.name === 'Greet' ? 3 : 2)
      points.forEach(([x, y, width, lift], index) => {
        bounds.setFromObject(soles[index], true)
        assert.ok(Math.abs(width * 2.07 - (bounds.max.x - bounds.min.x)) < 1e-6)
        assert.ok(Math.abs(x * 2.07 - (bounds.min.x + bounds.max.x) / 2) < 1e-6)
        assert.ok(Math.abs((y - lift) * 2.07 + bounds.min.y) < 1e-6)
        assert.ok(Math.abs(lift * 2.07 - Math.max(0, bounds.min.y)) < 0.0001)
        if (lift > 0.01) moving.add(index)
      })
      stage.scale.x = -1
      stage.updateMatrixWorld(true)
      assert.deepEqual(measure(clip.name, -1), points)
    }
    assert.equal(moving.size, clip.name === 'Greet' ? 3 : 2)
  }
})

test('Keeper grounds each support against the same slope as the translated canvas', () => {
  const calls = []
  const s = {
    ...scenes.find((scene) => scene.clip === 'Greet'),
    time: 4,
    stop: 200,
    floor: 300,
    size: 130,
    cue() {},
    ground: (...args) => calls.push(args),
  }
  let model
  const contacts = [
    [-0.1, 0.43, 0.15, 0.02],
    [0.09, 0.42, 0.12, 0],
    [0.16, 0.41, 0.02, 0],
  ]
  s.model = (...args) => {
    model = args
    return { dx: -0.07, contacts }
  }
  playVisitors(s)
  const [x, y, width] = model
  const origin = x - 0.07 * width
  assert.deepEqual(
    calls,
    contacts.map(([dx, dy, span, lift], index) => [
      ['model-left', 'model-right', 'model-cane'][index],
      origin + dx * width,
      y + dy * width,
      span * width,
      lift * width,
      model[7],
      origin,
    ]),
  )
  calls.length = 0
  s.model = () => undefined
  playVisitors(s)
  assert.deepEqual(calls, [['model', x, s.floor, width * 0.32, 0, model[7]]])
})
