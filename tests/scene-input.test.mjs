import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { clips } from '../src/music/fxClips.js'
import { scenes } from '../src/parade/catalog.js'
import { proximity, targetAt } from '../src/parade/sceneInput.js'
import { replyAt, replyPlacement, responseFor } from '../src/parade/replies.js'

test('Tap feedback stays readable on both sides of the zoomed field and falls away from the top toolbar', () => {
  for (const scale of [1, 1.18, 2, 4, 5]) {
    const x = (1 - scale) * 180
    const y = (1 - scale) * 305
    const stage = { game: { fieldCamera: { x, y, scale } }, top: 155, w: 360, mapHeight: 740 }
    for (const dir of [-1, 1]) {
      const px = dir < 0 ? 3 : 357
      const point = { x: (px - x) / scale, y: (173 - y) / scale }
      const body = { center: point.x + dir * 45, middle: point.y - 20, width: 192, height: 192 }
      const arc = replyPlacement(stage, body, point, dir)
      assert.equal(arc.dir, -dir)
      assert.equal(arc.vertical, -1)
      assert.ok(Math.abs(arc.y * scale + y - 173) < 1e-6)
      const u = arc.x * scale + x
      assert.ok(u >= 30 && u <= 330)
      assert.ok(Math.abs(arc.size * scale - 30) < 1e-6)
      const wind = replyPlacement(
        { ...stage, actor: 'wind' },
        {},
        { ...point, y: (560 - y) / scale },
        dir,
      )
      assert.equal(wind.dir, -dir)
      assert.equal(wind.vertical, 1)
      assert.ok(Math.abs(wind.size * scale - 27) < 1e-6)
    }
  }
})

function company() {
  const controller = new AbortController()
  const fox = {
    serial: 2,
    key: 'hero',
    actor: 'fox',
    center: 100,
    middle: 100,
    width: 80,
    height: 80,
    order: 2,
    opacity: 1,
  }
  const snow = { ...fox, key: 'snowman', actor: null, art: 'snow-friend', center: 128, order: 4 }
  const stage = { size: 80, w: 400, mapHeight: 600, signal: controller.signal, actor: 'fox' }
  const act = {
    visible: () => true,
    frame: () => 2,
    model: {},
    pieces: new Map([
      ['hero', fox],
      ['snowman', snow],
    ]),
  }
  const acts = new Map([
    [stage, act],
    [
      { ...stage, actor: 'wind', signal: new AbortController().signal },
      { ...act, pieces: new Map() },
    ],
  ])
  const hit = (x, background = true) => targetAt(acts, { x, y: 100 }, 10, background)?.body.key
  return { hit, fox, snow, controller, act }
}

test('scene taps prefer painted layers over touch margins and wind', () => {
  const { hit } = company()
  assert.equal(hit(110), 'snowman')
  assert.equal(hit(95), 'hero')
  assert.equal(hit(65), 'hero')
  assert.equal(hit(300), 'wind')
  assert.equal(hit(300, false), undefined)
  assert.equal(hit(-1), undefined)
})

test('old, hidden and cancelled poses cannot take a tap from another scene', () => {
  const { hit, fox, snow, controller, act } = company()
  snow.serial--
  assert.equal(hit(110), 'hero')
  fox.opacity = 0.15
  assert.equal(hit(110), 'wind')
  fox.opacity = 1
  act.visible = () => false
  assert.equal(hit(110), 'wind')
  act.visible = () => true
  controller.abort()
  assert.equal(hit(110), 'wind')
})

test('the hit area follows the bank of an aeroplane', () => {
  const body = { actor: 'airmail', center: 50, middle: 50, width: 100, height: 100, opacity: 1 }
  const point = { x: 50, y: 91 }
  assert.equal(proximity(body, point, 0), undefined)
  assert.equal(proximity({ ...body, spin: -90 }, point, 0), 0)
})

test('Fallback zones include outstretched paws, hats and moving props on the zoomed field', async () => {
  for (const [actor, path] of [
    ['cat', 'parade/cat/41'],
    ['cat', 'parade/cat/10'],
    ['rabbit', 'parade/rabbit/10'],
    ['penguin', 'parade/penguin/7'],
    ['elf', 'parade/elf/0'],
    ['fox', 'parade/fox/6'],
    ['snow-friend', 'parade/snowman'],
    ['bell', 'art/bell'],
    ['mail', 'art/mail'],
    ['leaf', 'art/leaf'],
    ['top-gold', 'art/top-gold'],
    ['toy1', 'art/toy1'],
    ['snowball', 'art/snowball'],
  ]) {
    const body = { actor, center: 0, middle: 0, width: 175, height: 175, opacity: 1 }
    const url = new URL('../public/' + path + '.webp', import.meta.url)
    const { data, info } = await sharp(fileURLToPath(url))
      .extractChannel('alpha')
      .raw()
      .toBuffer({ resolveWithObject: true })
    const fit = body.width / Math.max(info.width, info.height)
    let visible = 0,
      hits = 0
    for (let j = 1; j < info.height; j += 3)
      for (let i = 1; i < info.width; i += 3) {
        if (data[j * info.width + i] < 160) continue
        const point = {
          x: (i + 0.5 - info.width / 2) * fit,
          y: (j + 0.5 - info.height / 2) * fit,
          scale: 2,
        }
        visible++
        if (proximity(body, point, 3 / point.scale) != null) hits++
      }
    assert.ok(hits / visible > 0.985, path + ' ' + hits / visible)
    assert.equal(proximity(body, { x: -85, y: 85 }, 1.5), undefined, path)
  }
})

test('tap returns to rest after one smaller counter-swing', () => {
  assert.equal(replyAt(-1, 1), undefined)
  assert.equal(replyAt(0, 1).swing, 0)
  const peak = replyAt(0.145, -1)
  assert.equal(peak.swing, 1)
  assert.equal(peak.side, -1)
  assert.ok(replyAt(0.545, 1).swing < 0)
  assert.ok(Math.abs(replyAt(0.799, 1).swing) < 0.001)
  assert.equal(replyAt(0.8, 1), undefined)
})

test('each guest has an available voice and graphic', () => {
  for (const scene of scenes) {
    const [sound, icon, rate] = responseFor(scene, scene.actor)
    assert.ok(clips[sound], scene.id)
    assert.ok(existsSync(new URL('../public/hud/' + icon + '.webp', import.meta.url)), scene.id)
    assert.ok(rate > 0, scene.id)
  }
})
