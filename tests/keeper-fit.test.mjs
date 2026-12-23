import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { AnimationMixer, Group, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createKeeperGaze, createKeeperPose } from '../src/parade/keeperPose.js'
import { keeperSheet } from '../src/parade/keeperSheets.js'
import { garlandFocus } from '../src/parade/visitors.js'

const bytes = await readFile(new URL('../public/parade/keeper.glb', import.meta.url))
const { scene, animations } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
// The sheet camera and representative garland targets from visitorStop.
// The mobile view with a full-width tree produces a steep, sideways bow.
const desktop = [280, 469, 238, { w: 1366, h: 610 }]
const layouts = [
  desktop,
  [41, 156, 78, { w: 320, h: 270, treeWidth: 205 }],
  [30, 319, 56, { w: 390, h: 501, treeWidth: 390 }],
  [253, 173, 98, { w: 844, h: 234, treeWidth: 181 }],
  [173, 426, 76, { w: 754, h: 529, treeWidth: 408 }],
  [978, 932, 234, { w: 3440, h: 1168, treeWidth: 906 }],
]

function keeper(clip) {
  const body = scene.clone()
  const pose = createKeeperPose(body, animations)
  const aim = createKeeperGaze(body, 2.07)
  const view = new Group().add(body)
  const mixer = new AnimationMixer(body)
  const action = mixer.clipAction(clip).play()
  const inspect = clip.name === 'Window'
  const yaw = inspect ? -0.09 : 0.68
  view.rotation.set(0.061, yaw, 0, 'ZXY')
  const find = (name) => body.getObjectByName(name)
  const root = find('Miro')
  const head = find('Head')
  return {
    find,
    head,
    at(t, layout = desktop) {
      action.time = t
      mixer.update(0)
      pose(clip.name, t)
      const x = inspect ? root.position.x : 0
      body.position.set(-x, -0.875, -root.position.z)
      const dx = (x * Math.cos(yaw) + root.position.z * Math.sin(yaw)) / 2.07
      aim(clip.name, t, dx, inspect ? garlandFocus(t, ...layout) : undefined)
      head.updateWorldMatrix(true, false)
    },
  }
}

// Include the GLB transforms of the individual curls and folds. Local
// mesh bounds alone miss both the curled tips and the raised back seam.
function points(parent, pattern) {
  const vertices = []
  for (const mesh of parent.children.filter((o) => pattern.test(o.name))) {
    mesh.updateMatrix()
    const position = mesh.geometry.attributes.position
    for (let i = 0; i < position.count; i++) {
      vertices.push(new Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrix))
    }
  }
  assert.ok(vertices.length > 0, pattern.source)
  return vertices
}

test('Keeper curls and hair clear the scarf and coat throughout all three actions', () => {
  for (const clip of animations) {
    const { at, head, find } = keeper(clip)
    const coat = find('Coat')
    assert.equal(head.parent, coat)
    const wool = points(coat, /^(Scarf|Stand_collar|Lapel|Peacoat|Muffler|Linen_edge)/)
    const hair = points(head, /^(Trimmed_beard|Chin_wave|Sidelock|Waved_hair|Portrait)/)
    // Each plane touches the outermost garment vertex. If every hair
    // vertex is above one such plane, so is every triangle, even on a bow.
    const planes = [
      [0, 0.17],
      [0, 0.38],
      [0.11, 0.21],
    ].map(([x, z]) => {
      const normal = new Vector3(x, 1, z).normalize()
      const upper = Math.max(...wool.map((p) => p.dot(normal)))
      return { normal, upper }
    })
    const axis = new Vector3()
    const clear = ({ normal, upper }) => {
      const offset = head.position.dot(normal) - upper
      axis.copy(normal).applyQuaternion(head.quaternion.clone().invert()).multiply(head.scale)
      return hair.every((p) => p.dot(axis) + offset > 0.001)
    }
    const sheet = keeperSheet(clip.name)
    const times = Array.from({ length: sheet.pages * sheet.cells }, (_, i) => sheet.seconds(i))
    for (let i = 0; i <= clip.duration * 30; i++) times.push(i / 30)
    for (const layout of clip.name === 'Window' ? layouts : [desktop]) {
      for (const t of times) {
        at(t, layout)
        assert.ok(planes.some(clear), [clip.name, t, layout[3].w].join(' '))
      }
    }
  }
})

test('Scrubbing between the pour and the sip keeps the cup on his lip and the cap in frame', () => {
  const clip = animations.find((a) => a.name === 'Tea')
  const { at, head, find } = keeper(clip)
  const anchor = head.position.clone()
  const sheet = keeperSheet(clip.name)
  const hat = points(head, /^(Crown_gore|Watch_cap|Turnback)/)
  const top = ((sheet.height / 2 - 1) * 2.07) / 210
  const p = new Vector3()
  for (let i = 0; i < sheet.cells * sheet.pages; i++) {
    at(sheet.seconds(i))
    assert.ok(
      hat.every((v) => p.copy(v).applyMatrix4(head.matrixWorld).y < top),
      'cell ' + i,
    )
  }
  at(6.1)
  const bow = head.matrixWorld.clone()
  for (const t of [9.3, 9.91, 10.53]) {
    at(t)
    assert.ok(head.position.distanceTo(anchor) < 1e-7)
    const world = (part, pattern) => {
      const root = find(part)
      root.updateWorldMatrix(true, false)
      return points(root, pattern).map((v) => v.applyMatrix4(root.matrixWorld))
    }
    const rim = world('Porcelain', /^Cup_rim001$/)
    const lip = world('Lips', /^Soft_lip$/)
    assert.ok(
      lip.some((a) => rim.some((b) => a.distanceTo(b) < 0.0035)),
      'sip ' + t,
    )
    at(6.1)
    assert.ok(head.matrixWorld.equals(bow))
  }
})
