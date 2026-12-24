import { test } from 'node:test'
import assert from 'node:assert/strict'
import { arcadeTracks, createArcadeMusic } from '../src/music/arcadeMusic.js'
import { kinds } from '../shared/arcade.mjs'

function setup(t, options = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const prefs = new Map([['arcade-sounds', 'on']])
  const players = []
  const events = []
  let hidden = false
  let tree = true
  const config = {
    hidden: () => hidden,
    storage: {
      getItem: (key) => prefs.get(key),
      setItem: (key, value) => prefs.set(key, value),
    },
    positions: new Map(),
    available: kinds,
    host: (title) => {
      events.push(title)
      tree = !title && !hidden
    },
    createAudio() {
      const player = {
        paused: true,
        readyState: 0,
        duration: 360,
        currentTime: 0,
        starts: 0,
        play() {
          player.starts++
          player.overlap = tree || players.some((other) => other !== player && !other.paused)
          player.paused = false
          player.onplay()
          if (player.blocked) return player.blocked
          if (!player.readyState) {
            player.readyState = 4
            player.onloadedmetadata()
          }
          player.onplaying()
          return Promise.resolve()
        },
        pause() {
          player.paused = true
          player.onpause?.()
        },
        removeAttribute(key) {
          delete player[key]
        },
        load() {
          player.released = true
        },
      }
      players.push(player)
      options.prepare?.(player)
      return player
    },
    ...options,
  }
  const music = createArcadeMusic(config)
  t.after(() => music.leave())
  return {
    music,
    config,
    players,
    prefs,
    events,
    hide(value) {
      hidden = value
      music.visibility()
    },
  }
}

test('music defaults off independently of effects and the menu never requests audio', (t) => {
  const { music, config, players, prefs, events } = setup(t)
  assert.equal(music.getStatus(), 'off')
  music.enter('memory')
  music.leave()
  music.toggle()
  assert.equal(music.getStatus(), 'ready')
  assert.equal(prefs.get('arcade-music'), 'on')
  assert.equal(createArcadeMusic(config).getStatus(), 'ready')
  assert.deepEqual(players, [])
  assert.deepEqual(events, [])
  music.toggle()
  assert.equal(prefs.get('arcade-music'), 'off')
  assert.equal(prefs.get('arcade-sounds'), 'on')
})

test('only the selected track streams, loops and continues through replays', (t) => {
  const { music, players, events } = setup(t)
  assert.ok(arcadeTracks.every((kind) => kinds.includes(kind)))
  assert.equal(new Set(arcadeTracks).size, arcadeTracks.length)
  music.toggle()
  for (const [i, kind] of kinds.entries()) {
    music.enter(kind, 'Game ' + kind)
    const player = players[i]
    assert.equal(player.src, '/music/arcade/' + kind + '.mp3')
    assert.ok(player.loop && player.volume > 0 && player.volume < 1)
    assert.equal(player.overlap, false)
    player.currentTime = 87 + i
    music.enter(kind)
    assert.equal(players.length, i + 1)
    assert.equal(player.starts, 1)
    assert.equal(player.currentTime, 87 + i)
    if (i) assert.ok(players[i - 1].released)
  }
  music.leave()
  assert.equal(events.at(-1), null)
  assert.equal(events.filter((event) => !event).length, 1)
  assert.ok(players.every((p) => p.paused && p.released && !p.src))
})

test('enabling in a game, muting, switching and reopening restore separate playheads', (t) => {
  const { music, config, players } = setup(t)
  music.enter('snake')
  music.toggle()
  players[0].currentTime = 122.5
  music.toggle()
  assert.ok(players[0].released)
  music.toggle()
  assert.equal(players[1].currentTime, 122.5)
  music.enter('catch')
  players[2].currentTime = 53
  music.leave()
  const reopened = createArcadeMusic(config)
  reopened.enter('snake')
  assert.equal(players[3].currentTime, 122.5)
  reopened.enter('catch')
  assert.equal(players[4].currentTime, 53)
  reopened.leave()
})

test('hidden tabs pause once, resume the same track and never resume after leaving', (t) => {
  const { music, players, hide, events } = setup(t)
  music.toggle()
  music.enter('lights')
  players[0].currentTime = 24
  hide(true)
  hide(true)
  t.mock.timers.tick(20000)
  assert.ok(players[0].paused)
  assert.equal(music.getStatus(), 'paused')
  hide(false)
  hide(false)
  assert.equal(players[0].starts, 2)
  assert.equal(players[0].currentTime, 24)
  assert.equal(players[0].overlap, false)
  hide(true)
  music.leave()
  hide(false)
  assert.equal(events.at(-1), null)
  assert.equal(players[0].starts, 2)
  assert.equal(music.getStatus(), 'ready')
})

test('a headset pause survives a tab switch without waking either player', (t) => {
  const { music, players, hide, events } = setup(t)
  music.toggle()
  music.enter('snake')
  players[0].pause()
  hide(true)
  hide(false)
  assert.equal(music.getStatus(), 'paused')
  assert.equal(players[0].starts, 1)
  assert.deepEqual(events, ['snake'])
})

test('muting while a play request is pending cancels the download and any later rejection', async (t) => {
  const pending = Promise.withResolvers()
  const { music, players, events } = setup(t, {
    prepare(player) {
      player.blocked = pending.promise
    },
  })
  music.toggle()
  music.enter('match')
  assert.equal(music.getStatus(), 'loading')
  music.toggle()
  pending.reject(Error('cancelled'))
  await Promise.resolve()
  t.mock.timers.tick(16000)
  assert.equal(music.getStatus(), 'off')
  assert.ok(players[0].released && !players[0].src)
  assert.deepEqual(events, ['match', null])
})

test('autoplay rejection releases the tree, and a fresh gesture can retry', async (t) => {
  let denied = true
  const { music, events, players } = setup(t, {
    prepare(player) {
      if (denied) player.blocked = Promise.reject(new DOMException('Denied', 'NotAllowedError'))
    },
  })
  music.toggle()
  music.enter('memory')
  await Promise.resolve()
  assert.equal(music.getStatus(), 'error')
  assert.deepEqual(events, ['memory', null])
  assert.ok(players[0].released)
  denied = false
  music.toggle()
  assert.equal(music.getStatus(), 'playing')
  assert.ok(!players[1].overlap)
})

test('late failures, decoding errors and stalled streams cannot interfere with the next track', async (t) => {
  const pending = Promise.withResolvers()
  const { music, players, events } = setup(t, {
    prepare(player) {
      if (players.length === 1) player.blocked = pending.promise
    },
  })
  music.toggle()
  music.enter('snow')
  const stale = players[0].onerror
  music.enter('match')
  players[0].error = {}
  stale()
  pending.reject(Error('old play'))
  await Promise.resolve()
  assert.equal(music.getStatus(), 'playing')
  assert.equal(events.at(-1), 'match')
  players[1].error = {}
  players[1].onerror()
  assert.equal(events.at(-1), null)
  assert.equal(music.getStatus(), 'error')
  music.toggle()
  players[2].onwaiting()
  t.mock.timers.tick(15000)
  assert.equal(music.getStatus(), 'error')
  assert.equal(events.at(-1), null)
  assert.ok(players.every((player) => player.released))
})

test('a missing track never pauses the gramophone or requests an unknown URL', (t) => {
  const { music, players, events } = setup(t, { available: ['snake'] })
  music.toggle()
  music.enter('match')
  assert.equal(music.getStatus(), 'unavailable')
  assert.deepEqual(players, [])
  assert.deepEqual(events, [])
  music.enter('snake')
  assert.equal(music.getStatus(), 'playing')
  music.enter('../unknown')
  assert.ok(players[0].released)
  assert.deepEqual(events, ['snake', null])
})
