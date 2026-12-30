import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { scenes, snowEyes, snowFriend } from '../src/parade/catalog.js'
import { cloudSheet } from '../src/parade/cloudFlight.js'
import { cruiseSheet } from '../src/parade/flamingoFrames.js'
import { keeperSheet } from '../src/parade/keeperSheets.js'
import { framesFor, stageSample } from '../src/parade/sceneFrames.js'
import { delay, program } from '../src/parade/program.js'
import { forest, playForest } from '../src/parade/forest.js'
import { sky, playSky } from '../src/parade/sky.js'
import { cat, playCat } from '../src/parade/cat.js'
import { visitors, playVisitors } from '../src/parade/visitors.js'

const groups = [
  [forest, playForest],
  [sky, playSky],
  [cat, playCat],
  [visitors, playVisitors],
]
const file = (path) => new URL('../public/' + path, import.meta.url)

test('sprite transforms follow every display tick while live 3D and wind keep their budgets', () => {
  for (const hz of [60, 75, 90, 120, 144, 165]) {
    const ticks = Array.from({ length: hz }, (_, i) => (1000 * i) / hz)
    const samples = (actor, live = false) => new Set(ticks.map((t) => stageSample(t, actor, live))).size
    assert.equal(samples('cat'), hz)
    assert.equal(samples('flamingo'), hz)
    assert.equal(samples('flamingo', true), 30)
    assert.equal(samples('wind'), 15)
  }
})

test('Each pass covers the whole program and alternates sides even with a biased RNG', () => {
  for (const rand of [0, 0.49, 0.5, 0.75, 0.99999]) {
    const picker = program(() => rand)
    let sides = ''
    for (let i = 0; i < 5; i++) {
      const ids = new Set()
      for (let j = 0; j < scenes.length; j++) {
        const { scene, side } = picker.next()
        ids.add(scene.id)
        sides += side[0]
      }
      assert.equal(ids.size, scenes.length)
    }
    assert.doesNotMatch(sides, /rrrr|llll/)
  }
  assert.equal(program().next('cat-paw').scene.actor, 'cat')
  assert.equal(delay('off', true), null)
  assert.equal(delay('off', false), null)
  for (const [mode, min, max] of [
    ['often', 8, 17],
    ['normal', 24, 46],
    ['rare', 60, 110],
  ]) {
    assert.equal(
      delay(mode, true, () => 0),
      4000,
    )
    assert.equal(
      delay(mode, true, () => 1),
      8000,
    )
    assert.equal(
      delay(mode, false, () => 0),
      min * 1000,
    )
    assert.equal(
      delay(mode, false, () => 1),
      max * 1000,
    )
  }
})

test('All advertised 3D clips exist in the local GLBs and have a fallback render', () => {
  const models = new Map()
  for (const { id, kind, clip, actor } of scenes) {
    if (kind !== '3d') continue
    if (!models.has(actor)) {
      const glb = readFileSync(file('parade/' + actor + '.glb'))
      assert.equal(glb.toString('ascii', 0, 4), 'glTF')
      assert.equal(glb.readUInt32LE(8), glb.length)
      const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)))
      assert.ok(json.meshes.length)
      models.set(
        actor,
        json.animations.map((a) => a.name),
      )
      assert.ok(existsSync(file('parade/' + actor + '.webp')))
    }
    assert.ok(models.get(actor).includes(clip), clip)
    // Cover every sheet the player can request after a mid-scene WebGL loss.
    const [folder, pages] = {
      keeper: () => [clip + '-v2', keeperSheet(clip).pages],
      georgy: () => [clip + '-v2', cloudSheet(clip).pages],
      flamingo: () => [clip + '-v3', cruiseSheet.pages],
      airmail: () => [clip, 6],
    }[actor]()
    for (let i = 0; i < pages; i++) {
      const path = 'parade/fallback/' + folder + '/' + i + '.webp'
      assert.ok(existsSync(file(path)), path)
    }
    if (id === 'flamingo-santa') assert.ok(existsSync(file('parade/fallback/Escort-v1.webp')))
  }
  assert.equal(models.size, 4)
})

test('Every path is finite in portrait and landscape, including a tree with no ornaments', () => {
  const used = new Set()
  assert.ok(scenes.length >= 20)
  assert.deepEqual(
    groups.flatMap(([group]) => Object.keys(group)).sort(),
    scenes.map((s) => s.id).sort(),
  )
  for (const scene of scenes) {
    const [assets, play] = groups.find(([entries]) => Object.hasOwn(entries, scene.id))
    assert.ok(scene.ru && scene.en && scene.duration > 0)
    for (const [w, h, size] of [
      [320, 234, 61],
      [390, 494, 88],
      [1920, 826, 148],
      [844, 174, 45],
    ]) {
      const numbers = (...xs) => {
        for (const x of xs) assert.ok(Number.isFinite(x), scene.id)
      }
      let models = 0
      let contacts = 0
      const state = {
        ...scene,
        w,
        h,
        size,
        stop: w * 0.212,
        floor: h * 0.956,
        game: { isConnected: false },
        local: (point) => point,
        layer: { dataset: {} },
        cue() {},
        foreground(front) {
          assert.equal(front, false, 'An undecorated tree must stay in front')
        },
        ground(key, x, y, width, lift = 0, opacity = 1) {
          numbers(x, y, width, lift, opacity)
          assert.ok(width > 0 && lift >= -1e-8 && opacity >= 0 && opacity <= 1, scene.id + '/' + key)
          contacts++
        },
        model(...xs) {
          if (xs.length === 10) {
            const focus = xs.pop()
            if (focus) {
              numbers(focus.x, focus.y, ...Object.values(focus))
            }
          }
          numbers(...xs)
          models++
        },
        prop(key, art, ...xs) {
          numbers(...xs)
          assert.ok(assets[scene.id].includes(art))
          if (art === 'snow-friend') {
            used.add(snowFriend.slice(1))
            used.add(snowEyes.slice(1))
          } else used.add('art/' + art + '.webp')
        },
        sprite(key, actor, frame, ...xs) {
          numbers(...xs)
          assert.ok(actor === scene.actor || assets[scene.id].includes(actor))
          assert.ok(
            framesFor(actor, scene.id)?.includes(frame),
            scene.id + ' missing ' + actor + '/' + frame,
          )
          used.add('parade/' + actor + '/' + frame + '.webp')
        },
      }
      const steps = Math.ceil(scene.duration * 0.06)
      for (let n = 0; n <= steps; n++) {
        state.p = n / steps
        state.time = (state.p * scene.duration) / 1000
        play(state)
      }
      assert.equal(models, scene.kind === '3d' ? steps + 1 : 0)
      if (!sky[scene.id] || ['santa-gift', 'airmail-letter'].includes(scene.id)) {
        assert.ok(contacts > 0, scene.id + ' should cast ground shadows')
      }
    }
  }
  for (const asset of used) assert.ok(existsSync(file(asset)), asset)
})

test('Each guest preloads only the current act, including guests who share a scene', () => {
  for (const scene of scenes) {
    const [assets] = groups.find(([entries]) => Object.hasOwn(entries, scene.id))
    for (const actor of [scene.actor, ...assets[scene.id]]) {
      const frames = framesFor(actor, scene.id)
      if (!frames) continue
      assert.equal(new Set(frames).size, frames.length)
      for (const i of frames) {
        const path = 'parade/' + actor + '/' + i + '.webp'
        assert.ok(existsSync(file(path)), path)
      }
    }
  }
  assert.ok(framesFor('rabbit', 'penguin-race').length < framesFor('rabbit', 'rabbit-leaf').length)
  assert.ok(framesFor('santa', 'flamingo-santa').length < framesFor('santa', 'santa-gift').length)
})
