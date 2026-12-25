import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scenes } from '../src/parade/catalog.js'
import { program, screening, previewCast } from '../src/parade/program.js'
import { compatible } from '../src/parade/pairing.js'

function setup(t, mode = 'off') {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const runs = []
  const state = { ready: true, timeout: t.mock.fn() }
  const player = screening({
    mode,
    picker: program(() => 0),
    ready: () => state.ready,
    showIndex: (i) => (state.index = i),
    onTimeout: state.timeout,
    render(scene, side, signal, prepared, { keepAlive, requested, onStage, following, duo, count }) {
      const { promise, resolve } = Promise.withResolvers()
      runs.push({ scene, signal, resolve, keepAlive, requested, onStage, following, duo, count })
      return promise
    },
  })
  return { player, runs, state, tick: (ms) => t.mock.timers.tick(ms) }
}

test('Filtered groups include the requested visitor once and release the entire cast on switch', (t) => {
  const { player, runs } = setup(t)
  for (const actor of new Set(scenes.map((s) => s.actor))) {
    for (const mode of ['duet', 'trio']) {
      if (actor === 'georgy' && mode === 'trio') {
        assert.equal(previewCast(mode, actor), undefined)
        const before = runs.length
        player.start(mode, actor)
        assert.equal(runs.length, before)
        assert.equal(runs.at(-1).signal.aborted, false)
        continue
      }
      const previous = runs.at(-1)
      player.start(mode, actor)
      if (previous) assert.ok(previous.signal.aborted)
      const { scene, duo, count } = runs.at(-1)
      assert.equal(count, mode === 'trio' ? 3 : 2)
      const cast = [scene, duo]
      if (count === 3) cast.push(scenes.find((s) => s.actor === 'wind'))
      assert.equal(new Set(cast.map((s) => s.actor)).size, count)
      assert.ok(cast.some((s) => s.actor === actor))
      if (duo.actor !== 'wind') assert.ok(compatible(scene, duo))
    }
  }
  player.start('playlist')
  assert.ok(runs.at(-2).signal.aborted)
  assert.equal(runs.at(-1).count, 1)
  assert.equal(runs.at(-1).duo, undefined)
  player.cancel()
})

test('Rapid skips cancel immediately, and stale loads cannot advance the new scene', async (t) => {
  const { player, runs, state, tick } = setup(t)
  player.start('playlist')
  player.next()
  assert.ok(runs[0].signal.aborted)
  player.next()
  player.next()
  assert.equal(state.index, 3)
  tick(80)
  runs[0].resolve()
  await Promise.resolve()
  tick(3000)
  assert.deepEqual(
    runs.map((r) => r.scene),
    [scenes[0], scenes[3]],
  )
  assert.equal(runs[1].signal.aborted, false)
  player.next()
  player.stop()
  tick(120000)
  assert.equal(runs.length, 2)
  assert.equal(state.index, -1)
})

test('Next during the gap plays the upcoming scene and the playlist ends once', async (t) => {
  const { player, runs, state, tick } = setup(t)
  player.start('playlist')
  for (const [i, scene] of scenes.entries()) {
    assert.equal(runs[i].scene, scene)
    runs[i].resolve()
    await Promise.resolve()
    if (!i) {
      tick(700)
      assert.equal(state.index, 0)
      player.next()
      tick(80)
    } else tick(900)
  }
  tick(120000)
  assert.equal(runs.length, scenes.length)
  assert.equal(player.active, false)
  assert.equal(state.index, -1)
})

test('Hidden tab suspends autoplay, returning starts a full pause and cleanup prevents replay', async (t) => {
  const { player, runs, state, tick } = setup(t, 'often')
  player.start()
  tick(8000)
  assert.equal(runs.length, 1)
  state.ready = false
  player.stop()
  assert.ok(runs[0].signal.aborted)
  tick(120000)
  state.ready = true
  player.stop()
  tick(7999)
  assert.equal(runs.length, 1)
  tick(9001)
  assert.equal(runs.length, 2)
  player.cancel()
  runs[1].resolve()
  await Promise.resolve()
  tick(120000)
  assert.equal(runs.length, 2)
})

test('A stalled load releases the stage and advances only once', async (t) => {
  const { player, runs, tick } = setup(t)
  player.start('playlist')
  tick(scenes[0].duration + 20000)
  assert.ok(runs[0].signal.aborted)
  tick(900)
  runs[0].resolve()
  await Promise.resolve()
  tick(900)
  assert.equal(runs.length, 2)
  assert.equal(runs[1].scene, scenes[1])
  player.cancel()
})

test('Manual requests replace pending autoplay and never inherit the old playlist', async (t) => {
  const { player, runs, state, tick } = setup(t, 'normal')
  player.start()
  tick(3900)
  player.start('playlist')
  player.start('cat-paw')
  assert.ok(runs[0].signal.aborted)
  assert.equal(state.index, -1)
  assert.equal(runs[1].scene.id, 'cat-paw')
  tick(8000)
  assert.equal(runs.length, 2)
  runs[1].resolve()
  await Promise.resolve()
  tick(23999)
  assert.equal(runs.length, 2)
  tick(22001)
  assert.equal(runs.length, 3)
  assert.notEqual(runs[2].scene.actor, 'cat')
  player.cancel()
})

test('Progress can extend only the current scene and never the next visitor', (t) => {
  const { player, runs, tick } = setup(t, 'off')
  player.start('playlist')
  assert.ok(runs[0].requested)
  tick(14500)
  runs[0].keepAlive()
  tick(14500)
  assert.equal(runs[0].signal.aborted, false)
  player.next()
  tick(80)
  tick(scenes[1].duration)
  runs[0].keepAlive()
  tick(20000)
  assert.equal(runs[1].signal.aborted, true)
  tick(900)
  assert.equal(runs.length, 3)
  player.cancel()
})

test('a stalled manual import reports once, ambient and skipped requests stay quiet', (t) => {
  const { player, runs, state, tick } = setup(t, 'normal')
  player.start('cat-paw')
  player.start('keeper-tea')
  tick(100000)
  assert.equal(state.timeout.mock.callCount(), 1)
  assert.equal(state.timeout.mock.calls[0].arguments[0].id, 'keeper-tea')
  assert.equal(runs[0].following, undefined)
  player.start('playlist')
  assert.equal(runs.at(-1).following, scenes[1])
  runs.at(-1).onStage()
  tick(scenes[0].duration + 20000)
  assert.equal(state.timeout.mock.callCount(), 1)
  player.cancel()
})

test('a requested duet owns both arrivals, manual scenes and a playlist never inherit a partner', (t) => {
  const { player, runs, tick } = setup(t)
  player.start('duet')
  assert.equal(runs[0].scene.id, 'airmail-loop')
  assert.equal(runs[0].duo.id, 'cat-chase')
  player.start('keeper-window')
  assert.ok(runs[0].signal.aborted)
  assert.equal(runs[1].count, 1)
  assert.equal(runs[1].duo, undefined)
  runs[1].keepAlive(29000)
  runs[1].onStage()
  tick(33000)
  assert.equal(runs[1].signal.aborted, false)
  player.start('playlist')
  assert.ok(runs[1].signal.aborted)
  assert.equal(runs[2].count, 1)
  assert.equal(runs[2].duo, undefined)
  player.cancel()
})
