import { test } from 'node:test'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import { AnimationMixer, Box3, Group, Quaternion, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { scenes } from '../src/parade/catalog.js'
import { playVisitors } from '../src/parade/visitors.js'
import { playSky } from '../src/parade/sky.js'
import { createKeeperGaze, createKeeperPose } from '../src/parade/keeperPose.js'
import { createGeorgyPose } from '../src/parade/georgyPose.js'
import { createFlamingoGaze } from '../src/parade/gaze.js'
import { cruiseSheet, flamingoFrames } from '../src/parade/flamingoFrames.js'

async function actor(name) {
  const bytes = await readFile(new URL('../public/parade/' + name + '.glb', import.meta.url))
  const { scene: body, animations } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
  const view = new Group().add(body)
  const mixer = new AnimationMixer(body)
  const find = (key) => body.getObjectByName(key)
  const take = (key) => {
    mixer.stopAllAction()
    const active = mixer.clipAction(animations.find((a) => a.name === key)).play()
    return (t) => {
      active.time = t
      mixer.update(0)
    }
  }
  return { body, view, animations, find, take }
}

const camera = new Vector3(0, 0, 1)
const forward = (node) => node.getWorldDirection(new Vector3())
const angle = (node) => node.getWorldQuaternion(new Quaternion()).normalize()
const layouts = [
  { w: 390, h: 494, size: 88, stop: 88, floor: 450 },
  { w: 1366, h: 610, size: 144, stop: 300, floor: 570 },
]

test('The brightest spark and both hearts share their exact moving position with the rider', () => {
  for (const scene of scenes.filter((s) => ['Look', 'Nod'].includes(s.clip))) {
    for (const layout of layouts) {
      const followed = new Set()
      for (let frame = 0; frame < scene.duration * 0.03; frame++) {
        let gaze
        playVisitors({
          ...scene,
          ...layout,
          time: frame / 30,
          cue() {},
          model(x, y, d, t, yaw, pitch, roll, alpha, bank, focus) {
            gaze = { x: x + focus.x * d, y: y + focus.y * d, weight: focus.weight }
          },
          prop(key, asset, x, y) {
            if (key !== 'comet0' && asset !== 'heart-toy') return
            assert.ok(Math.hypot(x - gaze.x, y - gaze.y) < 1e-8)
            if (gaze.weight > 0.9) followed.add(key)
          },
        })
      }
      assert.equal(followed.size, scene.clip === 'Look' ? 1 : 2)
    }
  }
})

test('The keeper greets the viewer, looks down into the cup, and preserves his sip and eye pivots', async () => {
  const { body, animations, view, find, take } = await actor('keeper')
  const pose = createKeeperPose(body, animations)
  const aim = createKeeperGaze(body, 2.07)
  const head = find('Head')
  const pupil = find('Pupil')
  const lid = find('UpperL')
  view.rotation.set(0.061, 0.68, 0, 'ZXY')
  const greet = take('Greet')
  for (const t of [5.9, 4.93, 7.3, 5.9]) {
    greet(t)
    pose('Greet', t)
    aim('Greet', t, 0)
    assert.ok(forward(head).angleTo(camera) < 0.24)
    assert.ok(forward(pupil).angleTo(camera) < 0.1)
    assert.ok(
      pupil.parent.getWorldPosition(new Vector3()).distanceTo(lid.getWorldPosition(new Vector3())) <
        1e-6,
    )
  }
  const tea = take('Tea')
  for (const t of [6.1, 9.91, 6.1]) {
    tea(t)
    pose('Tea', t)
    const keyed = angle(head)
    aim('Tea', t, 0)
    if (t > 9) assert.ok(angle(head).angleTo(keyed) < 1e-6)
    else {
      assert.ok(forward(head).y < -0.5)
      assert.ok(forward(pupil).y < forward(head).y)
    }
  }
})

test('Seeking between targets keeps the same collar anchor and does not displace the glass', async () => {
  const { body, find, take } = await actor('georgy')
  const pose = createGeorgyPose(body, 255)
  const nod = take('Nod')
  const head = find('Headwear').parent
  body.position.y = -71
  let glass, neck, first
  for (const x of [0.52, -0.52, 0.52]) {
    nod(0)
    pose('Nod', 0, 0, 0, 0, 0, { x, y: -0.62, weight: 1 })
    const grip = find('Glass').getWorldPosition(new Vector3())
    const collar = head.localToWorld(new Vector3(0, -12.5, -1.3))
    assert.ok(forward(head).x * x > 0.1)
    assert.ok(forward(head).y > 0.17)
    if (glass) {
      assert.ok(grip.distanceTo(glass) < 1e-6)
      assert.ok(collar.distanceTo(neck) < 1e-6)
      if (x > 0) assert.ok(angle(head).angleTo(first) < 1e-6)
    } else {
      glass = grip
      neck = collar
      first = angle(head)
    }
  }
})

test('The flamingo banks without a head snap when its target passes underneath', async () => {
  const { body, view, find, take } = await actor('flamingo')
  const aim = createFlamingoGaze(body, 3.69)
  const sample = take('Cruise')
  const head = find('Aviator')
  const bounds = new Box3()
  for (const scene of scenes.filter((s) => s.actor === 'flamingo')) {
    for (const layout of layouts) {
      let last
      for (let frame = 0; frame < scene.duration * 0.03; frame++) {
        playSky({
          ...scene,
          ...layout,
          time: frame / 30,
          p: frame / (scene.duration * 0.03),
          cue() {},
          sprite() {},
          prop() {},
          model(x, y, d, t, yaw, pitch, roll, opacity, bank, focus) {
            sample(t)
            view.rotation.set(pitch, yaw - 0.045, roll, 'ZXY')
            assert.ok(focus.weight > 0)
            aim(focus)
            const now = angle(head)
            if (last) assert.ok(last.angleTo(now) < 0.15, scene.id + ' ' + t)
            last = now
            if (frame % 8 === 0) {
              aim(focus)
              assert.ok(angle(head).angleTo(now) < 1e-6)
              view.updateMatrixWorld(true)
              bounds.setFromObject(body, true)
              const extent = Math.max(bounds.max.x, bounds.max.y, -bounds.min.x, -bounds.min.y)
              assert.ok(extent < 3.69 / 2)
            }
          },
        })
      }
    }
  }
})

const cruisePaths = ['/parade/fallback/Cruise-v3/0.webp?v=2', '/parade/fallback/Cruise-v3/1.webp?v=2']
const birdPlayer = () =>
  flamingoFrames(async (urls) => {
    assert.deepEqual(urls, cruisePaths)
    return urls.map((src) => ({ src }))
  })

function wingPhase({ src, cell }) {
  const page = cruisePaths.indexOf(src)
  assert.ok(page >= 0 && Number.isInteger(cell) && cell >= 0 && cell < cruiseSheet.cells)
  return page * 4 + Math.floor(cell / 4)
}

test('The WebGL-free bird keeps the heart attached in every direction and wing phase', async () => {
  const player = await birdPlayer()
  assert.deepEqual(player.sheet, cruiseSheet)
  const { width, height, cells, pages } = cruiseSheet
  assert.deepEqual([width, height, cells, pages], [210, 184, 16, 2])
  const sheets = new Map()
  for (const src of cruisePaths) {
    const file = new URL('../public' + src, import.meta.url)
    const { data, info } = await sharp(await readFile(file))
      .extractChannel('alpha')
      .raw()
      .toBuffer({ resolveWithObject: true })
    assert.deepEqual([info.width, info.height], [width * 4, height * 4])
    sheets.set(src, data)
  }
  const silhouettes = new Set()
  for (let i = 0; i < 8; i++) {
    const t = (i * 2) / 19
    for (const [gaze, y] of [-0.5, 0, 0.21, 0.57].entries()) {
      const frame = player.frame(t, 0, { x: 0.84, y, weight: 1 })
      assert.equal(wingPhase(frame), i)
      const { src, cell, x, y: down } = frame
      assert.equal(cell % 4, gaze)
      const data = sheets.get(src)
      const start = Math.floor(cell / 4) * height * 4 * width + gaze * width
      // The camera still covers 210px. Only empty rows above and below were cropped.
      const u = Math.floor(width / 2 + 210 * x)
      const v = Math.floor(height / 2 + 210 * down)
      assert.ok(u >= 0 && u < width && v >= 3 && v < height)
      assert.ok(
        [0, 1, 2, 3].some((d) => data[start + (v - d) * width * 4 + u] > 45),
        'bill ' + i + '/' + cell,
      )
      const silhouette = createHash('sha256')
      for (let row = 0; row < height; row++) {
        const offset = start + row * width * 4
        silhouette.update(data.subarray(offset, offset + width))
        assert.ok(!data[offset] && !data[offset + width - 1])
        if (row === 0 || row === height - 1)
          assert.ok(!data.subarray(offset, offset + width).some(Boolean))
      }
      silhouettes.add(silhouette.digest('hex'))
    }
  }
  assert.equal(silhouettes.size, pages * cells)
})

test('The rider faces the flight path and releases each spark or heart when it disappears', async () => {
  const { body, view, find, take } = await actor('georgy')
  const pose = createGeorgyPose(body, 255)
  const head = find('Headwear').parent
  body.position.y = -71
  for (const scene of scenes.filter((s) => s.actor === 'georgy')) {
    const sample = take(scene.clip)
    for (const layout of layouts) {
      let last
      for (let frame = 0; frame < scene.duration * 0.03; frame++) {
        const time = frame / 30
        const p = (time * 1000) / scene.duration
        let tracking = false
        let visible = false
        playVisitors({
          ...scene,
          ...layout,
          time,
          p,
          cue() {},
          prop(key, asset, x, y, d, spin, alpha) {
            if (key === 'comet0' || asset === 'heart-toy') visible = alpha > 0 && d > 0 && x + d / 2 > 0
          },
          model(x, y, d, t, yaw, pitch, roll, alpha, bank, focus) {
            tracking = focus?.weight > 0
            sample(t)
            view.rotation.set(0.08, yaw - 0.13, bank, 'ZXY')
            pose(scene.clip, t, time, pitch, yaw, roll, focus)
            const now = forward(head)
            if (p < 0.11) assert.ok(now.x > 0.35, scene.id + ' entry')
            if (p > 0.88) assert.ok(now.x < -0.5, scene.id + ' exit')
            if (last) assert.ok(now.angleTo(last) < 0.16, scene.id + ' ' + time)
            last = now
          },
        })
        assert.equal(tracking, visible, scene.id + ' ' + time)
      }
    }
  }
})

test('The keeper looks ahead again when walking on from the lower lights', async () => {
  const { body, animations, view, find, take } = await actor('keeper')
  const pose = createKeeperPose(body, animations)
  const aim = createKeeperGaze(body, 2.07)
  const sample = take('Window')
  const scene = scenes.find((s) => s.clip === 'Window')
  view.rotation.set(0.061, -0.09, 0, 'ZXY')
  body.position.y = -0.875
  for (const layout of layouts) {
    for (let frame = 0; frame < 60; frame++) {
      const p = (7.94 + frame / 30 - 0.73) / 10.34
      playVisitors({
        ...scene,
        ...layout,
        time: (p * scene.duration) / 1000,
        p,
        cue() {},
        model(x, y, d, t, yaw, pitch, roll, alpha, bank, focus) {
          sample(t)
          pose('Window', t)
          const root = body.children[0].position
          body.position.x = -root.x
          body.position.z = -root.z
          aim('Window', t, (root.x * Math.cos(-0.09) + root.z * Math.sin(-0.09)) / 2.07, focus)
          for (const eye of ['Pupil', 'Pupil001']) assert.ok(forward(find(eye)).x > 0.85, t)
        },
      })
    }
  }
})

test('Fallback wings follow the glides and recover without skipping a pose', async () => {
  const { find, take } = await actor('flamingo')
  const sample = take('Cruise')
  const wing = find('Near_wing')
  const fan = find('Near_fan')
  function joints(time) {
    sample(time)
    const shoulder = wing.quaternion.clone().normalize()
    return [shoulder, shoulder.clone().multiply(fan.quaternion).normalize()]
  }
  const poses = Array.from({ length: 8 }, (_, i) => joints((i * 2) / 19))
  const player = await birdPlayer()
  for (const fps of [15, 30, 60]) {
    let previous = 0
    const sums = [0, 0]
    for (let i = 0; i < 16 * fps; i++) {
      const t = i / fps
      const phase = wingPhase(player.frame(t))
      const step = Math.abs(previous - phase)
      assert.ok(step <= 1 || step === 7, 'wing jump at ' + t)
      previous = phase
      joints(t).forEach((q, index) => {
        const error = (q.angleTo(poses[phase][index]) * 180) / Math.PI
        assert.ok(error < (index === 0 ? 36 : 45), 'glide mismatch at ' + t)
        sums[index] += error
      })
    }
    assert.ok(sums[0] / (16 * fps) < 11 && sums[1] / (16 * fps) < 15)
    assert.equal(wingPhase(player.frame(16)), 0)
  }
})
