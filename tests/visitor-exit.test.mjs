import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scenes } from '../src/parade/catalog.js'
import { clearing } from '../src/parade/clearing.js'
import { visitorStop } from '../src/parade/visitorStop.js'
import { visitorTrip, playVisitors, garlandFocus } from '../src/parade/visitors.js'
import { playForest } from '../src/parade/forest.js'
import { keeperSheet, keeperPoseAt } from '../src/parade/keeperSheets.js'
import offsets from '../src/parade/keeperFrames.json' with { type: 'json' }
import contacts from '../src/parade/keeperContacts.json' with { type: 'json' }

function bank(w, mapHeight, h, rail, treeWidth, gramophone) {
  const box = {
    w,
    h,
    rail,
    treeWidth,
    mapHeight,
    gramophone,
    width: w,
    height: mapHeight,
    top: (mapHeight - h) * 0.4,
    portrait: w * 1.5 < mapHeight,
  }
  return { ...box, ...clearing(box) }
}

const layouts = [
  bank(320, 568, 270, 0, 52),
  bank(390, 844, 501, 0, 324, { left: 21, right: 88, bottom: 489 }),
  bank(844, 390, 245, 81, 166),
  bank(1366, 768, 529, 139, 112, { left: 207, right: 326, bottom: 516 }),
  bank(1366, 768, 529, 139, 408),
  bank(3440, 1440, 912, 160, 590),
]
function layout(scene, side, box, trip) {
  const s = { ...scene, ...box, ...visitorStop(scene.id, side, box, box), side, trip }
  s.trip = visitorTrip(s)
  return s
}

test('Both edges of a keeper visit clear the opening with opaque poses and planted steps', () => {
  for (const scene of scenes.filter((s) => s.actor === 'keeper')) {
    const { clip } = scene
    const sheet = keeperSheet(clip)
    for (const box of layouts)
      for (const side of ['left', 'right']) {
        const s = layout(scene, side, box)
        const label = [clip, s.w, side].join(' ')
        const planted = new Map()
        const guard = s.duration + 20000
        assert.ok(s.trip.duration >= s.duration && s.trip.duration < guard)
        let x,
          size,
          visible = false,
          event = false
        s.cue = (key, at) => {
          if (!event && s.p >= at) event = true
        }
        s.model = (mark, y, width, t, angle, pitch, roll, opacity) => {
          assert.equal(opacity, 1, label)
          const pose = keeperPoseAt(sheet, offsets[clip], contacts[clip], t)
          x = mark + pose.dx * width
          size = width
          if (Math.abs(x - s.stop) < width * 0.12) visible = true
          return pose
        }
        s.ground = (key, px, y, d, lift) => {
          if (key === 'model-cane') return
          if (lift > 0) return planted.delete(key)
          if (!planted.has(key)) planted.set(key, px)
          assert.ok(Math.abs(planted.get(key) - px) < 0.05, label + ' ' + s.time)
        }
        for (let i = 0; i < Math.ceil(s.trip.duration * 0.03); i++) {
          s.time = i / 30
          s.p = (s.time * 1000) / s.trip.duration
          playVisitors(s)
          if (!i) assert.ok(x + size * (clip === 'Tea' ? 0.38 : 0.23) < 0, label)
        }
        assert.ok(visible && event, label)
        assert.ok(clip === 'Window' ? x - size * 0.22 > s.w : x + size * 0.22 < 0, label)
      }
  }
})

test('Rotation keeps the original cue and completion time, then walks to the new edge', () => {
  for (const scene of scenes.filter((s) => s.actor === 'keeper')) {
    const phone = layout(scene, 'right', layouts[0])
    const wide = layout(scene, 'right', layouts[3], phone.trip)
    assert.equal(wide.trip.start, phone.trip.start)
    assert.equal(wide.trip.duration, phone.trip.duration)
    assert.ok(wide.trip.before > phone.trip.before)
    const sheet = keeperSheet(scene.clip)
    wide.time = wide.trip.duration / 1000
    wide.p = 1
    wide.cue = () => {}
    wide.model = (x, y, d, t) => {
      const center = x + d * offsets[scene.clip][sheet.frame(t)]
      assert.ok(scene.clip === 'Window' ? center > wide.w : center < 0)
    }
    playVisitors(wide)
  }
})

test('The inspection follows the sapling rather than the top of the viewport', () => {
  const stage = { w: 800, h: 600, treeWidth: 100, plant: { top: 410, height: 125 } }
  const focus = garlandFocus(3.2, 0, 0, 1, stage)
  assert.ok(focus.y > 410 && focus.y < 440)
})

test('The inspection keeps looking at the same lights through zoom and both pan directions', () => {
  const field = { x: -40, y: -112, scale: 1.13, plant: { left: 155, width: 440, top: -17, height: 550 } }
  const stage = { w: 800, h: 600, top: 51, game: { fieldCamera: field } }
  for (const side of ['left', 'right']) {
    const right = side === 'right'
    for (const pan of [-105, 85]) {
      field.plant.left = 180 + pan
      const { x, y } = garlandFocus(3.2, 175, 236, 160, { ...stage, side })
      const local = 175 + 160 * x
      const screenX = field.x + field.scale * (right ? 800 - local : local)
      const screenY = field.y + field.scale * (stage.top + 236 + 160 * y)
      const radius = 0.04 + 0.33 * 0.16
      const expected = field.plant.left + field.plant.width * (right ? 0.5 + radius : 0.5 - radius)
      assert.ok(Math.abs(screenX - expected) < 1e-6)
      assert.ok(Math.abs(screenY - field.plant.top - 0.16 * field.plant.height) < 1e-6)
    }
  }
})

test('The fox and cloud leave the opening without dissolving against a small tree', () => {
  for (const scene of scenes.filter((s) => s.actor === 'fox' || s.actor === 'georgy'))
    for (const box of layouts) {
      const s = layout(scene, 'left', box)
      let extent
      function observe(x, width, opacity) {
        assert.equal(opacity, 1, scene.id)
        extent = Math.min(x, s.w - x) + width * 0.45
      }
      s.sprite = (key, who, frame, x, y, d, a, alpha) => observe(x, d, alpha)
      s.model = (x, y, d, t, u, v, z, alpha) => observe(x, d, alpha)
      s.prop = s.cue = () => {}
      for (let i = 0; i <= 150; i++) {
        s.p = i / 150
        s.time = (s.p * s.duration) / 1000
        if (scene.actor === 'fox') playForest(s)
        else playVisitors(s)
        if (!i || i === 150) assert.ok(extent < 0, scene.id + ' ' + s.w)
      }
    }
})
