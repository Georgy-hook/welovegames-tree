import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PerspectiveCamera, Raycaster, Vector2 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { street, fov, tilt, eye } from '../src/valley/street.js'
import { projectFlues } from '../src/valley/chimneys.js'

test('Each plume starts on its visible chimney, including after a portrait or ultrawide layout change', async () => {
  const models = new Map()
  for (const id of ['hamlet', 'laneway', 'woodland']) {
    const bytes = await readFile(new URL('../public/valley/' + id + '.glb', import.meta.url))
    const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
    for (const obj of scene.children) models.set(obj.name, obj)
  }
  const lens = new PerspectiveCamera(fov, 1, 0.08, 186)
  lens.position.set(0, eye, 0)
  lens.rotation.x = -tilt
  lens.updateMatrixWorld()
  const ray = new Raycaster()
  for (const [w, h] of [
    [390, 844],
    [844, 390],
    [810, 850],
    [1366, 768],
    [2490, 950],
  ]) {
    lens.aspect = w / h
    lens.updateProjectionMatrix()
    const { set } = street(lens.aspect)
    const town = []
    for (const house of set) {
      const obj = models.get(house.name)?.clone()
      if (!obj) continue
      obj.position.copy(house)
      obj.scale.setScalar(house.scale)
      obj.rotation.y = house.yaw
      obj.updateMatrixWorld()
      town.push(obj)
    }
    const plumes = projectFlues(set, lens, w, h)
    assert.ok(plumes.length >= 3 && plumes.length <= 4, 'Bounded visible chimneys in ' + w + '×' + h)
    for (const { x, y, name, size } of plumes) {
      assert.ok(size >= 8 && size <= h * 0.15)
      ray.setFromCamera(new Vector2((x * 2) / w - 1, 1 - (y * 2) / h), lens)
      const [hit] = ray.intersectObjects(town, true)
      const label = w + '×' + h + ' ' + name
      assert.ok(hit, label)
      let house = hit.object
      while (house.parent) house = house.parent
      assert.equal(house.name, name, label)
      assert.ok(['Cocoa', 'Brick', 'Snow Meringue'].includes(hit.object.material.name), label)
      // A chimney cap is the tallest part of each of these buildings.
      const cap = house.worldToLocal(hit.point)
      assert.ok(cap.y > { Chalet: 5.1, Bakery: 4.8, Inn: 5.65 }[name], label + ' cap ' + cap.y)
    }
  }
})
