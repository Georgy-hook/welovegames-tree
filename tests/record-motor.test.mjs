import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Box3, Matrix4, Triangle, Vector3 } from 'three'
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

test('Continuous playback does not restart the lift on short songs or dropped frames', () => {
  for (const duration of [12, 120]) {
    const pickup = createPickup()
    const audio = { currentTime: 0, duration }
    let now = 0
    const tick = (ms, song) => {
      now += ms
      audio.currentTime += ms / 1000
      return pickup.step(now, true, false, audio, song)
    }
    function settle(song) {
      let pose
      for (let i = 0; i < 16; i++) pose = tick(i % 2 ? 80 : 210, song)
      assert.equal(pose.moving, false)
      const down = pose.pitch
      assert.ok(down > -0.01)
      const next = tick(1600, song)
      assert.equal(next.moving, false)
      assert.equal(next.pitch, down)
      assert.ok(next.yaw < pose.yaw)
      return next
    }
    const first = settle('first')
    // A real seek lifts the tip even when a new track immediately
    // interrupts the transfer and starts advancing from another groove.
    audio.currentTime = duration * 0.7
    const seeking = tick(60, 'first')
    assert.ok(seeking.moving && seeking.pitch < first.pitch)
    assert.equal(seeking.yaw, first.yaw)
    audio.currentTime = 0
    const second = settle('second')
    assert.ok(Math.abs(second.yaw - first.yaw) < 1e-10)
    const change = tick(60, 'third')
    assert.ok(change.moving && change.pitch < second.pitch)
    assert.equal(change.yaw, second.yaw)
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

async function gramophone() {
  const file = await readFile(new URL('../public/music/gramophone.glb', import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(
    file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
    '',
  )
  scene.updateMatrixWorld(true)
  return scene
}

function needleTip(arm, fraction) {
  const pose = createPickup().step(0, fraction != null, true, { duration: 1, currentTime: fraction })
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
  return tip
}

test('The exported Blender rig seats the needle on the rest and keeps it on the vinyl, outside the label', async () => {
  const scene = await gramophone()
  const crank = scene.getObjectByName('Crank')
  const arm = scene.getObjectByName('Tonearm')
  const record = scene.getObjectByName('Record')
  assert.ok(
    scene.getObjectByName('HornMouth') &&
      crank?.children.length &&
      arm?.children.length &&
      record?.children.length,
  )
  for (const fraction of [null, 0, 0.5, 1]) {
    const tip = needleTip(arm, fraction)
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

test('No raised detail on the rotating record crosses the needle tip', async () => {
  const scene = await gramophone()
  const arm = scene.getObjectByName('Tonearm')
  const record = scene.getObjectByName('Record')
  const outer = record.worldToLocal(needleTip(arm, 0))
  const inner = record.worldToLocal(needleTip(arm, 1))
  assert.ok(Math.abs(outer.y - inner.y) < 1e-6)
  const height = inner.y + 1e-6
  const radius = (v) => Math.hypot(v.x, v.z)
  const min = radius(inner)
  const max = radius(outer)
  assert.ok(max > min)

  // A full revolution sweeps every azimuth. Clip each triangle above the
  // tip and check its entire radial span, including edges between vertices.
  const origin = new Vector3()
  const inverse = record.matrixWorld.clone().invert()
  record.traverse((mesh) => {
    if (!mesh.isMesh) return
    const { index, attributes } = mesh.geometry
    const local = new Matrix4().multiplyMatrices(inverse, mesh.matrixWorld)
    const vertex = (i) =>
      new Vector3()
        .fromBufferAttribute(attributes.position, index ? index.getX(i) : i)
        .applyMatrix4(local)
    const count = index?.count ?? attributes.position.count
    for (let i = 0; i < count; i += 3) {
      const face = [vertex(i), vertex(i + 1), vertex(i + 2)]
      const above = []
      for (let j = 0; j < 3; j++) {
        const a = face[j]
        const b = face[(j + 1) % 3]
        const raised = a.y > height
        if (raised) above.push(a)
        if (raised !== b.y > height) above.push(a.clone().lerp(b, (height - a.y) / (b.y - a.y)))
      }
      if (!above.some((v) => radius(v) >= min)) continue
      for (const v of above) v.y = 0
      for (let j = 2; j < above.length; j++) {
        const triangle = new Triangle(above[0], above[j - 1], above[j])
        const nearest = triangle.closestPointToPoint(origin, new Vector3())
        assert.ok(
          radius(nearest) > max,
          mesh.material.name + ' triangle ' + i / 3 + ' crosses the groove on ' + mesh.name,
        )
      }
    }
  })
})
