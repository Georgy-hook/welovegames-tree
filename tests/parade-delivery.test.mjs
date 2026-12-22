import { test } from 'node:test'
import assert from 'node:assert/strict'
import { playCat, pawVariant } from '../src/parade/cat.js'
import { framesFor } from '../src/parade/sceneFrames.js'
import { frameLoader } from '../src/parade/frameLoader.js'
import { program, screening } from '../src/parade/program.js'
import { scenes } from '../src/parade/catalog.js'

function mockImages(t) {
  const calls = []
  globalThis.Image = class {
    naturalWidth = 2
    naturalHeight = 2
    decode() {
      calls.push(this)
      if (this.src === 'broken') return Promise.reject(new Error('decode'))
      if (this.src === 'slow') return new Promise(() => {})
      return Promise.resolve()
    }
    removeAttribute(key) {
      delete this[key]
    }
  }
  t.after(() => delete globalThis.Image)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  return calls
}

test('Replays reuse decoded frames, evict by RGBA cost and expire after inactivity', async (t) => {
  const calls = mockImages(t)
  const load = frameLoader(32)
  const { signal } = new AbortController()
  const [a] = await load(['a', 'b'], signal)
  assert.equal((await load(['a', 'c'], signal))[0], a)
  await load(['a', 'b'], signal)
  assert.deepEqual(
    calls.map((i) => i.src),
    ['a', 'b', 'c', 'b'],
  )
  t.mock.timers.tick(60000)
  assert.notEqual((await load(['a'], signal))[0], a)
})

test('Interruptions release outstanding requests, failed batches are retryable', async (t) => {
  const calls = mockImages(t)
  const load = frameLoader(32)
  const controller = new AbortController()
  const pending = load(['slow'], controller.signal)
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(calls[0].src, undefined)
  const { signal } = new AbortController()
  await assert.rejects(load(['broken', 'slow'], signal), /decode/)
  assert.equal(calls[2].src, undefined)
  await assert.rejects(load(['broken'], signal), /decode/)
  assert.equal(calls.length, 4)
})

function playlist(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const runs = [],
    warmed = []
  const player = screening({
    mode: 'off',
    picker: program(),
    ready: () => true,
    showIndex() {},
    prepare(scene, signal) {
      warmed.push({ scene, signal })
      return ['frames']
    },
    render(scene, side, signal, frames) {
      const { promise, resolve } = Promise.withResolvers()
      runs.push({ scene, signal, frames, resolve })
      return promise
    },
  })
  player.start('playlist')
  return { player, runs, warmed }
}

test('The gap prepares exactly one act and the next sprite or model adopts it', async (t) => {
  const { player, runs, warmed } = playlist(t)
  runs[0].resolve()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(warmed[0].scene, scenes[1])
  player.next()
  t.mock.timers.tick(80)
  assert.equal(runs[1].signal, warmed[0].signal)
  assert.equal(runs[1].signal.aborted, false)
  assert.deepEqual(await runs[1].frames, ['frames'])
  runs[1].resolve()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(warmed[1].scene, scenes[2])
  assert.equal(warmed[1].scene.kind, '3d')
  assert.equal(runs.length, 2)
  t.mock.timers.tick(900)
  assert.equal(runs[2].scene, scenes[2])
  assert.equal(runs[2].signal, warmed[1].signal)
  assert.deepEqual(await runs[2].frames, ['frames'])
  assert.equal(warmed.length, 2)
  player.cancel()
  assert.equal(warmed[1].signal.aborted, true)
})

test('Skipping past the prepared act cancels its request before starting another', async (t) => {
  const { player, runs, warmed } = playlist(t)
  runs[0].resolve()
  await Promise.resolve()
  await Promise.resolve()
  player.next()
  player.next()
  assert.ok(warmed[0].signal.aborted)
  t.mock.timers.tick(80)
  assert.equal(runs[1].scene, scenes[2])
  assert.equal(runs[1].frames, undefined)
  player.cancel()
})

test('An undecorated tree needs only the loose-ball poses, for this run alone', () => {
  const scene = scenes.find((s) => s.id === 'cat-paw')
  let pending = true,
    hanging = false
  const root = { querySelector: () => (pending || hanging ? {} : null) }
  const view = { querySelector: () => root }
  assert.equal(pawVariant(scene, view), scene)
  pending = false
  const variant = pawVariant(scene, view)
  const poses = framesFor(variant.actor, variant.id, variant.target)
  assert.ok(poses.length < framesFor(scene.actor, scene.id).length)
  hanging = true
  assert.equal(pawVariant(scene, view), scene)
  assert.equal(scene.target, undefined)
  assert.equal(variant.target, null)
  const used = new Set()
  for (const [w, h, size] of [
    [320, 234, 61],
    [1920, 826, 148],
  ]) {
    const stage = {
      ...variant,
      w,
      h,
      size,
      stop: w * 0.212,
      floor: h * 0.956,
      game: {
        querySelector() {
          assert.fail('never recast after a new decoration arrives')
        },
      },
      foreground(front) {
        assert.equal(front, false)
      },
      prop() {},
      ground() {},
      cue() {},
      sprite(key, actor, frame) {
        used.add(frame)
      },
    }
    for (let ms = 0; ms < scene.duration; ms += 4) {
      stage.p = ms / scene.duration
      stage.time = ms / 1000
      playCat(stage)
    }
  }
  assert.deepEqual(used, new Set(poses))
})

test('Only stable, clearly unreachable branches on a personal tree skip jump poses', () => {
  const scene = scenes.find((s) => s.id === 'cat-paw')
  const toy = (x, y) => ({
    style: { left: x + '%', top: y + '%', width: '8%' },
    getAnimations: () => [],
    getBoundingClientRect: () => ({ width: 8, height: 8, left: x - 4, right: x + 4, bottom: y + 4 }),
  })
  const ornaments = [toy(50, 75), toy(15, 35)]
  const root = {
    hasAttribute: () => false,
    getAnimations: () => [],
    querySelector: (selector) => (selector.includes('data-waiting') ? null : {}),
    querySelectorAll: () => ornaments,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100, right: 100 }),
  }
  const view = {
    dataset: { view: 'my' },
    querySelector: () => root,
    matches: () => false,
    getAnimations: () => [],
  }
  const variant = (side) => pawVariant(scene, view, side)
  assert.equal(variant().target, null)
  ornaments.push(toy(85, 75))
  assert.equal(variant('left').target, null)
  assert.equal(variant('right'), scene)
  assert.equal(variant(), scene)
  ornaments.push(toy(15, 75))
  assert.equal(variant('left'), scene)
  assert.equal(variant('right'), scene)
  ornaments.splice(2)
  view.dataset.view = 'world'
  assert.equal(variant(), scene)
  view.dataset.view = 'my'
  ornaments[0].getAnimations = () => [{}]
  assert.equal(variant(), scene)
  ornaments[0].getAnimations = () => []
  root.getBoundingClientRect = () => {
    throw new Error('lost projection')
  }
  assert.equal(variant(), scene)
})
