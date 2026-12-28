import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { scenes } from '../src/parade/catalog.js'
import { playForest } from '../src/parade/forest.js'
import { clearing } from '../src/parade/clearing.js'
import { standingSpace } from '../src/parade/visitorStop.js'
import { growthBand, snowRoute, snowEntrance } from '../src/parade/giftLane.js'
import { projection } from '../src/tree/cameraMath.js'
import { fieldProjection } from '../src/tree/fieldCamera.js'

// Measured view, toolbar and lantern limits in the Russian playlist.
const phones = [
  [320, 568, 190, 258, 0, 210, 308, 283, 332],
  [390, 844, 219, 484, 0, 256, 376, 431, 491],
  [568, 320, 56, 175, 81, 400, 484, 175, 217],
  [844, 390, 56, 245, 81, 620, 718, 229, 278],
]

function visit(id, inspect) {
  const scene = scenes.find((entry) => entry.id === id)
  for (const [w, height, top, h, rail, left, right, sky, bottom] of phones) {
    const map = { left: 0, top: 0, width: w, height }
    const view = { left: rail, top, width: w - 2 * rail, height: h }
    const ratio = view.width / h
    const band = growthBand(view, map, 7)
    for (const cm of [520, 1760]) {
      const { fit } = projection(ratio, cm)
      const field = fieldProjection(projection(ratio, cm, { size: fit * 1.18 }), view, map, {
        width: rail || w,
        right: rail || w,
      })
      const { treeWidth, horn } = field
      const gramophone = {
        left: horn.x - horn.size / 2,
        right: horn.x + horn.size / 2,
        top: horn.y - horn.size / 2,
        bottom: horn.y + horn.size / 2,
      }
      const lamps = { left, right, top: sky, bottom }
      const growth = rail
        ? { left: w === 568 ? 190 : 290, right: w === 568 ? 378 : 554, top: top + h + 3 }
        : { left: 6, right: w - 60, top: top + h + 10 }
      const base = {
        w,
        h,
        top,
        rail,
        treeWidth,
        width: w,
        height,
        mapWidth: w,
        mapHeight: height,
        gramophone,
        lamps,
        growth,
      }
      const room = { ...base, ...clearing({ ...base, portrait: !rail }) }
      room.pathSize = room.size
      room.pathFloor = room.floor
      let played = false
      for (const side of ['left', 'right']) {
        const space = standingSpace(id, side, room)
        const route = snowRoute(room, id, side, { ...room, space }, band)
        if (snowEntrance(route, id, side) !== side) continue
        played = true
        const tag = [id, w, height, cm, side].join(' ')
        const mirror = (x) => (side === 'left' ? x : w - x)
        const screen = (x) => field.x + field.scale * mirror(x)
        const stage = { ...route, ...scene, side, cue() {} }
        function shot(p) {
          stage.p = p
          stage.time = (p * scene.duration) / 1000
          const objects = {}
          stage.sprite = (key, actor, frame, x, y, d, angle, opacity, face, origin = x) => {
            objects[key] = {
              x,
              y: y + stage.slope(mirror(origin)),
              d,
              frame,
              face,
              a: (angle * Math.PI) / 180,
            }
          }
          stage.prop = (key, art, x, y, d, angle, opacity = 1, origin = x) => {
            if (opacity < 0.5) return
            // The snowman CSS uses a 209px plate inside the 210px sprite frame.
            if (art === 'snow-friend') d *= 209 / 210
            stage.sprite(key, art, null, x, y, d, angle, opacity, 1, origin)
          }
          playForest(stage)
          return objects
        }
        const clear = (x, radius = 0) => {
          const dx = Math.min(screen(x), w - screen(x))
          assert.ok(dx > rail + radius * field.scale, tag + ' edge ' + dx)
        }
        inspect({ shot, clear, tag, stage, mirror, field })
      }
      assert.ok(played, id + ' failed to find an entrance ' + w)
    }
  }
}

test('The keeper pauses clear of both snow props and the remote, including after the first zoom', () => {
  for (const id of ['keeper-hello', 'keeper-tea', 'keeper-window']) {
    visit(id, ({ stage, field, tag, mirror, clear }) => {
      const { top, stop, lamps, gramophone, side, growth, size } = stage
      const x = mirror(stop)
      const feet = top + stage.floor + stage.slope(x)
      const face = feet - size * 1.35
      const clearance = 0.36 * size
      clear(stop, clearance)
      const prop = side === 'right' ? lamps : (gramophone ?? stage.backHorn)
      assert.ok(
        x + clearance < prop.left || x - clearance > prop.right || face >= prop.bottom,
        tag + ' overlaps scenery',
      )
      for (const [u, v] of [
        [x, feet],
        [field.x + x * field.scale, field.y + feet * field.scale],
      ]) {
        assert.ok(u < growth.left || u > growth.right || v < growth.top, tag + ' covered by controller')
      }
    })
  }
})

// Probe the painted features instead of the transparent corners of a frame.
function opaque(mask, sprite, x, y) {
  const u = (320 * (x - sprite.x)) / sprite.d
  const v = (320 * (y - sprite.y)) / sprite.d
  const col = Math.floor(160 + (u * Math.cos(sprite.a) + v * Math.sin(sprite.a)) * sprite.face)
  const row = Math.floor(160 + v * Math.cos(sprite.a) - u * Math.sin(sprite.a))
  return col >= 0 && col < 320 && row >= 0 && row < 320 && mask[row * 320 + col] >= 128
}

test('Both eyes and the lamp clear the scarf and the first zoom on both peeks', async () => {
  const snow = await sharp(fileURLToPath(new URL('../public/parade/snowman.webp', import.meta.url)))
    .resize(320)
    .extractChannel('alpha')
    .raw()
    .toBuffer()
  visit('fox-hide', ({ shot, clear, tag }) => {
    for (const p of [0.36, 0.38, 0.61, 0.645]) {
      const { hero: f, snowman: s } = shot(p)
      for (const [u, v] of [
        [177, 112],
        [220, 112],
        [255, 217],
      ]) {
        const dx = ((u - 160) * f.face * f.d) / 320
        const dy = ((v - 160) * f.d) / 320
        const x = f.x + dx * Math.cos(f.a) - dy * Math.sin(f.a)
        const y = f.y + dx * Math.sin(f.a) + dy * Math.cos(f.a)
        clear(x)
        assert.ok(!opaque(snow, s, x, y), tag + ' hidden at ' + p)
      }
    }
  })
})

test('The slope near the gramophone does not push a snowball into the jumping rabbit', async () => {
  const masks = []
  for (let frame = 4; frame <= 15; frame++) {
    const url = new URL(`../public/parade/rabbit/${frame}.webp`, import.meta.url)
    masks[frame] = await sharp(fileURLToPath(url)).extractChannel('alpha').raw().toBuffer()
  }
  visit('rabbit-hurdles', ({ shot, tag }) => {
    for (let i = 80; i < 920; i++) {
      const { bunny, drift0, drift1 } = shot(i / 1000)
      for (const ball of [drift0, drift1]) {
        if (Math.abs(bunny.x - ball.x) > bunny.d * 0.6 || Math.abs(bunny.y - ball.y) > bunny.d * 0.6)
          continue
        // Project the outer rim of the ball into the actor's drawing.
        const radius = (ball.d * 167.1) / 329
        for (let j = 0; j < 80; j++) {
          const a = (Math.PI * j) / 40
          const x = ball.x + radius * Math.cos(a)
          const y = ball.y + radius * Math.sin(a)
          assert.ok(!opaque(masks[bunny.frame], bunny, x, y), tag + ' hit at ' + i)
        }
      }
    }
  })
})

test('The skater can look back and face forward again before leaving the snow', () => {
  for (const id of ['penguin-race', 'penguin-avalanche']) {
    visit(id, ({ shot, clear, tag }) => {
      const race = id === 'penguin-race'
      let crossed = false,
        turned = false
      for (let i = 460; i < 980; i++) {
        const { skater, bunny, drift } = shot(i / 1000)
        const other = race ? bunny : drift
        if (Math.abs(other.x - skater.x) < skater.d * 0.08) {
          crossed = true
          clear(other.x, other.d * 0.26)
          clear(skater.x, skater.d * 0.26)
        }
        if (skater.frame === (race ? 5 : 4)) {
          assert.ok(crossed, tag)
          clear(skater.x, 0.2 * skater.d)
          turned = true
        }
        if (turned && skater.frame < 4) {
          clear(skater.x, 0.2 * skater.d)
          return
        }
      }
      assert.fail(tag + ' missing return to glide')
    })
  }
})

test('The hurdles and the objects in the animals’ and elf’s hands fit the first zoom', () => {
  visit('rabbit-hurdles', ({ shot, clear }) => {
    const { drift0, drift1 } = shot(0.44)
    for (const ball of [drift0, drift1]) clear(ball.x, ball.d / 2)
  })
  for (const [id, p] of [
    ['rabbit-leaf', 0.425],
    ['elf-mail', 0.367],
    ['elf-juggle', 0.45],
    ['elf-gifts', 0.48],
    ['fox-star', 0.496],
  ]) {
    visit(id, ({ shot, clear }) => {
      const { hero, bunny, ...props } = shot(p)
      const actor = hero ?? bunny
      clear(actor.x, 0.2 * actor.d)
      for (const prop of Object.values(props)) clear(prop.x, 0.4 * prop.d)
    })
  }
})

test('Both sets of lantern lights and the slalom markers stay clear of the screen edges', () => {
  for (const id of ['fox-lantern', 'penguin-bells']) {
    visit(id, ({ shot, clear, tag }) => {
      const lights = new Set()
      for (let i = 0; i < 180; i++) {
        const parts = shot(i / 180)
        for (const [key, prop] of Object.entries(parts)) {
          if (key === 'hero' || key === 'skater') continue
          lights.add(key)
          clear(prop.x, prop.d * 0.4)
        }
      }
      assert.ok(id === 'fox-lantern' ? lights.size === 6 : lights.size >= 2, tag)
    })
  }
})
