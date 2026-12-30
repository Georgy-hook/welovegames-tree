import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera } from 'three'
import { street, fov, tilt, eye } from '../src/valley/street.js'
import { valleyDoors } from '../src/valley/doorways.js'
import { entrance, doorway, porchWalk, porchPose } from '../src/parade/keeperDoor.js'

function map(w, h) {
  const camera = new PerspectiveCamera(fov, w / h, 0.08, 186)
  camera.position.set(0, eye, 0)
  camera.rotation.x = -tilt
  camera.updateMatrixWorld()
  const doors = valleyDoors(street(w / h).set, camera, w, h)
  return {
    w,
    top: 57,
    mapHeight: h,
    mapWidth: w,
    stop: w * 0.25,
    floor: h * 0.74 - 57,
    slope: () => 0,
    door: doors[0],
    game: { valleyDoors: doors, clientWidth: w, clientHeight: h },
  }
}
const greet = { id: 'keeper-hello' }

test('A paired act, an unavailable house, open chat or a door outside the viewport keeps the old walk', () => {
  const { game, door } = map(1366, 768)
  assert.equal(entrance(game, greet, 1), door)
  assert.equal(entrance(game, greet, 1, {}), undefined)
  assert.equal(entrance(game, greet, 2), undefined)
  assert.equal(entrance(game, { id: 'keeper-window' }, 1), undefined)
  assert.equal(entrance({}, greet, 1), undefined)
  game.fieldCamera = { x: -350, y: -340, scale: 2 }
  assert.equal(entrance(game, greet, 1), undefined)
  game.fieldCamera.x = -1260
  assert.equal(entrance(game, greet, 1), door)
})

test('The door swings once, closes after the stairs and resets immediately on interruption', () => {
  const game = new EventTarget()
  const events = []
  game.addEventListener('door-light', (e) => events.push(e.detail))
  const door = doorway(game, 'Bakery')
  for (const time of [0, 0.45, 1.3, 1.98, 2.4, 6.1]) door.update(time)
  assert.deepEqual(events, [
    { name: 'Bakery', open: true, immediate: false },
    { name: 'Bakery', open: false, immediate: false },
  ])
  door.update(0)
  door.close()
  assert.deepEqual(events.at(-1), { name: 'Bakery', open: false, immediate: true })
})

for (const [w, h, width] of [
  [320, 812, 92],
  [390, 844, 100],
  [768, 1024, 141],
  [1366, 768, 211],
  [2560, 1080, 281],
]) {
  test('Projected threshold, stairs and snow form a continuous walk at ' + w + '×' + h, () => {
    const s = map(w, h)
    const door = entrance(s.game, greet, 1)
    assert.ok(door)
    const route = porchWalk(s, width, door)
    const start = porchPose(route, 0)
    assert.equal(start.alpha, 0)
    assert.equal(start.snow, 0)
    assert.equal(start.distant, 1)
    assert.equal(route.count % 2, 0)
    for (const [i, p] of [door, ...door.path.slice(0, 4)].entries()) {
      assert.equal(route.pts[i].x, w - p.x)
      assert.equal(route.pts[i].y, p.y - s.top)
    }
    assert.equal(porchPose(route, 1.67).snow, 0)
    assert.equal(porchPose(route, 2.1).snow, 1)
    let last = start
    for (let i = 1; i <= Math.ceil(route.end * 60); i++) {
      const pose = porchPose(route, i / 60)
      assert.ok(Math.hypot(pose.x - last.x, pose.y - last.y) < pose.width * 0.04)
      assert.ok(Math.abs(pose.width - last.width) < pose.width * 0.015)
      assert.ok(Math.abs(pose.angle - last.angle) < 0.12)
      assert.ok(pose.distant <= last.distant)
      last = pose
    }
    assert.ok(Math.abs(last.x - s.stop) < 1e-6 && Math.abs(last.y - s.floor) < 1e-6)
    assert.ok(Math.abs(last.width - width) < 1e-6 && Math.abs(last.angle) < 1e-6)
    assert.equal(last.distant, 0)
    assert.equal(last.blend, 0)
    const rotated = map(h, w)
    const after = porchWalk(rotated, width, rotated.door, route)
    assert.equal(after.bend, route.bend)
    assert.equal(after.end, route.end)
    assert.equal(after.count, route.count)
  })
}
