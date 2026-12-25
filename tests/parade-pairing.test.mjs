import assert from 'node:assert/strict'
import { test } from 'node:test'
import { scenes } from '../src/parade/catalog.js'
import {
  castSize,
  compatible,
  companions,
  corridors,
  fitCorridors,
  supportsCast,
} from '../src/parade/pairing.js'
import { program } from '../src/parade/program.js'
import { projection } from '../src/tree/cameraMath.js'
import { fieldProjection } from '../src/tree/fieldCamera.js'
import { clearing } from '../src/parade/clearing.js'
import { visitorStop } from '../src/parade/visitorStop.js'
import { parcelBand, passParcels } from '../src/parade/giftLane.js'
import { presentLayout } from '../src/tree/presentLayout.js'
import { playSky, sky } from '../src/parade/sky.js'
import { playCat } from '../src/parade/cat.js'
import { playForest } from '../src/parade/forest.js'
import { playVisitors, visitorTrip } from '../src/parade/visitors.js'
import { windAt, startWind, windDuration } from '../src/parade/wind.js'

test('ambient draws request a 70/27/3 split without dropping a single act from the deck', () => {
  const counts = [0, 0, 0]
  const picker = program(() => 0.39)
  for (let i = 0; i < 100; i++) {
    const seen = new Set()
    const n = castSize(i / 100)
    counts[n - 1]++
    for (let j = 0; j < scenes.length; j++) {
      const { scene } = picker.next(null, n)
      seen.add(scene.id)
      const guests = companions(scene, n, () => j / scenes.length)
      const cast = [scene, ...guests]
      assert.equal(new Set(cast).size, cast.length)
      assert.ok(cast.length <= n)
      if (supportsCast(scene)) assert.equal(cast.length, n)
      else if (scene.actor !== 'wind') assert.equal(cast.length, 1)
      assert.ok(cast.filter((s) => s.kind === '3d').length <= 1)
      const characters = cast.filter((s) => s.actor !== 'wind')
      if (characters.length === 2) assert.ok(compatible(...characters))
    }
    assert.equal(seen.size, scenes.length)
  }
  assert.deepEqual(counts, [70, 27, 3])
})

test('the first and second gust share a reversible clock with immediate cancellation', (t) => {
  globalThis.window = new EventTarget()
  t.after(() => delete globalThis.window)
  const events = []
  window.addEventListener('weloveyolki:wind', (e) => events.push(e.detail))
  for (const [side, sign] of [
    ['left', 1],
    ['right', -1],
  ]) {
    const owner = new AbortController()
    startWind(side, owner.signal, 100)
    const at = (p) => windAt(100 + windDuration * p)
    assert.equal(at(-0.2), 0)
    assert.equal(at(0), 0)
    assert.equal(at(0.27), sign)
    assert.ok(sign * at(0.44) < sign * at(0.62))
    assert.ok(sign * at(0.62) < 1)
    assert.equal(at(1), 0)
    assert.equal(events.at(-1).startedAt, 100)
    assert.equal(events.at(-1).direction, sign)
    owner.abort()
    assert.equal(at(0.27), 0)
    assert.equal(events.at(-1).signal, owner.signal)
  }
  assert.deepEqual(
    events.map((e) => e.active),
    [true, false, true, false],
  )
})

function bounds(scene, pair, side, layout) {
  const airborne = sky[scene.id] || scene.actor === 'georgy'
  let high = Infinity,
    low = -Infinity
  let clearance = Infinity
  const horn = layout.gramophone
  function box(x, y, extent, half = extent) {
    if (airborne && horn) {
      const px = side === 'right' ? layout.w - x : x
      const py = y + layout.top
      const dx = Math.max(horn.left - px, px - horn.right) - half
      const dy = Math.max(horn.top - py, py - horn.bottom) - extent
      clearance = Math.min(clearance, Math.max(dx, dy))
    }
    high = Math.min(high, y - extent)
    low = Math.max(low, y + extent)
  }
  const stage = {
    ...scene,
    ...layout,
    side,
    pathFloor: layout.floor,
    pathSize: layout.size,
    cue() {},
    ground() {},
    prop(key, art, x, y, width, angle, opacity = 1) {
      if (opacity > 0) box(x, y, width * 0.71)
    },
    sprite(key, actor, frame, x, y, width, angle = 0) {
      // Include transparent margins, rotation, and the antlers.
      const tilt = Math.abs(Math.sin((angle * Math.PI) / 180))
      box(x, y, width * (actor === 'santa' ? 0.27 + tilt / 2 : 0.5 + tilt / 2), 0.56 * width)
    },
    model(x, y, width) {
      box(x, y, width * 0.5)
    },
  }
  if (airborne) {
    stage.groundSize = stage.size
    stage.size = stage.airSize
  } else
    Object.assign(
      stage,
      visitorStop(scene.id, side, stage, {
        treeWidth: stage.treeWidth,
        rail: stage.rail,
        gramophone: stage.gramophone,
        dock: stage.dock,
      }),
    )
  if (pair && !airborne) passParcels(stage, scene.id, side, layout.boxes)
  if (pair) fitCorridors(stage, scene, pair)
  stage.trip = visitorTrip(stage)
  const render = sky[scene.id]
    ? playSky
    : scene.actor === 'cat'
      ? playCat
      : scene.actor === 'keeper' || scene.actor === 'georgy'
        ? playVisitors
        : playForest
  const duration = stage.trip?.duration ?? scene.duration
  for (let i = 0; i <= 105; i++) {
    stage.p = i / 105
    stage.time = (stage.p * duration) / 1000
    render(stage)
  }
  return { high, low, clearance }
}

// Check the cabinet in panorama space. Projecting it together with the
// visitors preserves these gaps throughout a zoom or sideways pan.
function* panoramas() {
  for (const [width, height, top, h, rail, w = width] of [
    [320, 480, 163, 216, 0],
    [320, 568, 192, 258, 0],
    [390, 844, 219, 484, 0],
    [480, 280, 56, 135, 81],
    [568, 280, 69, 126, 0],
    [734, 806, 76, 595, 87],
    [640, 480, 166, 209, 0],
    [760, 840, 74, 552, 68],
    [1024, 768, 136, 445, 0],
    [1280, 960, 110, 702, 101, 875],
    [1366, 768, 93, 529, 139],
    [1920, 1080, 101, 821, 152, 1450],
  ]) {
    const area = { left: 0, top: 0, width, height }
    const view = { left: rail, top, width: w - 2 * rail, height: h }
    const controls = { width: rail || width, right: rail || width }
    for (const growth of [1, 880]) {
      const camera = projection(view.width / h, growth, { size: 1.68, page: 0.5, side: 0.28 })
      const { treeWidth, horn } = fieldProjection(camera, view, area, controls)
      const gramophone = {
        left: horn.x - horn.size / 2,
        right: horn.x + horn.size / 2,
        top: horn.y - horn.size / 2,
        bottom: horn.y + horn.size / 2,
      }
      const field = { width, height, w, h, top, rail, treeWidth, portrait: width / height < 2 / 3 }
      yield {
        ...field,
        ...clearing(field),
        boxes:
          growth === 880
            ? parcelBand(presentLayout(1, 5), { treeWidth }, view, area, controls)
            : undefined,
        mapHeight: height,
        sideControls: Boolean(rail),
        gramophone,
        skyRoom: Math.max(1, gramophone.top - top - Math.min(14, h * 0.028)),
      }
    }
  }
}

test('airborne guests and their deliveries clear the whole gramophone in both directions', () => {
  const flights = scenes.filter((s) => (sky[s.id] && s.actor !== 'wind') || s.actor === 'georgy')
  for (const room of panoramas())
    for (const air of flights)
      for (const side of ['left', 'right']) {
        const { clearance } = bounds(air, null, side, room)
        assert.ok(
          Number.isFinite(clearance) && clearance > 2,
          [room.w, air.id, side, clearance].join(' '),
        )
      }
})

test('a rabbit already routed below the cabinet keeps its solo size beside the loop', () => {
  const room = [...panoramas()].find((r) => r.w === 320 && r.height === 568)
  const rabbit = scenes.find((s) => s.id === 'rabbit-hurdles')
  const plane = scenes.find((s) => s.id === 'airmail-loop')
  const stage = {
    ...room,
    pathFloor: room.floor,
    pathSize: room.size,
    ...visitorStop(rabbit.id, 'left', room, room),
  }
  const solo = stage.size
  assert.ok(stage.floor > room.floor)
  fitCorridors(stage, rabbit, corridors([plane, rabbit]))
  assert.equal(stage.size, solo)
})

test('air and snow corridors separate the full animated silhouette, including tumbling props', () => {
  const failures = []
  const rooms = [...panoramas()]
  for (const [width, height, w, h, top, treeWidth, rail] of [
    [320, 480, 320, 258, 84, 127, 0],
    [390, 844, 390, 523, 125, 390, 0],
    [845, 342, 845, 174, 78, 95, 78],
    [568, 280, 568, 126, 69, 101, 0],
    [760, 840, 760, 552, 74, 350, 68],
    [1800, 680, 1800, 470, 72, 231, 96],
    [1366, 768, 1366, 564, 101, 335, 88],
    [1920, 1080, 1920, 846, 85, 110, 97],
    [1920, 1080, 1920, 846, 85, 676, 97],
  ]) {
    const base = { width, height, w, h, top, treeWidth, rail, portrait: width / height < 2 / 3 }
    const layout = { ...base, mapHeight: height, ...clearing(base) }
    const obstacles = {
      ...layout,
      dock: w * 0.8,
      gramophone: { left: w * 0.102, right: w * 0.21, top: top + h * 0.402, bottom: top + h * 0.616 },
      growth: { left: w * 0.32, right: w * 0.68, top: top + h * 0.94, bottom: top + h },
    }
    rooms.push(layout, obstacles)
  }
  for (const room of rooms) {
    for (const air of scenes.filter((s) => sky[s.id])) {
      for (const ground of scenes.filter((s) => compatible(s, air))) {
        const pair = corridors([air, ground])
        let lowest = -Infinity
        for (const side of ['left', 'right']) {
          const a = bounds(air, pair, side, room)
          lowest = Math.max(lowest, a.low)
          if (!(a.clearance > 2)) failures.push([room.w, air.id, side, a.clearance])
        }
        // Opposite entrances and staggered clocks: even the lowest part
        // of a flight at any time must clear the highest jump or toss.
        for (const side of ['left', 'right']) {
          const b = bounds(ground, pair, side, room)
          if (!(lowest + 2 < b.high)) failures.push([room.w, air.id, ground.id, lowest, b.high])
        }
      }
    }
  }
  assert.deepEqual(failures.slice(0, 6), [])
})
