import { test } from 'node:test'
import assert from 'node:assert/strict'
import { projection } from '../src/tree/cameraMath.js'
import { fieldProjection } from '../src/tree/fieldCamera.js'
import { clearing } from '../src/parade/clearing.js'
import { corridors, fitCorridors } from '../src/parade/pairing.js'
import { playSky } from '../src/parade/sky.js'
import { scenes } from '../src/parade/catalog.js'

const rabbit = scenes.find((scene) => scene.id === 'rabbit-hurdles')

test('Mail flights keep the propeller inside the sky and a readable loop above a jump', () => {
  for (const [w, height, top, h, rail] of [
    [320, 480, 163, 216, 0],
    [390, 844, 219, 484, 0],
    [568, 320, 56, 175, 81],
    [734, 806, 59, 650, 87],
    [1366, 768, 93, 529, 139],
    [1920, 1080, 101, 821, 152],
  ]) {
    const area = { left: 0, top: 0, width: w, height }
    const view = { left: rail, top, width: w - 2 * rail, height: h }
    const controls = { width: rail || w, right: rail || w }
    let deliveryWidth
    for (const cm of [110, 880, 1760]) {
      for (const zoom of [{}, { size: 1.68, side: 1, page: 0 }, { size: 1.68, side: -1, page: 1 }]) {
        const camera = projection(view.width / h, cm, zoom)
        const { horn, treeWidth } = fieldProjection(camera, view, area, controls)
        const gramophone = {
          left: horn.x - horn.size / 2,
          right: horn.x + horn.size / 2,
          top: horn.y - horn.size / 2,
          bottom: horn.y + horn.size / 2,
        }
        const field = { ...area, top, h, w, rail, treeWidth, portrait: w * 1.5 <= height }
        const layout = clearing(field)
        for (const scene of scenes.filter((s) => s.actor === 'airmail')) {
          const loop = scene.id === 'airmail-loop'
          let peak = 0
          const stage = {
            ...scene,
            ...field,
            ...layout,
            gramophone,
            side: 'left',
            sideControls: Boolean(rail),
            pathFloor: layout.floor,
            pathSize: layout.size,
            groundSize: layout.size,
            size: layout.airSize,
            cue() {},
            prop() {},
            model(x, y, width, time, yaw, pitch, roll) {
              peak = Math.max(peak, width)
              assert.ok(y - width / 2 >= -1e-8)
              assert.ok(y + width / 2 <= ceiling + 1e-8)
              if (loop && roll > 0 && roll < Math.PI * 2) assert.ok(x >= width / 2)
            },
          }
          if (loop) fitCorridors(stage, scene, corridors([scene, rabbit]))
          const ceiling = Math.min(gramophone.top - top - 4, loop ? stage.h * 0.75 : h)
          for (let frame = 0; frame <= 180; frame++) {
            stage.p = frame / 180
            stage.time = (stage.p * stage.duration) / 1000
            playSky(stage)
          }
          // A full loop and the plane should each occupy nearly half
          // of the shared band, even on a short landscape phone.
          if (loop)
            assert.ok(peak >= Math.min(0.2 * w, 0.44 * ceiling), [w, cm, peak, ceiling].join(' '))
          else {
            deliveryWidth ??= peak
            assert.equal(peak, deliveryWidth)
          }
        }
      }
    }
  }
})
