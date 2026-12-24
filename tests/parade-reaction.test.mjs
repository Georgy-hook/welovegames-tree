import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scenes } from '../src/parade/catalog.js'
import { treeCue, touchToy } from '../src/parade/treeEffects.js'
import { forest, playForest } from '../src/parade/forest.js'
import { sky, playSky } from '../src/parade/sky.js'
import { cat, playCat } from '../src/parade/cat.js'
import { visitors, playVisitors } from '../src/parade/visitors.js'

function fixture(t) {
  const events = []
  const root = new EventTarget()
  const game = { isConnected: true, querySelector: () => root }
  const toy = {
    matches: () => true,
    closest: () => game,
    querySelector: () => null,
    getBoundingClientRect: () => ({ left: 170, top: 410, width: 20, height: 30 }),
  }
  root.getBoundingClientRect = () => ({ left: 100, top: 50, bottom: 550, width: 400, height: 500 })
  root.parentElement = { getBoundingClientRect: root.getBoundingClientRect }
  root.contains = (el) => el === root || el === toy
  root.closest = () => null
  root.querySelector = () => null
  root.querySelectorAll = () => []
  root.addEventListener('fir-cue', (event) => events.push(event.detail))
  globalThis.document = { documentElement: { dataset: {} }, elementFromPoint: () => root }
  globalThis.window = { matchMedia: () => ({ matches: false }) }
  t.after(() => {
    delete globalThis.document
    delete globalThis.window
  })
  return { game, root, toy, events }
}

test('Each act emits one mirrored impulse on its own action clock, including the spare ball', (t) => {
  const { game, events } = fixture(t)
  const groups = [
    [forest, playForest],
    [sky, playSky],
    [cat, playCat],
    [visitors, playVisitors],
  ]
  // Wind drives both channels directly via the shared windAt() clock.
  for (const scene of scenes.filter((s) => s.actor !== 'wind')) {
    const [, play] = groups.find(([entries]) => Object.hasOwn(entries, scene.id))
    const playSide = (side) => {
      const controller = new AbortController()
      const { signal } = controller
      const state = {
        ...scene,
        game,
        side,
        signal,
        w: 390,
        h: 500,
        floor: 390,
        size: 62,
        stop: 48,
        sprite() {},
        model() {},
        prop() {},
        local: (point) => point,
        cue(kind, at) {
          if (state.p >= at) treeCue(game, kind, side, signal, scene.id)
        },
      }
      for (let frame = 0; frame <= 120; frame++) {
        state.p = frame / 120
        state.time = (state.p * scene.duration) / 1000
        play(state)
        if (frame === 0) assert.equal(events.length, 0, scene.id)
      }
      assert.equal(events.length, 1, scene.id)
      const event = events.pop()
      assert.equal(event.signal, signal)
      assert.ok(['gust', 'shine', 'snow'].includes(event.kind))
      assert.ok([event.x, event.y, event.power].every((n) => n > 0 && n <= 1))
      assert.ok(Number.isInteger(event.color) && event.color <= 0xffffff && event.color >= 0)
      controller.abort()
      assert.ok(event.signal.aborted)
      return event
    }
    const left = playSide('left')
    const right = playSide('right')
    assert.equal(right.x, 1 - left.x, scene.id)
    assert.equal(right.y, left.y)
    assert.equal(right.kind, left.kind)
    if (['penguin-race', 'penguin-avalanche'].includes(scene.id)) assert.ok(left.x > 0.5)
    if (scene.id === 'cat-paw') assert.equal(left.kind, 'shine')
  }
})

test('Paw contact follows the displayed pendant and cannot fire a spare-ball wave after resize', (t) => {
  const { game, toy, events } = fixture(t)
  const { signal } = new AbortController()
  touchToy(toy, 'left', signal)
  treeCue(game, 'wave', 'left', signal, 'cat-paw')
  assert.equal(events.length, 1)
  assert.equal(events[0].kind, 'paw')
  assert.equal(events[0].x, 0.2)
  assert.equal(events[0].y, 0.75)
})

test('No cues through a covering dialog, a pending tree, reduced motion or a skipped scene', (t) => {
  const { game, root, events } = fixture(t)
  const play = () => treeCue(game, 'wave', 'left', new AbortController().signal, 'flamingo-glide')
  game.matches = () => true
  play()
  game.matches = () => false
  root.querySelector = () => ({})
  play()
  root.querySelector = () => null
  document.documentElement.dataset.motion = 'off'
  play()
  document.documentElement.dataset.motion = 'on'
  treeCue(game, 'wave', 'left', AbortSignal.abort(), 'flamingo-glide')
  assert.equal(events.length, 0)
  play()
  assert.equal(events.length, 1)
})
