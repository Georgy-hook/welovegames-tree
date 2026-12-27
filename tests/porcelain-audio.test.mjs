import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { knockPorcelain } from '../src/music/porcelain.js'
import { listenForEffects } from '../src/music/effects.js'
import { effectsBus, setMix } from '../src/music/mix.js'
import { menuFeedback } from '../src/music/feedback.js'

// Exercise the real DSP and mixer. Only replace the browser's audio device.
function setup(t) {
  const voices = []
  let device,
    time = 0,
    pending
  t.mock.method(performance, 'now', () => time)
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
    state = 'suspended'
    currentTime = 0
    async resume() {
      device = this
      await pending
      this.state = 'running'
    }
    async suspend() {
      this.state = 'suspended'
    }
    async decodeAudioData() {
      return {}
    }
    createBuffer(channels, length, sampleRate) {
      assert.equal(channels, 1)
      const pcm = new Float32Array(length)
      return { sampleRate, duration: length / sampleRate, getChannelData: () => pcm }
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
          this.duration = duration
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
  const gestures = new EventEmitter()
  globalThis.window = {
    webkitAudioContext: Audio,
    addEventListener: gestures.on.bind(gestures),
    removeEventListener: gestures.off.bind(gestures),
  }
  globalThis.document = Object.assign(new EventTarget(), { hidden: false, hasFocus: () => false })
  const button = {
    matches: () => false,
    closest: (selector) => (selector.includes('.figure-field [data-figure]') ? button : null),
  }
  const target = {
    closest: (selector) => (selector.startsWith('button,') ? button : button.closest(selector)),
  }
  const leave = listenForEffects()
  t.after(() => {
    leave()
    setMix('tree', 100)
    setMix('enabled', true)
    if (device) device.state = 'closed'
    delete globalThis.window
    delete globalThis.document
  })
  return {
    voices,
    target,
    gestures,
    device: () => device,
    advance(ms) {
      time += ms
    },
    hold() {
      const { promise, resolve } = Promise.withResolvers()
      pending = promise
      return resolve
    },
  }
}

test('one local, quiet, directional ceramic tap replaces the generic UI click', async (t) => {
  const { voices, target, gestures, device, advance } = setup(t)
  assert.equal(knockPorcelain('lamb'), undefined)
  for (const type of ['pointerdown', 'pointerup', 'click'])
    gestures.emit(type, { type, target, isTrusted: true })
  assert.equal(knockPorcelain('unknown'), undefined)
  assert.equal(knockPorcelain('welovegames', -1), true)
  assert.equal(knockPorcelain('frog', 1), undefined)
  await setImmediate()
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(voices.length, 1)
  const [heavy] = voices
  assert.equal(heavy.bus, effectsBus(device(), 'tree'))
  assert.ok(heavy.pan < 0 && heavy.pan >= -1)
  assert.ok(heavy.duration > 0.1 && heavy.duration <= 0.24)
  const pcm = heavy.buffer.getChannelData(0)
  assert.equal(pcm[0], 0)
  const peak = pcm.reduce((p, x) => Math.max(p, Math.abs(x)), 0) * heavy.volume
  assert.ok(peak > 0.08 && peak < 0.34, String(peak))
  const rms = (start, end) => {
    const chunk = pcm.slice(start * heavy.buffer.sampleRate, end * heavy.buffer.sampleRate)
    return Math.sqrt(chunk.reduce((sum, x) => sum + x * x, 0) / chunk.length)
  }
  const attack = rms(0, 0.01)
  const ring = rms(0.03, 0.06)
  assert.ok(attack > ring * 3 && ring > 0.005 && rms(0.15, 0.18) < ring * 0.05)
  heavy.onended()
  advance(160)
  // With the ordinary bank unlocked, a figure must still get only one voice.
  gestures.emit('keydown', { type: 'keydown', isTrusted: true })
  await setImmediate()
  menuFeedback({ target })
  knockPorcelain('frog', 1)
  await setImmediate()
  assert.equal(voices.length, 2)
  const light = voices[1]
  assert.equal(light.buffer, heavy.buffer)
  assert.ok(light.pan > 0 && light.pan <= 1)
  assert.ok(light.playbackRate.value > heavy.playbackRate.value)
  assert.equal(fetch.mock.callCount(), 1)
})

test('mute, visibility and phone interruptions cut ringing and discard delayed resumes', async (t) => {
  const { voices, target, gestures, device, advance, hold } = setup(t)
  gestures.emit('click', { type: 'click', target, isTrusted: true })
  setMix('tree', 0)
  assert.equal(knockPorcelain('gnome8'), undefined)
  assert.equal(device(), undefined)
  setMix('tree', 42)
  knockPorcelain('gnome8', NaN)
  await setImmediate()
  assert.equal(voices[0].pan, 0)
  assert.equal(voices[0].bus.gain.value, 0.42)
  setMix('enabled', false)
  assert.ok(voices[0].stopped)
  assert.equal(knockPorcelain('lamb'), undefined)
  setMix('enabled', true)
  knockPorcelain('lamb')
  await setImmediate()
  document.hidden = true
  document.dispatchEvent(new Event('visibilitychange'))
  assert.ok(voices[1].stopped)
  assert.equal(knockPorcelain('gnome'), undefined)
  document.hidden = false
  knockPorcelain('gnome')
  await setImmediate()
  device().state = 'interrupted'
  device().dispatchEvent(new Event('statechange'))
  assert.ok(voices[2].stopped)
  advance(300)
  const wake = hold()
  knockPorcelain('tabula')
  advance(500)
  wake()
  await setImmediate()
  assert.equal(voices.length, 3)
  knockPorcelain('tabula')
  await setImmediate()
  assert.equal(voices.length, 4)
  setMix('tree', 0)
  assert.ok(voices[3].stopped)
  assert.equal(fetch.mock.callCount(), 0)
})
