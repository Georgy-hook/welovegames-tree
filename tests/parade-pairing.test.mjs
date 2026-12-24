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
import { clearing } from '../src/parade/clearing.js'
import { visitorStop } from '../src/parade/visitorStop.js'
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
  const airborne = sky[scene.id]
  let high = Infinity,
    low = -Infinity
  function box(y, extent) {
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
    prop(key, art, x, y, width) {
      box(y, width * 0.71)
    },
    sprite(key, actor, frame, x, y, width, angle = 0) {
      // Include transparent margins, rotation, and the antlers.
      const tilt = Math.abs(Math.sin((angle * Math.PI) / 180))
      box(y, width * (actor === 'santa' ? 0.27 + tilt / 2 : 0.5 + tilt / 2))
    },
    model(x, y, width) {
      box(y, width * 0.5)
    },
  }
  if (airborne) stage.size = stage.airSize
  else
    Object.assign(
      stage,
      visitorStop(scene.id, side, stage, {
        treeWidth: stage.treeWidth,
        rail: stage.rail,
        gramophone: stage.gramophone,
        dock: stage.dock,
      }),
    )
  fitCorridors(stage, scene, pair)
  stage.trip = visitorTrip(stage)
  const render = airborne
    ? playSky
    : scene.actor === 'cat'
      ? playCat
      : scene.actor === 'keeper'
        ? playVisitors
        : playForest
  const duration = stage.trip?.duration ?? scene.duration
  for (let i = 0; i <= 105; i++) {
    stage.p = i / 105
    stage.time = (stage.p * duration) / 1000
    render(stage)
  }
  return { high, low }
}

test('air and snow corridors separate the full animated silhouette, including tumbling props', () => {
  const failures = []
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
    for (const air of scenes.filter((s) => sky[s.id])) {
      for (const ground of scenes.filter((s) => compatible(s, air))) {
        const pair = corridors([air, ground])
        for (const room of [layout, obstacles]) {
          const a = bounds(air, pair, 'right', room)
          for (const side of ['left', 'right']) {
            const b = bounds(ground, pair, side, room)
            if (!(a.low + 2 < b.high)) failures.push([width, air.id, ground.id, a.low, b.high])
          }
        }
      }
    }
  }
  assert.deepEqual(failures.slice(0, 6), [])
})
