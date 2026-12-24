import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getEventListeners } from 'node:events'
import { setImmediate } from 'node:timers/promises'
import { channelFaces, matchFaces, preload, winter } from '../src/games/faces.js'

const face = (name, id = name) => ({ name, key: 'twitch_' + id, image: '/emotes/' + id })
const globals = Array.from({ length: 15 }, (_, i) => face('global' + i))
const channel = Array.from({ length: 17 }, (_, i) => face('wlgFace' + i))

function controlledRound(t, game, channelCount) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const controller = new AbortController()
  const pending = new Map()
  const catalog = [...channel.slice(0, channelCount), ...globals.slice(0, 14 - channelCount)]
  const prepare = preload(catalog, {
    game,
    signal: controller.signal,
    emote(src) {
      const request = Promise.withResolvers()
      pending.set(src, request)
      return request.promise
    },
  })
  const result = prepare(game)
  let finished = false
  function finish() {
    finished = true
  }
  result.then(finish, finish)
  return {
    controller,
    result,
    async load(items) {
      for (const item of items) pending.get(item.image).resolve(item.image)
      await setImmediate()
    },
    async fail(item) {
      pending.get(item.image).reject(Error('Missing'))
      await setImmediate()
    },
    async tick(ms, expected) {
      t.mock.timers.tick(ms)
      await setImmediate()
      assert.equal(finished, expected)
      if (finished) assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
    },
  }
}

test('channel rotation happens before the download limit and leaves the catalog untouched', () => {
  const catalog = Object.freeze([...globals, ...channel])
  const first = channelFaces(catalog, 14, () => 0.999)
  const rotated = channelFaces(catalog, 14, () => 0)
  assert.deepEqual(first, channel.slice(0, 14))
  assert.deepEqual(rotated, channel.slice(1, 15))
  assert.deepEqual(channelFaces(catalog, 0), [])
  assert.deepEqual(
    channelFaces(catalog, 19, () => 0.999),
    [...channel, ...globals.slice(0, 2)],
  )
})

test('new static IDs supersede saved names and shared URLs keep their channel identity', () => {
  const fresh = face('wlgParty', 'new')
  const catalog = [
    face('wlgParty', 'old'),
    fresh,
    face('other', 'new'),
    { ...face('wlgParty', 'gif'), animated: true },
    { ...face('wlgParty', 'hidden'), hidden: true },
    { ...face('wlgLocal'), key: 'toy1' },
    { ...face('wlgMissing'), image: '' },
  ]
  assert.deepEqual(channelFaces(catalog), [fresh])
})

for (const game of ['memory', 'snake']) {
  const needed = game === 'memory' ? 8 : 10
  test(game + ' gives late channel faces a single 80 ms window after reaching quorum', async (t) => {
    const round = controlledRound(t, game, 2)
    await round.load(globals.slice(0, needed - 1))
    await round.tick(100, false)
    await round.load([globals[needed - 1]])
    await round.tick(79, false)
    await round.load([channel[0], globals[needed]])
    await round.tick(0, false)
    await round.tick(1, true)
    const faces = await round.result
    assert.equal(faces[0].name, channel[0].name)
    await round.load([channel[1]])
    assert.ok(!faces.some((item) => item.name === channel[1].name))
  })

  test(game + ' starts as soon as the board can be all channel faces', async (t) => {
    const round = controlledRound(t, game, needed + 1)
    await round.load([...channel.slice(0, needed - 1), globals[0]])
    await round.tick(1, false)
    await round.load([channel[needed - 1]])
    await round.tick(0, true)
    assert.ok((await round.result).slice(0, needed).every((item) => item.name.startsWith('wlg')))
  })

  test(game + ' selects channel faces before requesting images and on replay', async () => {
    const requests = []
    const prepare = preload([...globals, ...channel], {
      game,
      emote: async (src) => requests.push(src),
    })
    assert.equal(requests.length, 14)
    assert.equal(new Set(requests).size, 14)
    assert.ok(requests.every((src) => src.startsWith('/emotes/wlg')))
    for (let round = 0; round < 2; round++) {
      const faces = await prepare(game)
      assert.equal(new Set(faces.map((item) => item.image)).size, 10)
      assert.ok(faces.every((item) => requests.includes(item.image)))
    }
  })
}

test('the 950 ms absolute deadline wins even when globals finish at 949 ms', async (t) => {
  const round = controlledRound(t, 'memory', 1)
  await round.tick(949, false)
  await round.load(globals.slice(0, 8))
  await round.tick(0, false)
  await round.tick(1, true)
})

test('failure of the last pending channel face ends the wait despite pending globals', async (t) => {
  const round = controlledRound(t, 'memory', 1)
  await round.load(globals.slice(0, 8))
  await round.tick(1, false)
  await round.fail(channel[0])
  await round.tick(0, true)
})

test('cancellation during the extra wait is immediate even when the loader ignores abort', async (t) => {
  const round = controlledRound(t, 'snake', 1)
  await round.load(globals.slice(0, 10))
  await round.tick(1, false)
  round.controller.abort()
  await assert.rejects(round.result, { name: 'AbortError' })
  await round.tick(0, true)
  await round.load([channel[0]])
  await round.tick(950, true)
})

test('disabled Twitch entries cannot masquerade as local ornaments', async () => {
  const disabled = { ...face('Twitch'), hidden: true, image: '/art/toy1.webp' }
  const requests = []
  const prepare = preload([disabled], {
    game: 'memory',
    emote: async (src) => requests.push(src),
  })
  assert.equal((await prepare('memory'))[0].name, 'toy1')
  assert.deepEqual(requests, [])
})

test('match keeps winter order, replaces old IDs and fills only missing slots with toys', async () => {
  const fresh = face(winter[0], 'new')
  const catalog = [
    ...channel,
    face(winter[3]),
    { ...face(winter[2]), hidden: true },
    face(winter[1]),
    face(winter[0]),
    fresh,
  ]
  const requests = []
  const prepare = preload(catalog, {
    game: 'match',
    emote: async (src) => requests.push(src),
  })
  const expected = [fresh.image, face(winter[1]).image, '/art/toy3.webp', face(winter[3]).image]
  assert.deepEqual(requests, [expected[0], expected[1], expected[3]])
  for (const items of [catalog, await prepare('match')]) {
    assert.deepEqual(
      matchFaces(items).map((item) => item.image),
      expected,
    )
  }
})
