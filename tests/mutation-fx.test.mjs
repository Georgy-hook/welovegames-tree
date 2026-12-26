import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { setImmediate } from 'node:timers/promises'
import { listenForEffects, playFx } from '../src/music/effects.js'
import { clips } from '../src/music/fxClips.js'
import { effectsBus, mixMusic, setMix } from '../src/music/mix.js'
import { playMutationFx } from '../src/music/mutationFx.js'

// Use the real bank, per-channel mixer and the game's pause/unlock path.
// Only the sound device and opening gesture are fake.
async function player(t) {
  let ms = 10000,
    device
  let hold
  const voices = []
  t.mock.method(performance, 'now', () => ms)
  t.mock.method(globalThis, 'fetch', async () => new Response('winter'))
  const ports = {
    connect(to) {
      this.to = to
    },
    disconnect() {
      this.to = null
    },
  }
  class Audio extends EventTarget {
    state = 'running'
    get currentTime() {
      return ms / 1000
    }
    outputLatency = 0.032
    async resume() {
      device = this
      this.state = 'running'
      await hold
    }
    async suspend() {
      this.state = 'suspended'
    }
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
        start(at, offset, duration) {
          this.at = Math.round((at + device.outputLatency) * 1000)
          this.name = Object.keys(clips).find((k) => clips[k][0] === offset && clips[k][1] === duration)
          this.volume = this.to.gain.value
          this.bus = this.to.to.pan ? this.to.to.to : this.to.to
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
    AudioContext: Audio,
    addEventListener: gestures.on.bind(gestures),
    removeEventListener: gestures.off.bind(gestures),
  }
  globalThis.document = Object.assign(new EventTarget(), { hidden: false, hasFocus: () => false })
  const leave = listenForEffects()
  t.after(() => {
    leave()
    setMix('tree', 100)
    setMix('enabled', true)
    device.state = 'closed'
    delete globalThis.window
    delete globalThis.document
  })
  gestures.emit('pointerdown', { type: 'pointerdown', isTrusted: true })
  await setImmediate()
  return {
    voices,
    device,
    step(dt) {
      ms += dt
    },
    hold() {
      let resume
      hold = new Promise((resolve) => {
        resume = resolve
      })
      return resume
    },
  }
}

const play = (round, opts = {}) => playMutationFx({ key: 'aurora', round, ...opts })

test('one coordinated reveal uses the preloaded tree bank, without ducking or pausing the record', async (t) => {
  const { voices, device, step } = await player(t)
  const record = { volume: 0, paused: false }
  t.after(mixMusic(record))
  const before = record.volume
  const stop = play(1, { elapsedMs: -400 })
  step(33)
  play(1)()
  await setImmediate()
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal(fetch.mock.calls[0].arguments[0], '/sounds/winter.mp3')
  assert.deepEqual(
    voices.map((v) => [v.name, v.at]).sort((a, b) => a[1] - b[1]),
    [
      ['bell', 10400],
      ['whoosh', 10792],
      ['glass', 11300],
      ['sparkle', 11730],
    ],
  )
  assert.ok(voices.every((v) => v.bus === effectsBus(device, 'tree')))
  assert.ok(voices.every((v) => v.volume < 0.4))
  assert.equal(record.volume, before)
  assert.equal(record.paused, false)
  playFx('glass', { scope: 'tree' })
  await setImmediate()
  stop()
  stop()
  assert.equal(voices.length, 5)
  assert.ok(voices.slice(0, 4).every((v) => v.stopped))
  assert.ok(!voices.at(-1).stopped)
})

test('late arrivals skip expired attacks and reduced motion retains just the soft impact', async (t) => {
  const { voices, step } = await player(t)
  play(2, { key: 'keep' })
  play(2, { elapsedMs: 670 })
  await setImmediate()
  assert.deepEqual(
    voices.map((v) => [v.name, v.at]),
    [
      ['glass', 10230],
      ['sparkle', 10660],
    ],
  )
  step(3000)
  play(3, { elapsedMs: 1700 })
  play(4, { reduced: true, key: 'berry' })
  await setImmediate()
  assert.deepEqual(
    voices.map((v) => v.name),
    ['glass', 'sparkle', 'glass'],
  )
  assert.equal(voices[2].at, 13900)
  assert.ok(voices[2].volume < voices[0].volume)
  assert.notEqual(voices[2].playbackRate.value, voices[0].playbackRate.value)
})

test('muting, leaving the page or a device interruption retires future cues without replay', async (t) => {
  const { voices, device, step } = await player(t)
  setMix('tree', 0)
  play(5)
  setMix('tree', 80)
  play(5)
  setMix('enabled', false)
  play(6)
  setMix('enabled', true)
  document.hidden = true
  play(7)
  document.hidden = false
  play(7)
  await setImmediate()
  assert.equal(voices.length, 0)
  for (const round of [8, 9, 10]) {
    step(3000)
    play(round)
    await setImmediate()
    assert.equal(voices.length, (round - 7) * 4)
    if (round === 8) setMix('tree', 0)
    if (round === 9) {
      document.hidden = true
      document.dispatchEvent(new Event('visibilitychange'))
    }
    if (round === 10) {
      device.state = 'interrupted'
      device.dispatchEvent(new Event('statechange'))
    }
    assert.ok(voices.every((v) => v.stopped))
    document.hidden = false
    setMix('tree', 100)
  }
})

test('a late audio wake cannot leak an isolated sparkle after the winning moment', async (t) => {
  const { voices, step, hold } = await player(t)
  const resume = hold()
  play(11)
  step(1050)
  resume()
  await setImmediate()
  assert.deepEqual(voices, [])
})

test('on a busy tree the reveal keeps its glass hit and never exceeds the voice budget', async (t) => {
  const { voices } = await player(t)
  for (const name of ['card', 'page', 'bag', 'snap', 'coin', 'glass']) playFx(name, { scope: 'tree' })
  await setImmediate()
  assert.equal(voices.length, 6)
  play(12, { elapsedMs: -10000 })
  const stop = play(12)
  await setImmediate()
  const active = voices.filter((v) => !v.stopped)
  assert.equal(active.length, 6)
  assert.equal(active.at(-1).name, 'glass')
  assert.equal(active.at(-1).at, 10900)
  stop()
  assert.ok(active.at(-1).stopped)
  assert.ok(active.slice(0, -1).every((v) => !v.stopped))
})
