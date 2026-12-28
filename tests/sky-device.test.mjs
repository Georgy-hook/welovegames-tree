import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scenes } from '../src/parade/catalog.js'
import { clearing } from '../src/parade/clearing.js'
import { flamingoFrames } from '../src/parade/flamingoFrames.js'
import tips from '../src/parade/flamingoTips.json' with { type: 'json' }
import { corridors, fitCorridors } from '../src/parade/pairing.js'
import { deliveryEntrance, playSky, sky } from '../src/parade/sky.js'
import { projection } from '../src/tree/cameraMath.js'
import { fieldProjection } from '../src/tree/fieldCamera.js'

// Game, viewport, toolbar and unprojected .clearing-lamps bounds.
const screens = [
  [320, 568, 178, 270, 0, 210, 283, 308, 332],
  [390, 844, 219, 484, 0, 256, 431, 376, 491],
  [568, 320, 56, 175, 81, 400, 175, 484, 217],
  [844, 390, 56, 245, 81, 620, 229, 718, 278],
  [1366, 768, 93, 529, 139, 970, 425, 1163, 521],
]

function flight(scene, screen, side, cm = 880) {
  const [w, height, top, h, rail, left, roof, right, bottom] = screen
  const view = { left: rail, top, width: w - 2 * rail, height: h }
  const map = { left: 0, top: 0, width: w, height }
  const camera = projection(view.width / h, cm)
  const { treeWidth, horn } = fieldProjection(camera, view, map, { width: rail || w, right: rail || w })
  const gramophone = {
    left: horn.x - horn.size / 2,
    top: horn.y - horn.size / 2,
    right: horn.x + horn.size / 2,
    bottom: horn.y + horn.size / 2,
  }
  const lamps = { left, top: roof, right, bottom }
  const area = { ...map, w, top, h, rail, treeWidth, portrait: w * 1.5 <= height }
  const layout = clearing(area)
  return {
    ...scene,
    ...area,
    ...layout,
    gramophone,
    lamps,
    skyRoom: (side === 'right' ? roof : gramophone.top) - top - Math.min(14, h * 0.028),
    side,
    sideControls: rail > 0,
    pathFloor: layout.floor,
    pathSize: layout.size,
    groundSize: layout.size,
    size: layout.airSize,
    cue() {},
    sample(p) {
      this.p = p
      this.time = (this.duration * p) / 1000
      playSky(this)
    },
  }
}

test('Both air corridors and falling parcels clear the horn and the lanterns, even after rotation', () => {
  for (const screen of screens)
    for (const cm of [110, 880])
      for (const scene of scenes.filter((s) => sky[s.id] && s.actor !== 'wind'))
        for (const side of ['left', 'right']) {
          const stage = flight(scene, screen, side, cm)
          const { w, top, lamps, gramophone } = stage
          const label = [w, cm, side, scene.id].join(' ')
          function check(x, y, rx, ry) {
            const px = side === 'right' ? w - x : x
            for (const bank of [lamps, gramophone]) {
              const dx = Math.max(bank.left - px, px - bank.right) - rx
              const dy = Math.max(bank.top - top - y, y + top - bank.bottom) - ry
              assert.ok(Math.max(dx, dy) > 2, label)
            }
          }
          stage.sprite = (key, actor, index, x, y, d, angle) =>
            check(x, y, 0.56 * d, (0.27 + 0.5 * Math.abs(Math.sin((angle * Math.PI) / 180))) * d)
          stage.model = (x, y, d) => check(x, y, d / 2, d / 2)
          stage.prop = (key, art, x, y, d, angle, opacity = 1) => {
            if (opacity > 0.12) check(x, y, d * 0.71, d * 0.71)
            if (
              w === 390 &&
              side === 'left' &&
              cm === 880 &&
              stage.p === 0.85 &&
              ['mail', 'gift'].includes(art)
            )
              assert.ok(x + d / 2 <= w / 2 - 0.32 * stage.treeWidth + 1e-6, label)
          }
          const entry = deliveryEntrance(scene.id, side, stage)
          const small = !stage.rail && cm === 880 && ['airmail-letter', 'santa-gift'].includes(scene.id)
          if (small || stage.rail) assert.equal(entry, small ? 'left' : side, label)
          for (let frame = 0; frame <= 240; frame++) stage.sample(frame / 240)
        }
})

test('The small shared loop leaves two seconds to see and tap the plane', () => {
  const scene = scenes.find((s) => s.id === 'airmail-loop')
  const jump = scenes.find((s) => s.id === 'rabbit-hurdles')
  for (const screen of screens) {
    const stage = flight(scene, screen, 'left')
    fitCorridors(stage, scene, corridors([scene, jump]))
    let frames = 0,
      peak = 0,
      last = 0
    stage.model = (x, y, d, t, yaw, pitch, roll) => {
      assert.ok(Math.abs(roll - last) < 0.13)
      last = roll
      if (roll > 0 && roll < 2 * Math.PI) {
        frames++
        peak = Math.max(peak, d)
      }
    }
    for (let i = 0; i < stage.duration * 0.03; i++) stage.sample(i / (stage.duration * 0.03))
    assert.ok(frames >= 60)
    assert.ok(peak >= 30)
  }
})

test('A tap after the dive raises the fallback tail around the visible bill without displacing the heart', async () => {
  const player = await flamingoFrames(async (urls) => urls.map((src) => ({ src })))
  const scene = scenes.find((s) => s.id === 'flamingo-dive')
  for (const screen of screens) {
    const stage = flight(scene, screen, 'right')
    let tapped = false,
      tip,
      tilt,
      eye
    stage.tap = (key) => (tapped && key === 'model' ? { swing: 1 } : undefined)
    stage.model = (x, y, d, t, yaw, pitch, roll, alpha, bank, focus) => {
      const f = player.frame(t, roll, focus)
      const wing = (f.src.includes('/1.webp') ? 4 : 0) + Math.floor(f.cell / 4)
      const [u, v] = tips[wing][f.cell % 4]
      tilt = f.roll
      tip = [
        x + d * (f.dx + u * Math.cos(tilt) + v * Math.sin(tilt)),
        y + d * ((f.dy ?? 0) + v * Math.cos(tilt) - u * Math.sin(tilt)),
      ]
      return f
    }
    stage.prop = (key, art, x, y, d, angle) => {
      const a = (angle * Math.PI) / 180
      eye = [x + 0.41 * d * Math.sin(a), y - 0.41 * d * Math.cos(a)]
    }
    for (const p of [0.4, 0.57, 0.76]) {
      tapped = false
      stage.sample(p)
      const regular = { tilt, eye }
      tapped = true
      stage.sample(p)
      assert.ok(regular.tilt - tilt > 0.05)
      assert.deepEqual(eye, regular.eye)
      assert.ok(Math.hypot(eye[0] - tip[0], eye[1] - tip[1]) < 1e-6)
    }
  }
})
