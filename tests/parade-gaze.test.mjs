import { test } from 'node:test'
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
import { flamingoFrames } from '../src/parade/flamingoFrames.js'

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

test('The WebGL-free bird keeps the heart attached in every direction and wing phase', async () => {
  const player = await flamingoFrames(async (urls) => urls.map((src) => ({ src })))
  for (let i = 0; i < 8; i++) {
    const cells = new Set()
    const t = ((i + 0.5) * 2) / 19
    const row = new URL('../public' + player.frame(t).src, import.meta.url)
    const { data, info } = await sharp(await readFile(row))
      .extractChannel('alpha')
      .raw()
      .toBuffer({ resolveWithObject: true })
    assert.deepEqual([info.width, info.height], [840, 210])
    for (const y of [-0.5, 0, 0.21, 0.57]) {
      const { cell, x, y: down } = player.frame(t, 0, { x: 0.84, y, weight: 1 })
      cells.add(cell)
      const u = Math.floor(210 * (cell + 0.5 + x))
      const v = Math.floor(210 * (0.5 + down))
      assert.ok(
        [0, 1, 2, 3].some((d) => data[(v - d) * info.width + u] > 45),
        'bill ' + i + '/' + cell,
      )
    }
    assert.equal(cells.size, 4)
  }
})
