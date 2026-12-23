import { test } from 'node:test'
import assert from 'node:assert/strict'
import { playCat, pawVariant } from '../src/parade/cat.js'
import { framesFor, peekPose, smallPeek } from '../src/parade/sceneFrames.js'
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
      if (this.src === 'slow')
        return new Promise((_, reject) => {
          this.cancel = reject
        })
      return Promise.resolve()
    }
    removeAttribute(key) {
      if (key === 'src') this.cancel?.(new Error('detached'))
      delete this[key]
    }
  }
  t.after(() => delete globalThis.Image)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  return calls
}

test('Only hide-and-seek can use the small fox across portrait and landscape', () => {
  for (const [w, h] of [
    [320, 568],
    [360, 800],
    [390, 844],
    [400, 920],
  ]) {
    assert.equal(smallPeek('fox-hide', w, h, 2), true)
    assert.equal(smallPeek('fox-hide', h, w, 2), true)
    assert.equal(smallPeek('fox-hide', w, h, 3), false)
    assert.equal(smallPeek('fox-star', w, h, 1), false)
    assert.equal(smallPeek('fox-lantern', w, h, 1), false)
  }
  assert.equal(smallPeek('fox-hide', 1366, 768, 1), false)
  assert.equal(smallPeek('fox-hide', 0, 568, 2), false)
  assert.equal(peekPose('/parade/fox/4.webp'), '/parade/cards/fox.webp')
  assert.equal(peekPose('/parade/fox/10.webp'), '/parade/peek/10.webp')
  for (const path of ['/parade/snowman.webp', '/parade/snowman-eyes.webp', '/parade/powder.webp'])
    assert.equal(peekPose(path), undefined)
})

test('A missing small pose retries just that frame, preserving order and full-size replays', async (t) => {
  const calls = mockImages(t)
  const load = frameLoader(128)
  const { signal } = new AbortController()
  const progress = t.mock.fn()
  const urls = ['fox4', 'fox8', 'snow']
  const small = (url) => ({ fox4: 'card', fox8: 'broken' })[url]
  const first = await load(urls, signal, progress, undefined, small)
  assert.deepEqual(
    first.map((image) => image.src),
    ['card', 'fox8', 'snow'],
  )
  assert.equal(progress.mock.callCount(), 3)
  assert.equal(calls.length, 4)
  const full = await load(urls, signal, progress)
  assert.deepEqual(
    full.map((image) => image.src),
    urls,
  )
  assert.deepEqual(await load(urls, signal, progress, undefined, small), full)
  assert.equal(calls.length, 5)
  assert.equal(progress.mock.callCount(), 4)
})

test('Cancelling a small pose never starts its full-size fallback', async (t) => {
  const calls = mockImages(t)
  const controller = new AbortController()
  const pending = frameLoader(64)(['fox8'], controller.signal, undefined, undefined, () => 'broken')
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].src, undefined)
})

test('Failure of a required image prevents orphaned retries after discarding its batch', async (t) => {
  const calls = mockImages(t)
  const { signal } = new AbortController()
  const load = frameLoader(64)
  await assert.rejects(
    load(['broken', 'fox4', 'fox8'], signal, undefined, undefined, (url) =>
      url.startsWith('fox') ? 'slow' : undefined,
    ),
    /decode/,
  )
  await Promise.resolve()
  assert.equal(signal.aborted, false)
  assert.equal(calls.length, 3)
  assert.ok(calls.every((img) => img.src === undefined))
})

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

test('Only freshly decoded frames report loading progress', async (t) => {
  mockImages(t)
  const load = frameLoader(64)
  const { signal } = new AbortController()
  const progress = t.mock.fn()
  await load(['a', 'b'], signal, progress)
  await load(['b', 'a', 'c'], signal, progress)
  await assert.rejects(load(['broken'], signal, progress), /decode/)
  assert.equal(progress.mock.callCount(), 3)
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
    prepare(scene, signal, interval) {
      warmed.push({ scene, signal, interval })
      return ['frames']
    },
    render(scene, side, signal, frames, { onStage }) {
      const { promise, resolve } = Promise.withResolvers()
      runs.push({ scene, signal, frames, resolve, onStage })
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

test('The playlist can fetch during one guest, then activates the same resources in the gap', async (t) => {
  const { player, runs, warmed } = playlist(t)
  const tick = (ms) => t.mock.timers.tick(ms)
  tick(1200)
  assert.equal(warmed.length, 0)
  runs[0].onStage()
  tick(999)
  await Promise.resolve()
  assert.equal(warmed.length, 0)
  tick(1)
  await Promise.resolve()
  assert.equal(warmed.length, 1)
  assert.equal(warmed[0].scene, scenes[1])
  const activated = t.mock.fn()
  warmed[0].interval.then(activated)
  tick(4000)
  await Promise.resolve()
  assert.equal(activated.mock.callCount(), 0)
  runs[0].resolve()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(activated.mock.callCount(), 1)
  tick(900)
  assert.equal(runs[1].signal, warmed[0].signal)
  assert.equal(warmed.length, 1)
  runs[1].onStage()
  tick(1000)
  await Promise.resolve()
  assert.equal(warmed[1].scene, scenes[2])
  assert.equal(warmed[1].scene.kind, '3d')
  player.next()
  assert.equal(runs[1].signal.aborted, true)
  assert.equal(warmed[1].signal.aborted, false)
  const released = t.mock.fn()
  warmed[1].interval.then(released)
  tick(79)
  await Promise.resolve()
  assert.equal(released.mock.callCount(), 0)
  tick(1)
  await warmed[1].interval
  assert.equal(released.mock.callCount(), 1)
  assert.equal(runs[2].signal, warmed[1].signal)
  player.cancel()
})

test('Closing, rapid skips and a manual restart leave no background transfer', async (t) => {
  const { player, runs, warmed } = playlist(t)
  runs[0].onStage()
  t.mock.timers.tick(1000)
  await Promise.resolve()
  const released = t.mock.fn()
  warmed[0].interval.then(() => released(warmed[0].signal.aborted))
  player.next()
  t.mock.timers.tick(40)
  await Promise.resolve()
  assert.equal(released.mock.callCount(), 0)
  player.next()
  await Promise.resolve()
  assert.equal(released.mock.calls[0].arguments[0], true)
  assert.equal(warmed[0].signal.aborted, true)
  t.mock.timers.tick(80)
  runs[1].onStage()
  t.mock.timers.tick(1000)
  await Promise.resolve()
  assert.equal(warmed.length, 2)
  player.start('cat-paw')
  assert.equal(warmed[1].signal.aborted, true)
  runs[2].onStage()
  t.mock.timers.tick(5000)
  await Promise.resolve()
  assert.equal(warmed.length, 2)
  player.stop()
})

test('An early image fetch only requests a decode after the current scene exits', async (t) => {
  const calls = mockImages(t)
  const frames = frameLoader(64)
  const interval = Promise.withResolvers()
  const controller = new AbortController()
  const result = frames(['a', 'b'], controller.signal, undefined, interval.promise)
  await Promise.resolve()
  assert.equal(calls.length, 0)
  interval.resolve()
  assert.equal((await result).length, 2)
  assert.equal(calls[0].fetchPriority, 'low')
  const later = Promise.withResolvers()
  const cancelled = frames(['c'], controller.signal, undefined, later.promise)
  controller.abort()
  await assert.rejects(cancelled, { name: 'AbortError' })
  later.resolve()
  await Promise.resolve()
  assert.equal(calls.length, 2)
})
