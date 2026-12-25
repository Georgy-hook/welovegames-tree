import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { setImmediate } from 'node:timers/promises'
import { listenForEffects, playFx } from '../src/music/effects.js'
import { clips } from '../src/music/fxClips.js'
import { setMix } from '../src/music/mix.js'
import { watchGlassChime } from '../src/tree/glassChime.js'

// Keep the real sprite, mixer, voice limits and unlock path. Only the
// browser device is fake, so tests observe what would reach the speakers.
async function setup(t) {
  let time = 0,
    context
  const voices = []
  t.mock.method(performance, 'now', () => time)
  t.mock.method(globalThis, 'fetch', async () => new Response('winter'))
  const ports = {
    connect(output) {
      this.output = output
    },
    disconnect() {},
  }
  class AudioContext {
    state = 'running'
    currentTime = 0
    async resume() {
      context = this
    }
    async suspend() {}
    async decodeAudioData() {
      return {}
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
        playbackRate: {},
        start(at, offset, length) {
          this.clip = [offset, length]
          this.volume = this.output.gain.value
          this.pan = this.output.output.pan?.value ?? 0
          voices.push(this)
        },
        stop() {
          this.stopped = true
          this.onended()
        },
      }
    }
  }
  const gestures = new EventEmitter()
  globalThis.window = {
    AudioContext,
    addEventListener: gestures.on.bind(gestures),
    removeEventListener: gestures.off.bind(gestures),
  }
  globalThis.document = Object.assign(new EventTarget(), { hidden: false, hasFocus: () => false })
  const root = new EventTarget()
  const leave = listenForEffects()
  const stop = watchGlassChime(root)
  t.after(() => {
    stop()
    leave()
    setMix('tree', 100)
    setMix('enabled', true)
    context.state = 'closed'
    delete globalThis.window
    delete globalThis.document
  })
  gestures.emit('pointerdown', { type: 'pointerdown', isTrusted: true })
  await setImmediate()
  function hit(at, change = {}) {
    time = at
    const detail = {
      a: 'a',
      b: 'b',
      kind: 'drag',
      strength: 0.3,
      x: 0.2,
      size: 7,
      shape: 'classic',
      ...change,
    }
    root.dispatchEvent(new CustomEvent('fir-clink', { detail }))
  }
  return { root, hit, voices, stop }
}

test('a contact beside a tap uses one bank, distinct cooldowns and quieter, directional glass', async (t) => {
  const { hit, voices, stop } = await setup(t)
  const tap = () => playFx('glass', { scope: 'tree', volume: 0.8 })
  tap()
  hit(15, { size: 11, shape: 'drop', strength: 0.1 })
  tap()
  await setImmediate()
  hit(300, { b: 'c', size: 2, shape: 'star', strength: 1, x: 0.9 })
  tap()
  await setImmediate()
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal(fetch.mock.calls[0].arguments[0], '/sounds/winter.mp3')
  assert.deepEqual(
    voices.map((v) => v.clip),
    Array(4).fill(clips.glass),
  )
  const [first, soft, hard, second] = voices
  assert.ok(soft.pan < 0 && hard.pan > 0)
  assert.ok(soft.volume < hard.volume && hard.volume < first.volume)
  assert.ok(soft.playbackRate.value < hard.playbackRate.value)
  stop()
  assert.ok(soft.stopped && hard.stopped && !first.stopped && !second.stopped)
  hit(2000)
  await setImmediate()
  assert.equal(voices.length, 4)
})

test('a direct tap can reclaim a contact voice at the six-voice limit', async (t) => {
  const { hit, voices } = await setup(t)
  hit(0)
  for (const clip of ['card', 'page', 'bag', 'snap', 'coin']) playFx(clip)
  await setImmediate()
  assert.equal(voices.length, 6)
  playFx('glass', { scope: 'tree' })
  await setImmediate()
  assert.ok(voices[0].stopped)
  assert.equal(voices.length, 7)
  assert.deepEqual(voices.at(-1).clip, clips.glass)
  assert.ok(voices.slice(1).every((voice) => !voice.stopped))
})

test('a gust, swapped ids and a crowded drag leave space for the ringing tails', async (t) => {
  const { hit, voices } = await setup(t)
  for (let i = 0; i < 150; i++) {
    hit(i * 10, { kind: 'wind', b: String(i) })
    if (i % 10 === 0) await setImmediate()
  }
  await setImmediate()
  assert.equal(voices.length, 1)
  hit(1500)
  await setImmediate()
  hit(1800, { a: 'b', b: 'a' })
  await setImmediate()
  assert.equal(voices.length, 2)
  hit(1900, { b: 'c' })
  hit(2000, { b: 'd' })
  await setImmediate()
  assert.equal(voices.length, 3)
  hit(2200, { b: 'e' })
  await setImmediate()
  hit(2500, { b: 'f' })
  await setImmediate()
  assert.equal(voices.length, 4)
  assert.ok(voices[0].volume < voices[1].volume)
  hit(3300, { kind: 'wind' })
  await setImmediate()
  assert.equal(voices.length, 5)
})

test('mute, hidden trees and invalid contacts do not spend the next audible impact', async (t) => {
  const { hit, root, voices, stop } = await setup(t)
  for (const change of [
    { a: 'b' },
    { strength: 0 },
    { strength: NaN },
    { size: Infinity },
    { x: NaN },
    { kind: 'other' },
  ])
    hit(0, change)
  root.closest = () => root
  hit(1)
  root.closest = () => null
  document.hidden = true
  hit(2)
  document.hidden = false
  setMix('enabled', false)
  hit(3)
  setMix('enabled', true)
  setMix('tree', 0)
  hit(4)
  await setImmediate()
  assert.equal(voices.length, 0)
  setMix('tree', 35)
  hit(5, { kind: 'swing' })
  await setImmediate()
  assert.equal(voices.length, 1)
  setMix('tree', 0)
  assert.ok(voices[0].stopped)
  setMix('tree', 100)
  hit(2500)
  stop()
  await setImmediate()
  assert.equal(voices.length, 1)
})
