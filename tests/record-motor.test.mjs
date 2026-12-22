import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Box3, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createPickup, createRecordMotor } from '../src/music/recordMotor.js'

test('Platter travel through startup and coasting is independent of frame rate', () => {
  function travel(hz) {
    const motor = createRecordMotor()
    motor.setPlaying(true, 0)
    let angle = 0
    for (let i = 1; i <= 2 * hz; i++) angle += motor.step((i * 1000) / hz)
    motor.setPlaying(false, 2000)
    for (let i = 1; i <= hz; i++) angle += motor.step(2000 + (i * 1000) / hz)
    return angle
  }
  assert.ok(Math.abs(travel(12) - travel(144)) < 1e-10)
  assert.ok(Math.abs(travel(30) - travel(90)) < 1e-10)
})

test('Pausing and restarting within a single frame keeps forward momentum', () => {
  const motor = createRecordMotor()
  motor.setPlaying(true, 0)
  for (let i = 1; i <= 20; i++) motor.step(i * 50)
  motor.setPlaying(false, 1010)
  motor.setPlaying(true, 1020)
  const angle = motor.step(1030)
  assert.ok(angle > 0.095 && angle < 0.105)
  motor.setPlaying(false, 1030)
  let previous = angle
  for (let i = 1; i <= 50; i++) {
    const delta = motor.step(1030 + i * 30)
    assert.ok(delta >= 0 && delta < previous + 1e-10)
    previous = delta
  }
  assert.equal(motor.moving, false)
  assert.equal(previous, 0)
})

test('A stall cannot skip a revolution and reduced motion clears pending travel', () => {
  const motor = createRecordMotor()
  motor.setPlaying(true, 10)
  assert.ok(motor.step(15000) < 0.35)
  motor.setPlaying(false, 15020)
  motor.reset()
  assert.equal(motor.step(16000), 0)
  assert.equal(motor.moving, false)
})

test('The pickup lifts before a seek, follows the groove and parks after rapid toggles', () => {
  for (const hz of [15, 24, 30, 60, 120]) {
    const pickup = createPickup()
    const audio = { currentTime: 0, duration: 120 }
    let pose = pickup.step(0, false, false, audio, 'first')
    const rest = pose.yaw
    let time = 0
    const play = (seconds, on, song = 'first') => {
      for (let i = 0; i < Math.round(seconds * hz); i++) {
        time += 1000 / hz
        const next = pickup.step(time, on, false, audio, song)
        const travel = Math.abs(next.yaw - pose.yaw)
        if (travel > 0.003) {
          assert.ok(pose.pitch < -0.12 && next.pitch < -0.12, 'tip crossed the rim while lowered')
        }
        assert.ok(travel < 2.4 / hz, 'arm jumped in one frame')
        assert.ok(next.crank >= 0 && next.crank <= Math.PI * 2)
        pose = next
      }
    }
    play(1.3, true)
    assert.ok(pose.yaw < rest && pose.pitch > -0.01)
    assert.equal(pose.moving, false)
    const edge = pose.yaw
    audio.currentTime = 0.5
    play(0.2, true)
    assert.ok(pose.yaw < edge && !pose.moving && !pose.shadow)
    audio.currentTime = 102
    play(1.3, true)
    assert.ok(pose.yaw < 0 && pose.pitch > -0.01)
    for (let i = 0; i < 5; i++) {
      play(0.26, false)
      play(0.21, true, 'next')
    }
    play(1.5, false)
    assert.equal(pose.yaw, rest)
    assert.equal(pose.moving, false)
    assert.equal(pose.shadow, false)
  }
})

test('A malformed or missing audio clock and reduced motion always yield a finite stationary pose', () => {
  const pickup = createPickup()
  pickup.step(50, true, false, null)
  for (const audio of [
    null,
    { duration: NaN },
    { duration: Infinity, currentTime: Infinity },
    { duration: 120, currentTime: NaN },
  ]) {
    const pose = pickup.step(5000, true, true, audio)
    assert.ok([pose.yaw, pose.pitch, pose.crank].every(Number.isFinite))
    assert.equal(pose.moving, false)
    assert.equal(pose.crank, 2 * Math.PI)
  }
})

test('The exported Blender rig seats the needle on the rest and keeps it on the vinyl, outside the label', async () => {
  const file = await readFile(new URL('../public/music/gramophone.glb', import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(
    file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
    '',
  )
  const crank = scene.getObjectByName('Crank')
  const arm = scene.getObjectByName('Tonearm')
  const record = scene.getObjectByName('Record')
  assert.ok(
    scene.getObjectByName('HornMouth') &&
      crank?.children.length &&
      arm?.children.length &&
      record?.children.length,
  )
  const pickup = createPickup()
  for (const fraction of [null, 0, 0.5, 1]) {
    const pose = pickup.step(100, fraction != null, true, { duration: 100, currentTime: 100 * fraction })
    arm.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ')
    arm.updateMatrixWorld(true)
    const tip = new Vector3(Infinity, Infinity, Infinity)
    const v = new Vector3()
    arm.traverse((node) => {
      if (!node.isMesh) return
      const positions = node.geometry.attributes.position
      for (let i = 0; i < positions.count; i++) {
        v.fromBufferAttribute(positions, i).applyMatrix4(node.matrixWorld)
        if (v.y < tip.y) tip.copy(v)
      }
    })
    if (fraction == null) assert.ok(tip.distanceTo(new Vector3(0.907, 1.194, 0.552)) < 0.008)
    else {
      const radius = Math.hypot(tip.x - record.position.x, tip.z - record.position.z)
      assert.ok(radius > 0.39 && radius < 0.86)
      assert.ok(tip.y >= record.position.y + 0.007 && tip.y < record.position.y + 0.009)
    }
  }
  for (let i = 0; i < 36; i++) {
    crank.rotation.x = (i * Math.PI) / 18
    const box = new Box3().setFromObject(crank, true)
    assert.ok(box.min.y > 0.1 && box.min.x > 1.28)
  }
})
