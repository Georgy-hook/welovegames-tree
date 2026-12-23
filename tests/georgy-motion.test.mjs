import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { AnimationMixer, Group, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { createGeorgyPose } from '../src/parade/georgyPose.js'
import { georgyHeight, georgySoleY } from '../src/parade/georgyBounds.js'
import { playVisitors } from '../src/parade/visitors.js'
import { flightDuration, georgyPoseAt } from '../src/parade/cloudFlight.js'

const bytes = await readFile(new URL('../public/parade/georgy.glb', import.meta.url))
const { scene, animations } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')

function mount(name) {
  const body = clone(scene)
  const find = (name) => body.getObjectByName(name)
  const mixer = new AnimationMixer(body)
  const clip = animations.find((a) => a.name === name)
  const action = mixer.clipAction(clip).play()
  const waist = new Group()
  const upper = new Group()
  waist.position.y = find('Hip').position.y
  upper.position.y = -waist.position.y
  for (const part of [...body.children]) if (part.name !== 'Legs') upper.add(part)
  waist.add(upper)
  body.add(waist)
  body.updateMatrixWorld(true)
  return { body, find, mixer, action, waist }
}

for (const name of ['Toast', 'Look', 'Nod']) {
  test('Georgy ' + name + ' keeps the stem between his fingers through banking and scrubbing', () => {
    const { body, find, mixer, action, waist } = mount(name)
    const glass = find('Glass')
    const hand = find('Wrist').children[0]
    // Sample the actual skin contact, independent of how the glass is parented.
    const finger = (i) => glass.worldToLocal(hand.localToWorld(hand.getVertexPosition(i, new Vector3())))
    const contacts = new Map()
    for (let i = 0; i < hand.geometry.attributes.position.count; i++) {
      const p = finger(i)
      if (Math.hypot(p.x, p.z) < 1.2 && Math.abs(p.y) < 3.5) contacts.set(i, p)
    }
    assert.ok(contacts.size > 10)
    const pose = createGeorgyPose(body)
    const position = (bone) => find(bone).getWorldPosition(new Vector3())
    const lengths = ['Elbow', 'Grip'].map((bone) => find(bone).position.length())
    function seek(frame) {
      const seconds = frame / 30
      const { pitch, yaw, roll, bank, clipTime } = georgyPoseAt(name, seconds)
      body.rotation.z = bank
      action.time = clipTime
      mixer.update(0)
      pose(name, action.time, seconds, pitch, yaw, roll)
      waist.rotation.set(pitch, yaw, roll, 'ZXY')
      body.updateMatrixWorld(true)
      return [
        glass,
        find('Headwear'),
        find('Relax'),
        find('Pom'),
        find('Eye______R'),
        find('Elbow'),
      ].flatMap((n) => n.matrixWorld.toArray())
    }
    const samples = []
    const toasts = []
    for (let i = 0; i < (name === 'Nod' ? 6.9 : 8.2) * 30; i++) {
      samples.push(seek(i))
      if (name === 'Nod' && (i === 51 || i === 129)) {
        // Compare both nods at the deepest bow in each greeting. Use
        // shoulder-relative positions to discount the flight of the cloud.
        toasts.push(position('Glass').sub(position('Shoulder')))
      }
      const arm = position('Elbow').sub(position('Shoulder'))
      const forearm = position('Grip').sub(position('Elbow'))
      assert.ok(Math.abs(arm.length() - lengths[0]) < 0.001)
      assert.ok(Math.abs(forearm.length() - lengths[1]) < 0.001)
      const palm = position('Glass').sub(position('Grip'))
      assert.ok(palm.angleTo(forearm) < Math.PI / 4, 'wrist alignment')
      const bend = (arm.angleTo(forearm) * 180) / Math.PI
      assert.ok(bend > 20 && bend < 135, 'elbow angle ' + bend)
      assert.ok(
        new Vector3(0, 1, 0).transformDirection(glass.matrixWorld).y > Math.cos((4 * Math.PI) / 180),
      )
      for (const [index, p] of contacts) assert.ok(finger(index).distanceTo(p) < 0.005)
    }
    if (name === 'Nod') {
      const salute = toasts[1].sub(toasts[0])
      assert.ok(
        salute.y > 10 && salute.x < -5 && salute.z > 3,
        'second greeting lifts the glass up, out and forward',
      )
    }
    for (let i = samples.length - 1; i >= 0; i--) {
      assert.deepEqual(seek(i), samples[i])
      assert.deepEqual(seek(i), samples[i])
    }
  })
}

test('Georgy changes focus smoothly and looks at the viewer throughout the toast', () => {
  const camera = new Vector3(0, 0, 1)
  for (const clip of ['Look', 'Toast', 'Nod']) {
    const { body, find, mixer, action } = mount(clip)
    const view = new Group().add(body)
    const pose = createGeorgyPose(body, georgyHeight * 1.36)
    body.position.y = -georgySoleY - georgyHeight * 0.38
    const head = find('Headwear').parent
    const left = find('Eye______L')
    const right = find('Eye______R')
    const stage = {
      clip,
      duration: flightDuration(clip) * 1000,
      actor: 'georgy',
      w: 1366,
      h: 610,
      stop: 300,
      size: 144,
      floor: 570,
      cue() {},
      prop() {},
      model(x, y, width, t, yaw, pitch, roll, alpha, bank, focus) {
        action.time = Math.min(t, action.getClip().duration)
        mixer.update(0)
        view.rotation.set(0.08, -0.13, bank, 'ZXY')
        pose(clip, action.time, stage.time, pitch, yaw, roll, focus)
      },
    }
    let lastHead, lastEyes
    for (let frame = 0; frame < flightDuration(clip) * 60; frame++) {
      stage.time = frame / 60
      playVisitors(stage)
      const direction = head.getWorldDirection(new Vector3())
      const eyes = left.getWorldDirection(new Vector3()).add(right.getWorldDirection(new Vector3()))
      // At 60 fps, keep the head under 3.2 and eyes under 5 degrees per frame.
      if (frame) {
        assert.ok(direction.angleTo(lastHead) < 0.056, clip + ' neck ' + stage.time)
        assert.ok(eyes.angleTo(lastEyes) < 0.087, clip + ' eyes ' + stage.time)
      }
      if (clip === 'Toast' && stage.time >= 3.3 && stage.time <= 5) {
        assert.ok(eyes.angleTo(camera) < 0.075, 'eye contact ' + stage.time)
      }
      lastHead = direction
      lastEyes = eyes
    }
  }
})

test('The cloud eases out of each bank without a sudden change in angular speed', () => {
  const dt = 1 / 120
  for (const clip of ['Toast', 'Nod', 'Look']) {
    for (const p of [0.27, 0.74]) {
      const t = p * flightDuration(clip)
      const before = georgyPoseAt(clip, t - dt)
      const at = georgyPoseAt(clip, t)
      const after = georgyPoseAt(clip, t + dt)
      for (const axis of ['bank', 'yaw', 'roll']) {
        const change = (after[axis] - 2 * at[axis] + before[axis]) / dt
        assert.ok(Math.abs(change) < 0.025, clip + ' ' + axis + ' at ' + t)
      }
    }
  }
})
