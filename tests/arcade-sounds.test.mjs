import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate, setTimeout as delay } from 'node:timers/promises'
import { arcadeCue } from '../src/games/arcadeCues.js'
import { createArcadeSounds } from '../src/games/arcadeSounds.js'
import { openChimes, soundSprite } from '../src/music/rewardAudio.js'

test('only new game events sound, including bonuses and zero-index hints', () => {
  function check(kind, state, change) {
    const prev = { kind, id: 'a', ...state }
    const next = { ...prev, ...change }
    assert.equal(arcadeCue(null, next), undefined)
    assert.equal(arcadeCue({ ...prev, id: 'b' }, next), undefined)
    assert.equal(arcadeCue(next, { ...next, ack: 123 }), undefined)
    const cue = arcadeCue(prev, next)
    assert.ok(cue, kind)
    return cue
  }
  check('memory', { pairs: 0 }, { pairs: 1 })
  check('memory', { hint: null }, { hint: 0 })
  const bonus = check('snow', { mine: 2 }, { mine: 3, hintRow: 0 })
  assert.equal(check('snake', { tick: 2 }, { tick: 3, picked: 'leaf' }), bonus)
  assert.equal(check('match', { turn: 1 }, { turn: 2, allBonus: true }), bonus)
  assert.equal(check('catch', { wave: 5 }, { wave: 6, event: 'shield' }), bonus)
  assert.equal(
    check('lights', { turn: 3 }, { turn: 4, action: 'tap', closer: true, charged: true }),
    bonus,
  )
  const gift = (streak) => check('catch', { wave: 2 }, { wave: 3, event: 'gift', streak })
  assert.notEqual(gift(1).offset, gift(2).offset)
})

test('ordinary movement stays silent and results override even the last scoring event', () => {
  const prev = { kind: 'snake', tick: 20, count: 9 }
  assert.equal(arcadeCue(prev, { ...prev, tick: 21 }), undefined)
  for (const result of ['win', 'draw', 'timeout', 'loss', 'crash']) {
    const cue = arcadeCue(prev, { ...prev, result, tick: 21, count: 10 })
    assert.equal(cue, arcadeCue(null, { result }))
    assert.ok(cue.length > 0.7)
  }
  assert.equal(arcadeCue(null, { result: 'busy' }), undefined)
})

test('without an audio device, starting, finishing and leaving are safe', () => {
  const sound = createArcadeSounds()
  sound.prepare()
  sound.update(null, { result: 'win' })
  sound.stop()
})

test('shared download, burst suppression, final fade, replay and release', async (t) => {
  const voices = []
  let decodes = 0
  class AudioContext extends EventTarget {
    currentTime = 0
    state = 'running'
    async resume() {
      this.state = 'running'
    }
    async suspend() {
      this.state = 'suspended'
    }
    async decodeAudioData() {
      decodes++
      return {}
    }
    createGain() {
      return {
        gain: { setTargetAtTime() {}, cancelScheduledValues() {} },
        connect() {},
        disconnect() {},
      }
    }
    createBufferSource() {
      return {
        playbackRate: {},
        connect() {},
        disconnect() {},
        start(at, offset) {
          voices.push(this)
          this.at = at
          this.offset = offset
        },
        stop(end) {
          this.end = end
        },
      }
    }
  }
  globalThis.window = Object.assign(new EventTarget(), { AudioContext })
  globalThis.document = { hidden: false }
  t.mock.method(globalThis, 'fetch', async () => new Response('sprite'))
  const sound = createArcadeSounds()
  const ticket = openChimes()
  t.after(() => {
    ticket.release()
    sound.stop()
    delete globalThis.window
    delete globalThis.document
  })
  const tap = (turn) => sound.update({ kind: 'match', turn: turn - 1 }, { kind: 'match', turn })
  sound.prepare()
  tap(1)
  await setImmediate()
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal(decodes, 1)
  assert.equal(voices.length, 0)
  ticket.release()
  const output = ticket.context
  output.state = 'interrupted'
  tap(2)
  assert.equal(voices.length, 0)
  window.dispatchEvent(new Event('pointerup'))
  assert.equal(output.state, 'running')
  tap(2)
  tap(3)
  assert.equal(voices.length, 1)
  sound.update(null, { result: 'win' })
  sound.update(null, { result: 'win' })
  assert.equal(voices.length, 2)
  assert.equal(voices[0].end, voices[1].at)
  voices[0].onended()
  voices[1].onended()
  ticket.context.currentTime = 3
  tap(4)
  assert.equal(voices.length, 2)

  sound.prepare()
  await setImmediate()
  sound.update(null, { result: 'draw' })
  sound.prepare()
  voices[2].onended()
  await setImmediate()
  tap(5)
  assert.equal(voices.length, 4)
  // Releasing the arcade must never pause a gift that still owns the output.
  const gift = soundSprite('/sounds/gifts.mp3')()
  assert.equal(gift.context, output)
  document.hidden = true
  tap(6)
  assert.equal(voices[3].end, 3.02)
  assert.ok(await gift.ready)
  assert.equal(decodes, 2)
  output.dispatchEvent(new Event('statechange'))
  assert.equal(output.state, 'running')
  output.state = 'interrupted'
  gift.release()
  await delay(75)
  document.hidden = false
  window.dispatchEvent(new Event('pointerup'))
  assert.equal(output.state, 'interrupted')
  output.state = 'running'
  output.dispatchEvent(new Event('statechange'))
  assert.equal(output.state, 'suspended')
})
