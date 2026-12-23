import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { AnimationMixer, Box3, Group, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { georgyHeight, georgySoleY, prepareGeorgyBounds } from '../src/parade/georgyBounds.js'
import { createGeorgyPose } from '../src/parade/georgyPose.js'
import { cloudSheet, flightDuration, georgyPoseAt } from '../src/parade/cloudFlight.js'

const bytes = await readFile(new URL('../public/parade/georgy.glb', import.meta.url))
const { scene, animations } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')

test('The cloud, boots and camera use the original precise bind pose measurements', () => {
  const body = clone(scene)
  body.updateMatrixWorld(true)
  const bounds = new Box3().setFromObject(body, true)
  assert.ok(Math.abs(georgySoleY - bounds.min.y) < 1e-8, 'Sole plane ' + bounds.min.y)
  const height = bounds.max.y - bounds.min.y
  assert.ok(Math.abs(georgyHeight - height) < 1e-8, 'Height ' + height)
})

test('The cached spheres cover all animated garments and fingers throughout the three flights', () => {
  const source = clone(scene)
  prepareGeorgyBounds(source)
  const vertex = new Vector3()
  for (const clip of animations) {
    const body = clone(source)
    const parts = []
    body.traverse((part) => {
      if (!part.isSkinnedMesh) return
      assert.ok(part.boundingSphere)
      assert.notEqual(part.boundingSphere, part.geometry.boundingSphere)
      parts.push(part)
    })
    assert.ok(parts.length > 0)
    const mixer = new AnimationMixer(body)
    const action = mixer.clipAction(clip).play()
    // The torso banks independently from the legs on the cloud.
    const waist = new Group()
    const upper = new Group()
    waist.position.y = body.getObjectByName('Hip').position.y
    upper.position.y = -waist.position.y
    for (const part of [...body.children]) if (part.name !== 'Legs') upper.add(part)
    waist.add(upper)
    body.add(waist)
    const pose = createGeorgyPose(body, georgyHeight * 1.36)
    const { pages, cells } = cloudSheet(clip.name)
    const frames = pages * cells
    for (let frame = 0; frame < frames; frame++) {
      const time = (frame * flightDuration(clip.name)) / (frames - 1)
      const { clipTime, pitch, yaw, roll, bank } = georgyPoseAt(clip.name, time)
      body.rotation.z = bank
      action.time = Math.min(clipTime, clip.duration)
      mixer.update(0)
      pose(clip.name, action.time, time, pitch, yaw, roll)
      body.updateMatrixWorld(true)
      for (const part of parts) {
        const { center, radius } = part.boundingSphere
        let farthest = 0
        for (let i = 0; i < part.geometry.attributes.position.count; i++) {
          part.getVertexPosition(i, vertex)
          farthest = Math.max(farthest, center.distanceToSquared(vertex))
        }
        assert.ok(farthest <= radius * radius, [clip.name, frame, part.name].join(' '))
      }
    }
  }
})
