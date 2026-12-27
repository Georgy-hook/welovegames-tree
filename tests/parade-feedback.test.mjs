import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scenes } from '../src/parade/catalog.js'
import { sceneFeedback } from '../src/parade/feedback.js'
import { snowTracks } from '../src/parade/snow.js'
import { cat, playCat } from '../src/parade/cat.js'
import { forest, playForest } from '../src/parade/forest.js'
import { sky, playSky } from '../src/parade/sky.js'
import { playVisitors } from '../src/parade/visitors.js'
import { keeperSheet, keeperPoseAt } from '../src/parade/keeperSheets.js'
import offsets from '../src/parade/keeperFrames.json' with { type: 'json' }
import contacts from '../src/parade/keeperContacts.json' with { type: 'json' }

const phone = { w: 390, h: 500, floor: 390, size: 61, stop: 48, treeWidth: 312 }
const wide = { w: 1366, h: 560, floor: 440, size: 96, stop: 354, treeWidth: 376 }

test('Panning follows the projected paw and mutes offscreen landings', () => {
  const field = { x: -78, scale: 1.2, plant: { left: 36, width: 160 } }
  const stage = {
    ...phone,
    time: 0,
    side: 'right',
    game: { fieldCamera: field },
    signal: new AbortController().signal,
  }
  const played = []
  const fx = sceneFeedback(stage, (name, { pan }) => played.push({ name, pan }))
  fx.commit(true)
  stage.time = 0.05
  fx.impact('kitten', 20, 60, 1)
  fx.commit(true)
  stage.time = 0.1
  fx.impact('kitten', 160, 60, 1)
  fx.commit(true)
  assert.deepEqual(played, [])
  stage.time = 0.15
  fx.once('glass', 90)
  fx.commit(true)
  assert.equal(played.length, 1)
  assert.ok(Math.abs(played[0].pan - ((300 * 1.2 - 78) / 390 - 0.5) * 0.88) < 1e-6)
})

function show(id, layout = wide, side = 'left', hz = 30) {
  const scene = scenes.find((s) => s.id === id)
  const play = cat[id] ? playCat : forest[id] ? playForest : sky[id] ? playSky : playVisitors
  const { clip, duration } = scene
  const sheet = scene.actor === 'keeper' && keeperSheet(clip)
  const events = []
  let pose, center, alpha
  const stage = {
    ...scene,
    ...layout,
    side,
    signal: new AbortController().signal,
    sprite(key, guest, frame) {
      pose = frame
    },
    model(x, y, width, time, yaw, pitch, roll, opacity) {
      center = x
      alpha = opacity
      if (sheet) return keeperPoseAt(sheet, offsets[clip], contacts[clip], time)
    },
    prop() {},
    ground(key, x, y, width, lift = 0, opacity = 1) {
      tracks.touch(key, stage.time, side === 'left' ? x : stage.w - x, y, width, lift, opacity)
    },
  }
  const feedback = sceneFeedback(stage, (name, { signal, scope, pan, volume, rate }) => {
    assert.equal(signal, stage.signal)
    assert.equal(scope, 'scene')
    assert.ok(volume > 0 && volume <= 1 && rate > 0 && Math.abs(pan) <= 0.45)
    events.push({ name, time: stage.time, p: stage.p, pan, pose, center, alpha })
  })
  const tracks = snowTracks(feedback.impact)
  stage.sound = feedback.once
  stage.cue = feedback.cue
  for (let frame = 0; frame < (hz * duration) / 1000; frame++) {
    stage.time = frame / hz
    stage.p = (1000 * stage.time) / duration
    play(stage)
    feedback.commit(true)
  }
  return events
}

test('Parcel and snowball impacts reach the porcelain even with silent audio', () => {
  for (const id of ['santa-gift', 'elf-gifts', 'cat-ambush', 'penguin-avalanche']) {
    for (const side of ['left', 'right']) {
      const game = new EventTarget()
      const shocks = []
      game.addEventListener('figure-impact', ({ detail }) => shocks.push(detail))
      show(id, { ...wide, game }, side)
      assert.ok(shocks.length > 0 && shocks.length < 25, id + ' ' + side)
      for (const { x, y, radius, strength } of shocks) {
        assert.ok(x >= 0 && x <= wide.w && Number.isFinite(y))
        assert.ok(strength > 0 && strength <= 1 && radius > 0)
      }
    }
  }
})

test('A single landing uses snow coordinates through a pan, repaint and seek', () => {
  const controller = new AbortController()
  const game = new EventTarget()
  game.fieldCamera = { x: -67, scale: 1.15 }
  const stage = { ...wide, game, side: 'right', signal: controller.signal, time: 0 }
  const jolts = []
  game.addEventListener('figure-impact', ({ detail }) => jolts.push(detail))
  const feedback = sceneFeedback(stage, () => {})
  function land(time, visible = true) {
    stage.time = time
    feedback.impact('parcel1', 286, 6, 1, 359)
    feedback.commit(visible)
  }
  land(0)
  land(0.06, false)
  land(0.12)
  land(0.12)
  land(0.21)
  land(1.04)
  controller.abort()
  land(1.07)
  assert.equal(jolts.length, 1)
  assert.deepEqual([jolts[0].x, jolts[0].y], [286, 359])
})

test('All acts have bounded, mirrored effects on slow and fast displays', () => {
  for (const { id, duration } of scenes) {
    for (const [layout, hz] of [
      [phone, 15],
      [wide, 60],
    ]) {
      const left = show(id, layout, 'left', hz)
      const right = show(id, layout, 'right', hz)
      assert.ok(left.length && left.length < duration / 500, id)
      assert.deepEqual(
        left.map((e) => e.name),
        right.map((e) => e.name),
        id,
      )
      left.forEach(({ pan, time }, i) => {
        assert.ok(Math.abs(pan + right[i].pan) < 1e-8, id)
        assert.ok(time > (left[i - 1]?.time ?? 0), id)
      })
    }
  }
})

test('The cloud is visible at arrival and the second nod plays only its own heart', () => {
  for (const layout of [phone, wide]) {
    for (const [clip, actions] of [
      ['toast', ['glass']],
      ['look', ['sparkle']],
      ['nod', ['pop', 'pop']],
    ]) {
      const cues = show('georgy-' + clip, layout)
      assert.deepEqual(
        cues.map((e) => e.name),
        ['fly', ...actions, 'whoosh'],
      )
      assert.ok(cues[0].center >= 0 && cues[0].alpha > 0.6 && cues[0].p < 0.238)
    }
  }
})

test('Kitten turns to meow, taps twice in the chase and never rolls a hanging ornament', () => {
  const toy = {
    closest: () => null,
    getBoundingClientRect: () => ({ left: 120, bottom: 300, width: 30, height: 32 }),
  }
  const root = {
    contains: (node) => node === toy,
    getBoundingClientRect: () => ({
      left: 72,
      right: 372,
      top: 0,
      bottom: 400,
      width: 300,
      height: 400,
    }),
  }
  const hanging = show('cat-paw', {
    ...phone,
    size: 100,
    target: toy,
    local: (p) => p,
    game: { querySelector: () => root },
    layer: { dataset: {} },
  })
  const loose = show('cat-paw')
  const filter = (events, name) => events.filter((e) => e.name === name)
  assert.equal(filter(hanging, 'roll').length, 0)
  assert.equal(filter(loose, 'roll').length, 1)
  assert.deepEqual(
    filter(hanging, 'glass').map((e) => e.pose),
    [10],
  )
  assert.deepEqual(
    filter(loose, 'glass').map((e) => e.pose),
    [23],
  )
  for (const events of [hanging, loose, show('cat-ambush')])
    assert.deepEqual(
      filter(events, 'meow').map((e) => e.pose),
      [38],
    )
  const chase = show('cat-chase')
  assert.equal(filter(chase, 'roll').length, 2)
  const taps = filter(chase, 'glass')
  assert.equal(taps.length, 2)
  for (const [i, p] of [0.24, 0.76].entries())
    assert.ok(taps[i].p >= p && taps[i].p - p < 1 / (30 * 6.4))
})

test('Boots follow the contact sheets and stay silent through the greeting', () => {
  const steps = show('keeper-hello').filter((e) => e.name === 'step')
  assert.ok(steps.some((e) => e.time < 3.2) && steps.some((e) => e.time > 9.15))
  steps.forEach(({ time }, i) => {
    assert.ok(time <= 3.2 || time >= 9.15)
    if (i) assert.ok(time - steps[i - 1].time >= 0.35)
  })
})

test('Preview, repaint, hidden, seek, rewind and abort never replay a stale cue', () => {
  const controller = new AbortController()
  const stage = { ...wide, signal: controller.signal }
  const events = []
  const feedback = sceneFeedback(stage, (name) => events.push(name))
  function frame(time, name, visible = true) {
    stage.time = time
    feedback.once(name, 100)
    feedback.commit(visible)
  }
  frame(1, 'fly')
  frame(1, 'glass')
  frame(1.05, 'bell', false)
  frame(1.09, 'bell')
  frame(1.12, 'meow')
  frame(1.13, 'meow')
  frame(3, 'land')
  frame(2, 'bounce')
  frame(2.04, 'step')
  frame(3.03, 'land')
  controller.abort()
  frame(3.06, 'rustle')
  assert.deepEqual(events, ['meow'])
})
