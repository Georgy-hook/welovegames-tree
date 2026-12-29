import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { setImmediate } from 'node:timers/promises'
import { playDuelHit } from '../src/games/arcadeCues.js'
import { createArcadeSounds } from '../src/games/arcadeSounds.js'
import { listenForEffects } from '../src/music/effects.js'
import { clips } from '../src/music/fxClips.js'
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
      return { ...ports, gain: { setTargetAtTime() {}, cancelScheduledValues() {} } }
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
        stop() {
          this.stopped = true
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
  sound.prepare('memory')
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
