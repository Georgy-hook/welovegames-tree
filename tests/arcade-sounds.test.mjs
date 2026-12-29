import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { setImmediate } from 'node:timers/promises'
import { arcadeCues } from '../src/games/arcadeCues.js'
import { memoryFeedback } from '../src/games/memoryFeedback.js'
import { finishTime } from '../src/games/arcadeProgress.js'
import { createArcadeSounds } from '../src/games/arcadeSounds.js'
import { scheduleLanding } from '../src/games/catchGifts.js'
import { catchWindow } from '../shared/catch.mjs'
import { listenForEffects } from '../src/music/effects.js'
import { clips } from '../src/music/fxClips.js'
import { soundSprite } from '../src/music/rewardAudio.js'

function events(kind, state, change) {
  const prev = { kind, id: 'a', ...state }
  const next = { ...prev, ...change }
  const names = []
  const play = (name) => names.push(name)
  arcadeCues(null, next, play)
  arcadeCues({ ...prev, id: 'b' }, next, play)
  arcadeCues(next, { ...next, ack: 123 }, play)
  assert.deepEqual(names, [], 'initial, unrelated and repeated boards stay silent')
  arcadeCues(prev, next, play)
  return names
}

test('memory reveals both cards once, skips re-flipping an exposed hint and ignores the unlock', () => {
  const first = { turn: 1, first: 0, pairs: 1, cards: [5, 0, 0] }
  const miss = { ...first, first: null, blocked: true, turn: 2, cards: [5, 0, 3] }
  const pair = { ...first, first: null, pairs: 2, turn: 2, hintReady: true, cards: [5, 5, 0] }
  assert.deepEqual(events('memory', { ...first, first: null }, first), ['card'])
  assert.deepEqual(events('memory', first, miss), ['card', 'miss'])
  assert.deepEqual(events('memory', miss, { blocked: false }), [])
  assert.deepEqual(events('memory', first, pair), ['card', 'pair'])
  assert.deepEqual(events('memory', { ...first, first: 1 }, { hint: 0 }), ['card'])
  assert.deepEqual(events('memory', { ...first, hint: 1 }, { ...pair, hint: null }), ['pair'])
  assert.deepEqual(events('memory', { ...first, hint: 1 }, { ...miss, hint: null }), ['card', 'miss'])
  assert.deepEqual(events('memory', first, { ...pair, silent: true }), [])
})

test('two quick pairs schedule distinct accents on the audio clock despite a duplicate reply', () => {
  const cues = []
  const sound = createArcadeSounds(
    (name, { memory, cue }) => cues.push([name, memory, cue.at]),
    () => {},
  )
  sound.prepare('memory')
  const start = { kind: 'memory', turn: 0, pairs: 0, first: 1, cards: [0, 2, 0, 0] }
  const pair = {
    ...start,
    turn: 1,
    pairs: 1,
    first: null,
    cards: [2, 2, 0, 0],
    streak: 1,
    received: 200,
  }
  pair.memoryFx = memoryFeedback(start, pair)
  sound.update(start, pair)
  sound.update(pair, { ...pair })
  const next = { ...pair, memoryFx: undefined, first: 3, cards: [2, 2, 0, 3], received: 220 }
  sound.update(pair, next)
  sound.update(next, {
    ...next,
    first: null,
    turn: 2,
    pairs: 2,
    streak: 2,
    cards: [2, 2, 3, 3],
    received: 282,
  })
  assert.deepEqual(cues, [
    ['card', 'flip', 200],
    ['pair', 'pair', 315],
    ['card', 'flip', 240],
    ['card', 'flip', 282],
    ['pair', 'double', 397],
  ])
})

test('the last medal attempt can be a pair or a miss without the normal lock', () => {
  const first = { kind: 'memory', turn: 14, first: 1, pairs: 6, streak: 2, cards: [0, 4, 0] }
  const loss = { ...first, turn: 15, first: null, result: 'loss', blocked: false }
  const miss = memoryFeedback(first, { ...loss, cards: [3, 4, 0], streak: 0 })
  assert.equal(miss.card, 0)
  assert.equal(miss.first, 1)
  assert.equal(miss.outcome, 'miss')
  assert.equal(miss.tier, 0)
  const hit = memoryFeedback(first, { ...loss, cards: [0, 4, 4], pairs: 7, streak: 3 })
  assert.equal(hit.outcome, 'pair')
  assert.equal(hit.tier, 3)
  assert.equal(memoryFeedback(first, { ...first, result: 'timeout' }), undefined)
  assert.equal(memoryFeedback(first, { ...loss, turn: 16, cards: [3, 4, 0] }), undefined)
})

test('duel, matches, catch and lamps distinguish the confirmed outcome from a new board', () => {
  const snow = { turn: 2, mine: 2, missedCell: -1 }
  assert.deepEqual(events('snow', snow, { mine: 3, hintRow: 0 }), ['hit', 'bonus'])
  assert.deepEqual(events('snow', snow, { missedCell: 0, missed: false }), ['miss'])
  assert.deepEqual(events('snow', { ...snow, missedCell: 0, missed: true }, { missed: false }), [])
  const matchFx = { group: [3, 4, 5], size: 3, face: 0, tier: 1, final: false }
  const move = { turn: 2, received: 10, end: 1000, matchFx }
  assert.deepEqual(events('match', { turn: 1 }, move), ['pop', 'knock'])
  assert.deepEqual(events('match', { turn: 1 }, { ...move, matchFx: { ...matchFx, double: true } }), [
    'combo',
    'knock',
  ])
  assert.deepEqual(events('match', { turn: 1 }, { ...move, silent: true }), [])
  for (const [event, name] of Object.entries({
    gift: 'catch',
    bonus: 'bonus',
    shield: 'bonus',
    miss: 'miss',
    snow: 'hit',
  }))
    assert.deepEqual(events('catch', { wave: 5 }, { wave: 6, event }), [name])
  const light = (action, state) =>
    events('lights', { turn: 3, size: 3, level: 1 }, { turn: 4, action, ...state })
  // The local press already rang the bulbs. Only a genuinely new server
  // event (such as charging a hint) may add another cue.
  assert.deepEqual(light('tap', { closer: true, charged: true }), ['bonus'])
  assert.deepEqual(light('tap', { closer: false }), [])
  assert.deepEqual(light('clear', { lightFx: { wave: { start: 32, final: false } } }), ['combo'])
  assert.deepEqual(light('hint'), ['bonus'])
  assert.deepEqual(light('restore', { lightFx: { changes: ['off', 'on'] } }), ['switch', 'light'])
  assert.deepEqual(light(null), [])
})

test('both seats hear the confirmed target once, never a miss, skipped board or bot takeover', () => {
  for (const [i, topic] of ['bets', 'casino', 'gust', 'syberia'].entries()) {
    const board = { turn: i + 1, target: i, hitCell: -1, mine: 0, theirs: 0 }
    const closed = { target: -1, hitCell: i }
    for (const hit of [true, false]) {
      const score = { ...closed, hit, mine: Number(hit), theirs: Number(!hit) }
      assert.deepEqual(events('snow', board, score), ['duel-' + topic, 'hit'])
      assert.deepEqual(events('snow', board, { ...score, turn: board.turn + 1 }), [])
      assert.deepEqual(events('snow', board, { ...score, hitCell: i + 1 }), [])
      assert.deepEqual(events('snow', board, { ...score, target: i }), [])
      assert.deepEqual(events('snow', { ...board, ...score }, { replaced: true }), [])
    }
    assert.deepEqual(events('snow', board, { hitCell: i }), [])
    assert.deepEqual(events('snow', board, { target: -1 }), [])
    assert.deepEqual(events('snow', board, { missed: true }), ['miss'])
  }
})

test('the last duel hit has time to finish before the result, including a rival or draw', () => {
  const prev = { kind: 'snow', turn: 12, mine: 5, theirs: 5, target: 0 }
  for (const [result, summary, hit] of [
    ['win', 'win', true],
    ['loss', 'lose', false],
    ['draw', 'bonus', false],
  ]) {
    const names = []
    const sound = createArcadeSounds(
      (name) => names.push(name),
      () => {},
    )
    sound.prepare('snow')
    const final = {
      ...prev,
      mine: prev.mine + Number(hit),
      theirs: prev.theirs + Number(!hit),
      target: -1,
      hitCell: 0,
      hit,
      end: 0,
      result,
    }
    assert.ok(finishTime(final) >= 90 + 500)
    sound.update(prev, { ...final, result: undefined, finishing: true })
    sound.update(prev, final)
    sound.update(prev, final)
    assert.deepEqual(names, ['duel-gust', 'hit', summary])
  }
  assert.equal(finishTime({ ...prev, hit: null, hitCell: -1 }), 0)
})

test('only a real turn sounds, even with a pickup and duplicate snapshots during the glide', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const g = { kind: 'snake', dir: 1, tick: 20, count: 4 }
  assert.deepEqual(events('snake', g, { queued: [0], ack: 1 }), [])
  assert.deepEqual(events('snake', g, { tick: 21 }), [])
  assert.deepEqual(events('snake', g, { tick: 21, dir: 0 }), ['turn'])
  assert.deepEqual(events('snake', g, { tick: 21, picked: 'leaf' }), ['bonus'])
  assert.deepEqual(events('snake', g, { tick: 21, saved: true }), ['bonus'])
  const names = []
  const audio = createArcadeSounds(
    (name) => names.push(name),
    () => {},
  )
  audio.prepare()
  const pickup = { ...g, tick: 21, dir: 2, grew: true, count: 5 }
  audio.update(g, pickup, 120)
  t.mock.timers.tick(80)
  audio.update(pickup, { ...pickup, ack: 2 }, 40)
  assert.deepEqual(names, ['turn'])
  t.mock.timers.tick(40)
  assert.deepEqual(names, ['turn', 'eat'])
})

test('the rim sounds at visible contact, even before a reply, never after cancellation or a stall', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 100 })
  let landings = 0
  const watch = (at) => scheduleLanding(at, () => landings++, Date.now)
  watch(180)() // resync the animated row
  watch(190)
  t.mock.timers.tick(89)
  assert.equal(landings, 0)
  t.mock.timers.tick(1)
  assert.equal(landings, 1)
  watch(185)
  watch(250)
  t.mock.timers.tick(60 + catchWindow)
  assert.equal(landings, 1)
})

test('sled contact gives way to one reward even when confirmations arrive in a burst', (t) => {
  let now = 1200
  t.mock.method(performance, 'now', () => now)
  const heard = []
  const sound = createArcadeSounds(
    (name, options) => heard.push({ name, ...options }),
    () => {},
  )
  sound.prepare('catch')
  const wave = (n, event, extra) => {
    const prev = { kind: 'catch', wave: n - 1 }
    sound.update(prev, { ...prev, wave: n, received: now, event, ...extra })
  }
  sound.play('land', { pan: 0.18 })
  now += 100
  wave(1, 'gift', { flavor: 'twitch', landed: 3 })
  assert.ok(heard[0].signal.aborted)
  assert.ok(heard[0].volume < heard[1].volume)
  assert.equal(heard[1].pan, 0.18)
  now += 80
  wave(2, 'gift', { flavor: 'pizza' })
  wave(3, 'bonus', { flavor: 'gg' })
  sound.play('land')
  assert.deepEqual(
    heard.map((h) => h.name),
    ['land', 'catch'],
  )
  assert.ok(!heard[1].signal.aborted)
  now += 100
  wave(4, 'gift', { flavor: 'twitch' })
  assert.ok(heard[1].signal.aborted)
  assert.ok(heard[2].volume < heard[1].volume)
  now += 602
  wave(5, 'gift', { flavor: 'twitch' })
  assert.equal(heard[3].volume, heard[2].volume, 'repeats never diminish to silence')
  now += 602
  wave(6, 'shield')
  assert.equal(heard.at(-1).name, 'bonus')
  assert.ok(heard[3].signal.aborted)
  now += 602
  wave(7, 'gift', { rows: [{ at: 2400 }], end: now + 42000 })
  wave(8, 'gift', { flavor: 'dodo', rows: [{ at: 3600 }], end: now + 42000 })
  assert.deepEqual(
    heard.map((h) => h.name),
    ['land', 'catch', 'catch', 'catch', 'bonus', 'catch'],
  )
  assert.equal(heard.at(-1).flavor, 'dodo')
  assert.ok(heard.slice(0, -1).every((h) => h.signal.aborted))
  sound.stop()
})

test('mute, replay, visibility and results cancel delayed sounds within the arcade only', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  globalThis.document = { hidden: false }
  t.after(() => delete globalThis.document)
  const heard = []
  const sound = createArcadeSounds(
    (name, { scope }) => {
      assert.equal(scope, 'arcade')
      heard.push(name)
    },
    (scope) => assert.equal(scope, 'arcade'),
  )
  sound.play('pad')
  sound.prepare()
  sound.play('pad')
  sound.play('pair', {}, 90)
  sound.stop()
  sound.play('card')
  sound.prepare()
  t.mock.timers.tick(90)
  assert.deepEqual(heard, ['pad'])
  document.hidden = true
  sound.play('turn')
  document.hidden = false
  sound.play('pad')
  assert.deepEqual(heard, ['pad'])
  const g = { kind: 'match', turn: 2 }
  for (const [result, cue] of [
    ['win', 'win'],
    ['draw', 'bonus'],
    ['timeout', 'lose'],
    ['loss', 'lose'],
    ['crash', 'lose'],
    ['busy', null],
    ['failed', null],
  ]) {
    sound.prepare()
    heard.length = 0
    sound.play('bonus', {}, 90)
    const final = { ...g, turn: 3, result }
    sound.update(g, final)
    sound.update(g, final)
    sound.play('pad')
    t.mock.timers.tick(90)
    assert.deepEqual(heard, cue ? [cue] : [])
  }
})

test('without an audio device, starting, finishing and leaving are safe', () => {
  const sound = createArcadeSounds()
  sound.prepare()
  sound.update(null, { result: 'win' })
  sound.stop()
})

test('concurrent effects share one decode and releasing them keeps a running gift audible', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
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
        context: this,
        playbackRate: {},
        connect() {},
        disconnect() {},
        start(at, offset, duration) {
          this.clip = [offset, duration]
          voices.push(this)
        },
        stop() {
          this.stopped = true
          this.onended?.()
        },
      }
    }
  }
  const saved = new Map()
  const localStorage = { getItem: (key) => saved.get(key) }
  const gestures = new EventEmitter()
  globalThis.window = {
    AudioContext,
    localStorage,
    addEventListener: gestures.on.bind(gestures),
    removeEventListener: gestures.off.bind(gestures),
  }
  globalThis.document = Object.assign(new EventTarget(), { hidden: false })
  t.mock.method(globalThis, 'fetch', async () => new Response('sprite'))
  const leave = listenForEffects()
  const sound = createArcadeSounds()
  t.after(() => {
    sound.stop()
    leave()
    delete globalThis.window
    delete globalThis.document
  })
  gestures.emit('keydown', { type: 'keydown', isTrusted: true })
  sound.prepare()
  sound.play('pad')
  sound.play('pad')
  await setImmediate()
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal(fetch.mock.calls[0].arguments[0], '/sounds/winter.mp3')
  assert.deepEqual(
    voices.map((v) => v.clip),
    [clips.pad],
  )
  saved.set('arcade-sounds', 'off')
  gestures.emit('storage', { key: 'arcade-sounds' })
  sound.play('card')
  await setImmediate()
  assert.equal(voices.length, 1)
  saved.set('arcade-sounds', 'on')
  gestures.emit('storage', { key: 'arcade-sounds' })
  const gift = soundSprite('/sounds/gifts.mp3')()
  const output = voices[0].context
  assert.equal(gift.context, output)
  sound.update(null, { result: 'win' })
  await setImmediate()
  assert.equal(voices[0].stopped, true)
  assert.deepEqual(voices[1].clip, clips.win)
  sound.stop()
  assert.equal(voices[1].stopped, true)
  assert.ok(await gift.ready)
  assert.equal(decodes, 2)
  output.dispatchEvent(new Event('statechange'))
  assert.equal(output.state, 'running')
  output.state = 'interrupted'
  gift.release()
  t.mock.timers.tick(75)
  leave()
  gestures.emit('pointerup', { type: 'pointerup', isTrusted: true })
  assert.equal(output.state, 'interrupted')
  output.state = 'running'
  output.dispatchEvent(new Event('statechange'))
  assert.equal(output.state, 'suspended')
})
