import assert from 'node:assert/strict'
import { test } from 'node:test'
import { WORLD_TREE } from '../shared/ornaments.mjs'
import { scenes } from '../src/parade/catalog.js'
import { compatible, fitCorridors, corridors } from '../src/parade/pairing.js'
import { playVisitors, visitorTrip, keeperFooting } from '../src/parade/visitors.js'
import { playCat } from '../src/parade/cat.js'
import { playForest } from '../src/parade/forest.js'
import { keeperSheet, keeperPoseAt } from '../src/parade/keeperSheets.js'
import offsets from '../src/parade/keeperFrames.json' with { type: 'json' }
import contacts from '../src/parade/keeperContacts.json' with { type: 'json' }
import { clearing } from '../src/parade/clearing.js'
import { visitorStop, standingSpace } from '../src/parade/visitorStop.js'
import { projection } from '../src/tree/cameraMath.js'
import { fieldProjection } from '../src/tree/fieldCamera.js'
import { packages, maxPresents, presentLayout } from '../src/tree/presentLayout.js'
import { snowBand, passParcels } from '../src/parade/giftLane.js'
import { figureSeats, reserveFigures } from '../src/tree/figureSeats.js'
import { playSky } from '../src/parade/sky.js'

// Width, height, view top and height, rail, left and top of the HUD.
const screens = [
  [320, 568, 178, 270, 0, 66, 463],
  [390, 844, 219, 484, 0, 90, 715],
  [480, 280, 56, 135, 81, 122, 197],
  [493, 320, 56, 175, 81, 128, 237],
  [568, 320, 56, 175, 81, 166, 237],
  [734, 806, 59, 650, 87, 259, 715],
  [1024, 690, 76, 490, 96, 379, 580],
  [1920, 660, 76, 462, 96, 825, 555],
  [844, 390, 56, 245, 81, 304, 307],
  [1024, 768, 92, 551, 106, 371, 652],
  [1366, 768, 93, 529, 139, 536, 633],
  [1500, 650, 76, 452, 96, 619, 536],
  [1901, 1440, 90, 1220, 132, 772, 1305],
  [1792, 640, 90, 420, 132, 717, 505],
  [1920, 1080, 101, 821, 152, 850, 937],
  [3440, 1440, 109, 1168, 154, 1590, 1290],
  [960, 640, 76, 443, 96, 301, 522],
  [640, 360, 56, 215, 81, 150, 274],
]
const sky = scenes.find((s) => s.id === 'airmail-loop')

// The camera transforms the horn and guests together. Test their bounds
// in the unscaled panorama, including changes to standingSpace on entry.
function sample(
  [width, height, top, h, rail, badgeX, badgeY],
  scene,
  side,
  air,
  pan,
  cm = 880,
  figures = false,
) {
  const area = { left: 0, top: 0, width, height }
  const view = { left: rail, top, width: width - rail * 2, height: h }
  const controls = {
    width: rail || width * 0.73,
    right: rail || width * 0.76,
    bottom: rail ? height : top,
  }
  const camera = projection(view.width / h, cm, pan ? { size: 1.68, page: 0.5, side: pan } : {})
  const field = fieldProjection(camera, view, area, controls)
  const seed = figures === 'world' ? WORLD_TREE.seed : cm + 1
  const gifts = air || figures ? presentLayout(seed, maxPresents, cm > 880 ? 0.76 : 1) : []
  const displayed =
    figures === 'moved'
      ? figureSeats(view, area, controls, ['lamb', 'tabula'], 1, {
          lamb: { x: 0.72, y: 0.71, angle: 90 },
          tabula: { x: 0.29, y: 0.79, angle: 180 },
        })
      : []
  const seats = figures ? reserveFigures(view, area, controls, figures === 'world', displayed) : []
  if (figures) assert.ok(seats.length > 0)
  const band = (air || figures) && snowBand(view, area, controls, seats, seed, !!air)
  // All five boxes can appear on a route chosen at sapling height.
  // Zoom can still be pinned to the original fit, or reset to the new tree.
  const projected = seats.map(({ x, y, width, height }) => ({
    figure: true,
    left: x - width / 2,
    right: x + width / 2,
    ceiling: y - height,
  }))
  if (band)
    for (const [size, side, liveHeight = cm] of [
      [0, 0, Math.max(cm, 880)],
      [1.68, pan, 1760],
      [0, 0],
      [1.064, pan],
      [1.3, pan],
      [1.68, -1],
      [1.68, 1],
    ]) {
      if (!air && size) continue
      const cam = fieldProjection(
        projection(view.width / h, liveHeight, { size, side, page: 0 }),
        view,
        area,
        controls,
      )
      const u = cam.plant.height / 100 / cam.scale
      const center = (cam.plant.left + 0.5 * cam.plant.width - cam.x) / cam.scale
      for (const [i, gift] of gifts.entries()) {
        const { yaw, shape } = gift
        const span =
          shape === 'Round' ? 1 : Math.cos(yaw) + packages[shape].depth * Math.abs(Math.sin(yaw))
        const edge = (gift.width * span * u) / 2
        const envelope = band[i]
        const left = center + gift.x * u - edge,
          right = center + gift.x * u + edge
        const ceiling = (cam.plant.top + cam.plant.height - cam.y) / cam.scale - gift.top * u
        assert.ok(
          right <= envelope.right && left >= envelope.left && ceiling >= envelope.ceiling,
          'camera sweep at ' + width + 'x' + height + ' for ' + cm,
        )
        projected.push({ left, right, ceiling })
      }
    }
  const { treeWidth, horn } = field
  const gramophone = {
    left: horn.x - horn.size / 2,
    right: horn.x + horn.size / 2,
    top: horn.y - horn.size / 2,
    bottom: horn.y + horn.size / 2,
  }
  const base = {
    figures,
    sideControls: Boolean(rail),
    w: width,
    h,
    top,
    width,
    height,
    mapHeight: height,
    mapWidth: width,
    treeWidth,
    rail,
    portrait: width * 1.5 <= height,
    gramophone,
    growth: { left: badgeX, right: width - badgeX, top: badgeY },
  }
  const room = { ...base, ...clearing(base) }
  const delivery = scene.id === 'airmail-letter' || scene.id === 'santa-gift'
  const space = standingSpace(scene.id, side, room, field, view, area, controls)
  const screen = (x) => (side === 'left' ? x : width - x)
  const label = [scene.id, side, width, height, cm, pan, air?.id ?? 'solo'].join(' ')
  let seen = false
  // Occupied body envelopes. The cabinet feet are 93.1% down the art,
  // and a thrown object can still use its owner's ground offset.
  function observe(key, x, y, d, opacity = 1, origin = x, rx = 0.3, ry = 0.39) {
    if (opacity < 0.12) return
    const px = screen(x),
      py = top + y + (delivery ? 0 : stage.slope(screen(origin)))
    seen = true
    for (const box of projected) {
      if (px + rx * d <= box.left || px - rx * d >= box.right || py + ry * d < box.ceiling) continue
      // Only a figure tight against the cabinet in a short landscape
      // view can conceal a passing guest. Never allow this for a gift.
      assert.ok(
        box.figure &&
          height <= 360 &&
          !delivery &&
          box.left < gramophone.right + 54 &&
          box.ceiling < gramophone.bottom + 42,
        label + ' gift ' + key + ' at ' + stage.p,
      )
    }
    const tallHat = air && key === 'snow-friend'
    if (
      Math.abs(px - horn.x) < d * rx + horn.size * (tallHat ? 0.5 : 0.32) &&
      py + d * ry > gramophone.top
    )
      assert.ok(
        py - d * ry > gramophone.bottom - (tallHat ? 0 : 0.069) * horn.size,
        label + ' ' + key + ' at ' + stage.p,
      )
  }
  const stage = {
    ...room,
    ...scene,
    side,
    pathSize: room.size,
    pathFloor: room.floor,
    cue() {},
    ground() {},
    ...visitorStop(scene.id, side, room, { ...room, space }),
    sprite(key, actor, frame, x, y, d = stage.size, angle, opacity, face, origin) {
      if (delivery) return
      observe(actor, x, y, d, opacity, origin)
    },
    prop(key, art, x, y, d, angle, opacity, origin) {
      if (art === 'snow-friend') observe(art, x, y, d, opacity, origin, 0.42, 0.49)
      else observe(art, x, y, d, opacity, origin, 0.4, 0.4)
    },
    model(x, y, d, t, angle, pitch, roll, opacity) {
      if (delivery) return
      const pose = keeperPoseAt(keeperSheet(scene.clip), offsets[scene.clip], contacts[scene.clip], t)
      const feet = x + pose.dx * d
      observe(
        'keeper',
        feet,
        y + keeperFooting(pose, d, x, stage, (v) => stage.slope(screen(v))),
        d,
        opacity,
        feet,
        0.21,
        0.435,
      )
      return pose
    },
  }
  if (band) passParcels(stage, scene.id, side, band)
  if (delivery) {
    stage.groundSize = stage.size
    stage.size = stage.airSize
  }
  if (air) fitCorridors(stage, scene, corridors([scene, air]))
  if (figures && !air) assert.ok(stage.size >= Math.min(12, room.size * 0.5), label)
  // The left bough has a second opening under the snow at row 820.
  const bankX = width / 2 - (836 - 260) * Math.max(width / 1672, height / 941)
  if (bankX > 0) assert.ok(stage.floor + stage.slope(bankX) <= room.bankLimit + 1e-6, label)
  stage.trip = visitorTrip(stage)
  const duration = stage.trip?.duration ?? scene.duration
  const render = delivery
    ? playSky
    : scene.actor === 'cat'
      ? playCat
      : scene.actor === 'keeper'
        ? playVisitors
        : playForest
  const samples = cm === 880 ? 180 : 90
  for (let i = 0; i <= samples; i++) {
    stage.p = i / samples
    stage.time = (stage.p * duration) / 1000
    render(stage)
  }
  assert.ok(seen, label)
}

test('Both entrances, rolling props and falling deliveries clear the figures on the snow', () => {
  for (const scene of scenes) {
    if (
      !['cat', 'rabbit', 'fox', 'elf', 'penguin', 'keeper'].includes(scene.actor) &&
      !['santa-gift', 'airmail-letter'].includes(scene.id)
    )
      continue
    for (const screen of screens)
      for (const side of ['left', 'right']) {
        sample(screen, scene, side, null, 0, 880, 'world')
        sample(screen, scene, side, null, 0, 880, 'my')
        sample(screen, scene, side, null, 0, 880, 'moved')
        if (compatible(scene, sky)) sample(screen, scene, side, sky, 0.24, 110, 'my')
      }
  }
})

test('Ground acts clear the cabinet, bushes and moving gifts throughout a group flight', () => {
  const bells = scenes.find((s) => s.id === 'santa-bells')
  const guests = scenes.filter((s) => compatible(s, bells))
  assert.equal(guests.length, 9)
  for (const scene of guests) {
    const flight = compatible(scene, sky) ? sky : bells
    for (const screen of screens)
      for (const side of ['left', 'right']) {
        sample(screen, scene, side, null, 0)
        sample(screen, scene, side, flight, -0.24)
        for (const cm of [110, 150, 220, 350, 540, 880, 1200, 1760])
          sample(screen, scene, side, flight, 0.24, cm)
      }
  }
})
