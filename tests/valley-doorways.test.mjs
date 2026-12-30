import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Box3, Group, PerspectiveCamera, Raycaster, Vector2, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { street, fov, tilt, eye } from '../src/valley/street.js'
import { valleyDoors } from '../src/valley/doorways.js'

const prototypes = new Map()
for (const name of ['hamlet', 'laneway', 'woodland']) {
  const data = await readFile(new URL('../public/valley/' + name + '.glb', import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(data).buffer, '')
  scene.updateMatrixWorld(true)
  for (const root of scene.children) prototypes.set(root.name, root)
}

function placed({ name, x, y, z, yaw, scale }) {
  const group = new Group()
  group.add(prototypes.get(name).clone())
  group.position.set(x, y, z)
  group.rotation.y = yaw
  group.scale.setScalar(scale)
  group.updateMatrixWorld(true)
  return group
}

const screens = [
  [320, 900],
  [390, 844],
  [820, 900],
  [768, 1024],
  [1024, 768],
  [1366, 768],
  [844, 390],
  [3440, 1440],
  [3200, 900],
]

function layout(w, h) {
  const camera = new PerspectiveCamera(fov, w / h, 0.08, 186)
  camera.position.set(0, eye, 0)
  camera.rotation.x = -tilt
  camera.updateMatrixWorld()
  const { set } = street(w / h)
  const bakery = set.find((item) => item.name === 'Bakery')
  const doors = valleyDoors(set, camera, w, h)
  assert.equal(doors.length, 1)
  assert.equal(doors[0].name, bakery.name)
  assert.equal(doors[0].side, 'right')
  return { set, camera, bakery, door: doors[0] }
}

test('The keeper crosses the real glazed arch and steps down each stone tread', () => {
  const root = prototypes.get('Bakery')
  const panel = root.children.find((part) => part.material.name === 'Glaze Sea')
  const bounds = new Box3().setFromObject(panel)
  const { x } = bounds.getCenter(new Vector3())
  const front = bounds.max.z
  // Measure the actual baked steps from above, independent of the path data.
  const tread = (z) => {
    const ray = new Raycaster(new Vector3(x, 0.6, z), new Vector3(0, -1, 0))
    return ray.intersectObject(root)[0].point
  }
  const steps = [2.24, 2.43, 2.64].map(tread)
  const start = new Vector3(x, steps[0].y, front)
  assert.ok(steps[0].y > steps[1].y && steps[1].y > steps[2].y)
  for (const [w, h] of screens) {
    const { camera, bakery, door } = layout(w, h)
    const model = placed(bakery)
    const screen = (point) => {
      const p = model.localToWorld(point.clone()).project(camera)
      return new Vector2(((1 + p.x) * w) / 2, ((1 - p.y) * h) / 2)
    }
    const route = [door, ...door.path]
    for (const [index, measured] of [start, ...steps].entries()) {
      const { x, y } = route[index]
      assert.ok(screen(measured).distanceTo(new Vector2(x, y)) < 0.2)
    }
    const lintel = screen(new Vector3(x, bounds.max.y, front))
    const left = screen(new Vector3(bounds.min.x, steps[0].y, front))
    const right = screen(new Vector3(bounds.max.x, steps[0].y, front))
    assert.ok(Math.abs(door.height - (door.y - lintel.y)) < 0.2)
    assert.ok(Math.abs(door.width - (right.x - left.x)) < 0.2)
    assert.equal(route.length, 6)
    if (w / h <= 0.83) assert.ok(Math.abs(route.at(-1).x - 0.7 * w) < 0.1)
    if (w / h >= 1.15) assert.ok(route.at(-1).x < door.x - door.width / 2)
    for (let i = 1; i < route.length; i++) {
      assert.ok(route[i].y > route[i - 1].y)
      assert.ok(route[i].height > route[i - 1].height)
    }
  }
})

test('The approach to the square stays clear of actual posts, rails and shrubs', () => {
  for (const [w, h] of screens) {
    const { set, camera, bakery, door } = layout(w, h)
    const obstacles = set.filter((p) => p.z > bakery.z && p.x > 0 && p.name !== 'Snowfield').map(placed)
    assert.ok(obstacles.length > 3)
    const ray = new Raycaster()
    // Include both shoulders and the boots at the arch, through the steps
    // and during the approach from the last riser to the snow lane.
    const route = [door, ...door.path]
    for (const [i, p] of route.entries()) {
      const next = route[i + 1] || p
      for (const u of [0, 0.5]) {
        const height = p.height + (next.height - p.height) * u
        for (const offset of [-0.28, 0, 0.28])
          for (const lift of [0.04, 0.38, 0.76]) {
            const x = p.x + (next.x - p.x) * u + offset * height
            const y = p.y + (next.y - p.y) * u - lift * height
            ray.setFromCamera(new Vector2((2 * x) / w - 1, 1 - (2 * y) / h), camera)
            const hit = ray.intersectObjects(obstacles)[0]
            assert.ok(!hit, [w, h, i, hit?.object.name].join(' '))
          }
      }
    }
  }
})

test('The lamps framing the square leave the clock face and chalet light visible', () => {
  for (const [w, h] of screens) {
    const { set, camera } = layout(w, h)
    const lamps = set.filter((item) => item.name === 'Lamp').map(placed)
    const chalet = placed(set.find((item) => item.name === 'Chalet'))
    const clock = placed(set.find((item) => item.name === 'Clocktower'))
    const ray = new Raycaster()
    function check(model, x, y, z) {
      const sample = model.localToWorld(new Vector3(x, y, z))
      ray.set(camera.position, sample.clone().sub(camera.position).normalize())
      ray.far = sample.distanceTo(camera.position)
      assert.equal(ray.intersectObjects(lamps).length, 0, [w, h, model.children[0].name].join(' '))
    }
    // Sample all nine panes of the lit window beside the chalet door,
    // and both the dial and the outer rim of the clock.
    for (const x of [1.067, 1.291, 1.515])
      for (const y of [1.14, 1.427, 1.714]) check(chalet, x, y, 1.85)
    for (let i = 0; i < 24; i++) {
      const theta = (i * Math.PI) / 12
      for (const r of [0.38, 0.77]) check(clock, r * Math.cos(theta), 4.38 + r * Math.sin(theta), 1.42)
    }
  }
})

test('No phantom path when the house or map is unavailable', () => {
  const { set, camera } = layout(390, 844)
  assert.deepEqual(valleyDoors([], camera, 390, 844), [])
  assert.deepEqual(valleyDoors(set, camera, 0, 0), [])
})
