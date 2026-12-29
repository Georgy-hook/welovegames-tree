import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { setImmediate } from 'node:timers/promises'
import { playDuelHit } from '../src/games/arcadeCues.js'
import { createArcadeSounds } from '../src/games/arcadeSounds.js'
import { listenForEffects } from '../src/music/effects.js'
import { clips } from '../src/music/fxClips.js'
import { lightFeedback, playLampChanges } from '../src/games/lightsFeedback.js'
import { matchSamples, playMatch } from '../src/games/matchFeedback.js'
import { effectsBus } from '../src/music/mix.js'

// Keep the real mixer, activation gestures and HTTP cancellation. The
// device records each source at its scheduled time on the audio clock.
function player(t) {
  let now = 1000
  let device
  const voices = []
  t.mock.method(performance, 'now', () => now)
  const ports = {
    connect(to) {
      this.to = to
    },
    disconnect() {},
  }
  class AudioContext extends EventTarget {
    state = 'running'
    outputLatency = 0.024
    get currentTime() {
      return now / 1000
    }
    async resume() {
      device = this
      this.state = 'running'
    }
    async suspend() {
      this.state = 'suspended'
    }
    async decodeAudioData(bytes) {
      return { path: new TextDecoder().decode(bytes), duration: 0.45 }
    }
    createGain() {
      const gain = {
        setTargetAtTime(target, at, timeConstant) {
          this.ramp = { target, at, timeConstant }
        },
        cancelScheduledValues() {},
      }
      return { ...ports, gain }
    }
    createStereoPanner() {
      return { ...ports, pan: {} }
    }
    createBufferSource() {
      return {
        ...ports,
        context: this,
        playbackRate: {},
        start(at, offset, duration) {
          this.at = Math.round(at * 1000)
          this.clip = [offset, duration]
          this.volume = this.to.gain.value
          this.pan = this.to.to.pan?.value ?? 0
          this.bus = this.pan ? this.to.to.to : this.to.to
          voices.push(this)
        },
        stop(at) {
          this.stopped = true
          this.stoppedAt = at
          this.onended()
        },
      }
    }
  }
  const saved = new Map()
  const events = new EventEmitter()
  globalThis.window = {
    AudioContext,
    localStorage: { getItem: (key) => saved.get(key) },
    matchMedia: () => ({ matches: false }),
    addEventListener: events.on.bind(events),
    removeEventListener: events.off.bind(events),
  }
  globalThis.document = Object.assign(new EventTarget(), {
    hidden: false,
    documentElement: { dataset: {} },
    hasFocus: () => false,
  })
  const leave = listenForEffects()
  const sound = createArcadeSounds()
  t.after(() => {
    sound.stop()
    leave()
    if (device) {
      device.state = 'closed'
      device.dispatchEvent(new Event('statechange'))
    }
    delete globalThis.window
    delete globalThis.document
  })
  return {
    sound,
    voices,
    unlock: () => events.emit('keydown', { type: 'keydown', isTrusted: true }),
    step: (ms) => (now += ms),
    mute(key, off) {
      saved.set(key, off ? 'off' : 'on')
      events.emit('storage', { key })
    },
  }
}

test('only an audible duel loads its four clips, cancels transfers and retries failed clips on replay', async (t) => {
  const requests = []
  let hold = true
  let fail = true
  t.mock.method(globalThis, 'fetch', async (path, { signal }) => {
    if (path === '/sounds/winter.mp3') return new Response(path)
    requests.push({ path, signal })
    if (hold)
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
    if (fail && path === '/sounds/duel-gust.mp3') return new Response('', { status: 503 })
    return new Response(path)
  })
  const { sound, voices, step, mute, unlock } = player(t)
  sound.prepare('snow')
  assert.equal(requests.length, 0)
  unlock()
  sound.play('snowball')
  assert.equal(requests.length, 4)
  sound.stop()
  assert.ok(requests.every(({ signal }) => signal.aborted))
  sound.prepare('match')
  assert.deepEqual(
    requests
      .splice(4)
      .map(({ path }) => path)
      .sort(),
    matchSamples.map((name) => '/sounds/' + name + '.mp3').sort(),
  )
  for (const key of ['giftSound', 'arcade-sounds']) {
    mute(key, true)
    sound.prepare('snow')
    mute(key, false)
  }
  assert.equal(requests.length, 4)
  hold = false
  sound.prepare('snow')
  assert.deepEqual(
    requests
      .slice(4)
      .map(({ path }) => path)
      .sort(),
    ['bets', 'casino', 'gust', 'syberia'].map((topic) => '/sounds/duel-' + topic + '.mp3'),
  )
  await setImmediate()
  for (let i = 0; i < 2; i++) {
    playDuelHit(sound.play, 'gust', 1)
    await setImmediate()
    step(700)
  }
  assert.deepEqual(
    voices.map((voice) => voice.clip),
    [clips.hit, clips.hit],
  )
  assert.equal(requests.length, 8)
  fail = false
  sound.prepare('snow')
  await setImmediate()
  assert.equal(requests.length, 9)
  assert.equal(requests.at(-1).path, '/sounds/duel-gust.mp3')
  playDuelHit(sound.play, 'gust', 1)
  await setImmediate()
  assert.equal(voices.at(-2).buffer.path, '/sounds/duel-gust.mp3')
  assert.ok(voices.at(-1).volume < voices[0].volume)
})

test('impacts share the arcade bus, follow the throw and retire on mute, drill exit or a late wake', async (t) => {
  const requests = t.mock.method(globalThis, 'fetch', async (path) => new Response(path))
  const { sound, voices, step, mute, unlock } = player(t)
  unlock()
  sound.prepare('snow')
  await setImmediate()
  const downloads = requests.mock.callCount()
  const board = { kind: 'snow', turn: 1, mine: 0, theirs: 0, target: 0 }
  const won = { ...board, target: -1, hitCell: 0, hit: true, mine: 1, received: performance.now() }
  sound.update(board, won)
  sound.update(won, { ...won, replaced: true })
  await setImmediate()
  assert.equal(voices.length, 2)
  const [bets, snow] = voices
  assert.equal(bets.buffer.path, '/sounds/duel-bets.mp3')
  assert.equal(bets.at, won.received + 90 - 24)
  assert.equal(bets.pan, -0.25)
  assert.equal(bets.bus, effectsBus(bets.context, 'arcade'))
  assert.equal(snow.at, bets.at)
  assert.deepEqual(snow.clip, clips.hit)
  assert.ok(snow.volume < bets.volume)
  step(700)
  const next = { ...board, turn: 2, target: 8 }
  sound.update(next, { ...next, target: -1, hitCell: 8, hit: false, theirs: 1 })
  await setImmediate()
  const rival = voices.at(-2)
  assert.equal(rival.buffer.path, '/sounds/duel-casino.mp3')
  assert.equal(rival.pan, 0.25)
  assert.ok(rival.volume > 0 && rival.volume < bets.volume)

  mute('arcade-sounds', true)
  assert.ok(voices.every((v) => v.stopped))
  mute('arcade-sounds', false)
  sound.prepare('snow')
  document.documentElement.dataset.motion = 'off'
  const drill = new AbortController()
  playDuelHit(sound.play, 'gust', 1, { volume: 0.52, signal: drill.signal })
  await setImmediate()
  assert.equal(voices.at(-2).buffer.path, '/sounds/duel-gust.mp3')
  assert.equal(voices.at(-2).at, performance.now())
  drill.abort()
  assert.ok(voices.every((v) => v.stopped))
  const heard = voices.length
  step(700)
  playDuelHit(sound.play, 'syberia', 1)
  step(300) // delayed resume
  await setImmediate()
  playDuelHit(sound.play, 'syberia', 1)
  sound.stop()
  await setImmediate()
  assert.equal(voices.length, heard)
  assert.equal(requests.mock.callCount(), downloads)
})

test('switching from snow to the sled uses the shown gift, one voice per catch and a clean replay', async (t) => {
  const paths = []
  let failed = true
  t.mock.method(globalThis, 'fetch', async (path) => {
    paths.push(path)
    if (failed && path === '/sounds/catch-pizza.mp3') return new Response('', { status: 503 })
    return new Response(path)
  })
  const { sound, voices, step, mute, unlock } = player(t)
  unlock()
  sound.prepare('snow')
  await setImmediate()
  assert.ok(paths.every((path) => !path.includes('catch-')))
  sound.prepare('catch')
  const pickup = async (wave, flavor, event = 'gift') => {
    const state = {
      kind: 'catch',
      landed: 1,
      lane: 2,
      flavor,
      wave,
      event,
      delta: 0,
      received: performance.now(),
    }
    sound.update({ ...state, wave: wave - 1 }, state)
    sound.update(state, { ...state, ack: 42 })
    await setImmediate()
  }
  await pickup(1, 'twitch') // not decoded yet
  assert.deepEqual(voices.at(-1).clip, clips.catch)
  await setImmediate()
  for (const [wave, flavor] of [
    [2, 'pizza'],
    [3, 'pizza'],
    [4, 'dodo'],
    [5, 'twitch'],
    [48, 'gg'],
  ]) {
    step(602)
    await pickup(wave, flavor, wave % 4 === 0 ? 'bonus' : 'gift')
    const current = voices.at(-1)
    assert.equal(current.pan, -0.18)
    assert.equal(current.bus, effectsBus(current.context, 'arcade'))
    assert.equal(voices.filter((v) => !v.stopped).length, 1)
    if (flavor === 'pizza') assert.deepEqual(current.clip, clips.catch)
    else assert.equal(current.buffer.path, '/sounds/catch-' + flavor + '.mp3')
  }
  assert.equal(voices.length, 6)
  assert.ok(voices.at(-1).playbackRate.value > 1)
  const downloads = () => paths.filter((path) => path.includes('catch-'))
  assert.equal(downloads().length, 4)
  mute('arcade-sounds', true)
  assert.ok(voices.every((v) => v.stopped))
  sound.prepare('catch')
  await pickup(1, 'twitch')
  assert.equal(voices.length, 6)
  assert.equal(downloads().length, 4)
  mute('arcade-sounds', false)
  failed = false
  sound.prepare('catch')
  await setImmediate()
  assert.deepEqual(downloads().slice(4), ['/sounds/catch-pizza.mp3'])
  await pickup(1, 'pizza')
  assert.equal(voices.at(-1).buffer.path, '/sounds/catch-pizza.mp3')
  sound.stop()
  assert.ok(voices.every((voice) => voice.stopped))
})

test('lights group a cross, separate close taps, and release the running spark on mute or exit', async (t) => {
  const paths = []
  t.mock.method(globalThis, 'fetch', async (path) => {
    if (path !== '/sounds/winter.mp3') paths.push(path)
    return new Response(path)
  })
  const { sound, voices, step, mute, unlock } = player(t)
  unlock()
  mute('arcade-sounds', true)
  sound.prepare('lights')
  assert.deepEqual(paths, [])
  mute('arcade-sounds', false)
  sound.prepare('lights')
  await setImmediate()
  assert.equal(paths.length, 4)
  const state = { kind: 'lights', id: 'a', level: 3, size: 4, turn: 7 }
  const cross = ['off', 'off', 'on', 'on']
  playLampChanges(sound.play, cross, state)
  await setImmediate()
  const [off, on] = voices
  assert.equal(voices.length, 2)
  assert.equal(off.buffer.path, '/sounds/lights-off.mp3')
  assert.equal(on.buffer.path, '/sounds/lights-on.mp3')
  assert(off.pan < 0 && on.pan > 0)
  assert.equal(on.at - off.at, 44)
  assert.equal(on.bus, effectsBus(on.context, 'arcade'))
  step(15)
  playLampChanges(sound.play, cross, state)
  await setImmediate()
  assert.equal(voices.length, 2)
  step(70)
  playLampChanges(sound.play, ['on'], state)
  await setImmediate()
  assert.equal(voices.length, 3, 'a new gesture 85 ms later is distinct, even after a delayed attack')
  assert(voices[1].stopped && !voices[0].stopped)
  step(50)
  const win = {
    ...state,
    turn: 8,
    lamps: Array(16).fill(true),
    action: 'clear',
    result: 'win',
    end: 0,
    received: performance.now(),
  }
  const lightFx = lightFeedback(state, win)
  sound.update(state, { ...win, lightFx, result: undefined, finishing: true })
  await setImmediate()
  const finale = voices.at(-1)
  assert.equal(finale.buffer.path, '/sounds/lights-finale.mp3')
  assert.equal(finale.at, performance.now() + lightFx.wave.start - 24)
  mute('arcade-sounds', true)
  assert(voices.every((v) => v.stopped))
  sound.stop()
  mute('arcade-sounds', false)
  sound.prepare('lights')
  assert.equal(paths.length, 4)
  step(500)
  const next = { ...win, result: undefined, blocked: true, received: performance.now() }
  sound.update(state, { ...next, lightFx: lightFeedback(state, next) })
  await setImmediate()
  assert.equal(voices.at(-1).buffer.path, '/sounds/lights-wave.mp3')
  sound.stop()
  assert(voices.at(-1).stopped)
})

test('a missing bulb sample falls back without replacing the other attack', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    async (path) => new Response(path, { status: path.endsWith('lights-off.mp3') ? 404 : 200 }),
  )
  const { sound, voices, unlock } = player(t)
  unlock()
  sound.prepare('lights')
  await setImmediate()
  playLampChanges(sound.play, ['off', 'on'], { level: 1, size: 3 })
  await setImmediate()
  assert.equal(voices.length, 2)
  assert.deepEqual(voices[0].clip, clips.switch)
  assert.equal(voices[1].buffer.path, '/sounds/lights-on.mp3')
})

test('match effects share a channel, crossfade consecutive bursts and cancel a queued landing on mute', async (t) => {
  const paths = []
  t.mock.method(globalThis, 'fetch', async (path) => {
    if (path !== '/sounds/winter.mp3') paths.push(path)
    return new Response(path)
  })
  const { sound, voices, step, mute, unlock } = player(t)
  unlock()
  mute('arcade-sounds', true)
  sound.prepare('match')
  assert.deepEqual(paths, [])
  mute('arcade-sounds', false)
  sound.prepare('match')
  await setImmediate()
  assert.equal(paths.length, 5)
  const clear = async (group, tier, final = false) => {
    playMatch(
      sound.play,
      { group, face: 2, size: group.length, tier, final },
      { received: performance.now(), end: 5000 },
    )
    await setImmediate()
  }
  const miss = () => sound.play('miss', { scatter: 'miss', volume: 0.8, pan: 0.19 })
  miss()
  miss()
  await setImmediate()
  assert.equal(voices.length, 1)
  assert.equal(voices[0].buffer.path, '/sounds/match-miss.mp3')
  step(120)
  await clear([0, 1, 6, 7, 12, 13, 18, 19, 24, 25], 3)
  const [, big, land] = voices
  assert.equal(big.buffer.path, '/sounds/match-shower.mp3')
  assert.equal(land.buffer.path, '/sounds/match-fall.mp3')
  assert.equal(land.at - big.at, 192 - 24)
  assert.equal(big.bus, effectsBus(big.context, 'arcade'))
  assert(big.pan < 0 && land.pan < 0)
  step(220)
  await clear([4, 5, 11], 1)
  assert.equal(voices.length, 5)
  assert(big.stopped && land.stopped)
  assert(voices[3].pan > 0)
  assert.equal(voices[3].buffer.path, '/sounds/match-pop.mp3')
  mute('arcade-sounds', true)
  assert(voices.every((v) => v.stopped))
  mute('arcade-sounds', false)
  sound.prepare('match')
  step(300)
  await clear([0, 1, 2, 3, 4, 5], 2, true)
  assert.equal(voices.length, 6)
  assert.equal(voices.at(-1).buffer.path, '/sounds/match-burst.mp3')
  assert.equal(paths.length, 5)
})

test('a missing match clip uses only its own fallback and a stale move cannot leave a delayed knock', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    async (path) => new Response(path, { status: path.endsWith('match-pop.mp3') ? 404 : 200 }),
  )
  const { sound, voices, unlock, step } = player(t)
  unlock()
  sound.prepare('match')
  await setImmediate()
  const fx = { group: [0, 1, 2], face: 1, size: 3, tier: 1 }
  const g = { received: performance.now(), end: 5000 }
  playMatch(sound.play, fx, g)
  await setImmediate()
  assert.deepEqual(voices[0].clip, clips.pop)
  assert.equal(voices[1].buffer.path, '/sounds/match-fall.mp3')
  step(160)
  playMatch(sound.play, fx, g)
  await setImmediate()
  assert.equal(voices.length, 2)
})

test('memory staggers paper flips without silencing the last pair, holds the device and respects mute', async (t) => {
  const paths = []
  t.mock.method(globalThis, 'fetch', async (path) => {
    if (path !== '/sounds/winter.mp3') paths.push(path)
    return new Response(path)
  })
  const { sound, voices, step, mute, unlock } = player(t)
  unlock()
  mute('arcade-sounds', true)
  sound.prepare('memory')
  assert.deepEqual(paths, [])
  mute('arcade-sounds', false)
  sound.prepare('memory')
  await setImmediate()
  const start = { id: 'm', kind: 'memory', turn: 1, cards: [3, 0, 0, 0], first: 0, pairs: 1 }
  const pair = {
    ...start,
    turn: 2,
    cards: [3, 3, 0, 0],
    first: null,
    pairs: 2,
    streak: 2,
    received: performance.now(),
  }
  sound.update(start, pair)
  await setImmediate()
  const [flip, match] = voices
  assert.equal(flip.buffer.path, '/sounds/memory-flip.mp3')
  assert.equal(match.buffer.path, '/sounds/memory-double.mp3')
  assert.equal(match.at - flip.at, 115 - 24, 'device output latency is compensated')
  assert.equal(match.bus, effectsBus(match.context, 'arcade'))
  assert.ok(flip.pan < 0 && match.pan < 0)
  step(10)
  const first = { ...pair, first: 3, cards: [3, 3, 0, 1], received: performance.now() }
  sound.update(pair, first)
  await setImmediate()
  const next = voices.at(-1)
  assert.equal(next.buffer.path, flip.buffer.path)
  assert.ok(next.at > flip.at && next.pan > 0 && next.volume < flip.volume)
  step(12)
  const preview = { ...first, hint: 2, received: performance.now() }
  sound.update(first, preview)
  await setImmediate()
  assert.equal(voices.length, 4)
  assert.ok(flip.stopped && !match.stopped && !next.stopped)
  assert.ok(voices[3].at > next.at)
  step(100)
  const last = {
    ...preview,
    first: null,
    turn: 3,
    pairs: 3,
    streak: 3,
    cards: [3, 3, 1, 1],
    hint: null,
    received: performance.now(),
    finishing: true,
    end: 0,
  }
  sound.update(preview, last)
  await setImmediate()
  assert.equal(voices.length, 5)
  assert.equal(voices.at(-1).buffer.path, '/sounds/memory-triple.mp3')
  assert.equal(voices.at(-1).at, performance.now())
  mute('arcade-sounds', true)
  assert.ok(voices.every((v) => v.stopped))
  sound.stop()
  mute('arcade-sounds', false)
  sound.prepare('memory')
  assert.equal(paths.length, 6, 'replay uses the decoded samples')
  sound.stop()
})

test('memory uses the ordinary cue for a missing recording, never for a muted confirmation', async (t) => {
  t.mock.method(globalThis, 'fetch', async (path) =>
    path.endsWith('memory-miss.mp3') ? new Response('', { status: 404 }) : new Response(path),
  )
  const { sound, voices, unlock } = player(t)
  unlock()
  sound.prepare('memory')
  await setImmediate()
  const first = { id: 'm', kind: 'memory', turn: 0, first: 1, cards: [0, 1], pairs: 0 }
  const last = {
    ...first,
    first: null,
    cards: [2, 1],
    turn: 1,
    streak: 0,
    finishing: true,
    received: performance.now(),
    end: 0,
  }
  sound.update(first, { ...last, silent: true })
  await setImmediate()
  assert.equal(voices.length, 0)
  sound.update(first, last)
  await setImmediate()
  assert.equal(voices.length, 2)
  assert.equal(voices[0].buffer.path, '/sounds/memory-flip.mp3')
  assert.deepEqual(voices[1].clip, clips.miss)
  sound.stop()
  assert.ok(voices.every((v) => v.stopped))
})

test('snake plays each confirmed pickup once and fades the previous tail at medal speed', async (t) => {
  const paths = []
  t.mock.method(globalThis, 'fetch', async (path) => {
    if (path !== '/sounds/winter.mp3') paths.push(path)
    return new Response(path)
  })
  const { sound, voices, step, mute, unlock } = player(t)
  unlock()
  mute('arcade-sounds', true)
  sound.prepare('snake')
  assert.deepEqual(paths, [])
  mute('arcade-sounds', false)
  sound.prepare('snake')
  await setImmediate()
  // value describes the next food. The eighth meal is ordinary, the ninth gold.
  const pickups = [
    ['eat', { grew: true, count: 8, value: 5 }],
    ['gold', { grew: true, count: 9, value: 3 }],
    ['shield', { picked: 'shield' }],
    ['save', { saved: true }],
    ['snow', { picked: 'snow' }],
    ['leaf', { picked: 'leaf' }],
  ]
  let board = { kind: 'snake', id: 'a', tick: 40, count: 7, value: 3, dir: 1, medal: true }
  const frame = (change) => ({
    ...board,
    tick: board.tick + 1,
    received: performance.now(),
    grew: false,
    saved: false,
    picked: null,
    ...change,
  })
  for (const [name, event] of pickups) {
    const next = frame(event)
    const previous = voices.at(-1)
    sound.update(board, next, 0)
    await setImmediate()
    const current = voices.at(-1)
    assert.ok(current, name)
    assert.equal(current.buffer.path, '/sounds/snake-' + name + '.mp3')
    assert.equal(current.bus, effectsBus(current.context, 'arcade'))
    assert.equal(voices.filter((v) => !v.stopped).length, 1)
    if (previous) {
      const ramp = previous.to.gain.ramp
      assert.equal(ramp.target, 0)
      assert.equal(ramp.at, previous.context.currentTime)
      assert.ok(ramp.timeConstant > 0 && previous.stoppedAt > ramp.at)
    }
    // Arrive outside the mixer's short same-sample debounce.
    step(100)
    sound.update(next, { ...next, ack: 42, received: performance.now() }, 0)
    await setImmediate()
    assert.equal(voices.at(-1), current)
    assert.ok(!current.stopped)
    step(90)
    board = next
  }
  // Neither half of a meal confirmation alone should trigger a pickup.
  for (const change of [{ count: 10 }, { grew: true }, { picked: 'shield', dir: 2, silent: true }]) {
    const next = frame(change)
    sound.update(board, next, 0)
    await setImmediate()
    assert.equal(voices.length, pickups.length)
    step(190)
    board = next
  }
  assert.deepEqual(paths.sort(), pickups.map(([name]) => '/sounds/snake-' + name + '.mp3').sort())
  mute('arcade-sounds', true)
  assert.ok(voices.every((v) => v.stopped))
  mute('arcade-sounds', false)
})

async function timedSnake(t, load = async (path) => new Response(path)) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(globalThis, 'fetch', load)
  const { sound, voices, step: advanceClock, unlock } = player(t)
  // Let the device's idle timer retire after player cleanup, before the
  // next mock clock can reuse the same timer ID.
  t.after(() => t.mock.timers.runAll())
  unlock()
  sound.prepare('snake')
  await setImmediate()
  return {
    sound,
    voices,
    step(ms) {
      advanceClock(ms)
      t.mock.timers.tick(ms)
    },
  }
}

test('only an active audible rink keeps the device awake between separated contacts', async (t) => {
  const { sound, voices, step } = await timedSnake(t)
  const board = { kind: 'snake', dir: 0, count: 0, tick: 0, id: 'rink' }
  sound.update(null, board, 0)
  step(600)
  const next = { ...board, tick: 1, count: 1, grew: true, received: performance.now() }
  sound.update(board, next, 0)
  await setImmediate()
  const [voice] = voices
  assert(voice)
  voice.onended()
  step(1500)
  assert.equal(voice.context.state, 'running')
  sound.stop()
  step(100)
  assert.equal(voice.context.state, 'suspended')
})

test('missing snake clips use winter at contact and a replay retires pending pickups', async (t) => {
  let failed = true
  const missing = ['/sounds/snake-gold.mp3', '/sounds/snake-leaf.mp3']
  const requests = []
  const { sound, voices, step } = await timedSnake(t, async (path) => {
    requests.push(path)
    if (failed && missing.includes(path)) return new Response('', { status: 503 })
    return new Response(path)
  })
  const start = { id: 'a', kind: 'snake', tick: 9, dir: 1, count: 2, value: 5 }
  const meal = { ...start, tick: 10, grew: true, count: 3, value: 3, received: performance.now() }
  sound.update(start, meal, 120)
  await setImmediate()
  step(120)
  await setImmediate()
  assert.equal(voices.length, 1)
  const [bite] = voices
  assert.deepEqual(bite.clip, clips.eat)
  const contact = meal.received + 120
  assert.ok(bite.at >= contact - bite.context.outputLatency * 1000 && bite.at <= contact)
  step(190)
  const leaf = { ...meal, tick: 11, grew: false, picked: 'leaf', received: performance.now() }
  sound.update(meal, leaf, 0)
  await setImmediate()
  assert.deepEqual(voices.at(-1).clip, clips.bonus)
  assert.ok(bite.stopped)
  step(190)
  sound.update(leaf, { ...leaf, tick: 12, picked: 'shield', received: performance.now() }, 120)
  failed = false
  requests.length = 0
  sound.prepare('snake')
  step(120)
  await setImmediate()
  assert.ok(voices.every((v) => v.stopped))
  assert.deepEqual(requests.sort(), missing)
  sound.update(start, { ...meal, received: performance.now() }, 0)
  await setImmediate()
  assert.equal(voices.at(-1).buffer.path, '/sounds/snake-gold.mp3')
})

test('late snake pickups leave the live voice alone and a newer tick retires pending contact', async (t) => {
  const { sound, voices, step } = await timedSnake(t)
  const base = { id: 'a', kind: 'snake', tick: 40, count: 7, dir: 1 }
  let board = base
  function update(event, delay = 0) {
    const next = { ...base, tick: board.tick + 1, received: performance.now(), ...event }
    sound.update(board, next, delay)
    board = next
  }
  update({ picked: 'shield' })
  await setImmediate()
  step(150)
  update({ picked: 'leaf', received: performance.now() - 150 })
  update({ picked: 'snow', end: performance.now() - 1 })
  await setImmediate()
  assert.equal(voices.length, 1)
  assert.ok(!voices[0].stopped)

  update({ picked: 'snow' }, 120)
  step(20)
  update({ tick: board.tick, picked: 'snow', silent: true })
  step(100)
  await setImmediate()
  assert.equal(voices.length, 1)
  update({ picked: 'leaf' }, 120)
  step(20)
  update({ saved: true })
  await setImmediate()
  step(100)
  await setImmediate()
  assert.equal(voices.length, 2)
  assert.equal(voices[1].buffer.path, '/sounds/snake-save.mp3')
  assert.ok(!voices[1].stopped)
})

test('the last snake bite follows the turn into the cell and hands off to a single win', async (t) => {
  const { sound, voices, step } = await timedSnake(t)
  const before = { id: 'a', kind: 'snake', tick: 91, count: 9, dir: 1, body: [23, 22] }
  const received = performance.now()
  const goal = {
    ...before,
    tick: 92,
    count: 10,
    grew: true,
    dir: 0,
    body: [11, ...before.body],
    received,
    end: received + 30,
  }
  // The win is settled, but the last glide may finish after the round clock.
  sound.update(before, { ...goal, finishing: true }, 120)
  await setImmediate()
  const [turn] = voices
  assert.deepEqual(turn.clip, clips.turn)
  assert.equal(turn.at, received)
  step(120)
  await setImmediate()
  assert.equal(voices.length, 2)
  const bite = voices[1]
  assert.equal(bite.buffer.path, '/sounds/snake-eat.mp3')
  assert.ok(bite.pan > 0 && bite.at > turn.at)
  assert.ok(!turn.stopped && !bite.stopped)
  const final = { ...goal, result: 'win' }
  sound.update(before, final)
  sound.update(before, final)
  await setImmediate()
  assert.ok(bite.stopped)
  assert.equal(voices.length, 3)
  assert.deepEqual(voices.at(-1).clip, clips.win)
})
