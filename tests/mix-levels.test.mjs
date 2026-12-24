import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { prefs } from '../src/prefs.js'
import { effectsBus, getMix, refreshMix, setMix, mixMusic, makeRoom } from '../src/music/mix.js'

const channels = ['ui', 'tree', 'arcade', 'scene']

beforeEach((t) => {
  const saved = new Map()
  globalThis.window = {
    localStorage: {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => saved.set(key, value),
      removeItem: (key) => saved.delete(key),
    },
  }
  t.after(() => delete globalThis.window)
  refreshMix()
})

test('each channel remembers its level across reloads, including a muted arcade', async () => {
  const defaults = { ...getMix() }
  for (const key of channels) assert.equal(defaults[key], 100, key)
  setMix('scene', 20)
  assert.deepEqual(getMix(), { ...defaults, scene: 20 })
  setMix('tree', 85)
  setMix('ui', 40)
  setMix('arcade', 65)
  setMix('arcade', 0)
  const reload = await import('../src/music/mix.js?reload')
  const expected = { ...defaults, ui: 40, tree: 85, arcade: 0, scene: 20 }
  assert.deepEqual(reload.getMix(), expected)
  reload.setChannelEnabled('arcade', true)
  assert.deepEqual(reload.getMix(), { ...expected, arcade: 65 })
})

test('legacy switches from another tab mute and restore only the matching channel', () => {
  for (const [channel, key] of [
    ['scene', 'sceneSounds'],
    ['arcade', 'arcade-sounds'],
  ]) {
    setMix(channel, 35)
    const before = { ...getMix() }
    prefs.setItem(key, 'off')
    refreshMix({ key })
    assert.deepEqual(getMix(), { ...before, [channel]: 0 })
    prefs.setItem(key, 'on')
    refreshMix({ key })
    assert.deepEqual(getMix(), before)
  }
})

test('connected footsteps and glass have independent gains feeding the same effects control', () => {
  const context = {
    currentTime: 2,
    destination: {},
    createGain() {
      return {
        gain: {
          setTargetAtTime(value) {
            this.value = value
          },
        },
        connect(output) {
          this.output = output
          return output
        },
      }
    },
  }
  const buses = channels.map((key) => effectsBus(context, key))
  const master = buses[0].output
  for (const bus of buses) assert.equal(bus.output, master)
  assert.equal(master.output, context.destination)
  assert.equal(effectsBus(context, 'reward'), buses[0])
  const gains = () => buses.map((bus) => bus.gain.value)
  assert.deepEqual(gains(), [1, 1, 1, 1])
  setMix('scene', 20)
  assert.deepEqual(gains(), [1, 1, 1, 0.2])
  setMix('ui', 40)
  setMix('arcade', 0)
  setMix('tree', 85)
  setMix('effects', 50)
  const before = { ...getMix() }
  setMix('enabled', false)
  assert.equal(master.gain.value, 0)
  assert.deepEqual(getMix(), { ...before, enabled: false })
  setMix('enabled', true)
  assert.equal(master.gain.value, 0.5)
  assert.deepEqual(gains(), [0.4, 0.85, 0, 0.2])
})

test('adjusting a silent group does not lift master mute or duck the gramophone', (t) => {
  const song = { paused: true, volume: 1 }
  const leave = mixMusic(song)
  t.after(leave)
  const normal = song.volume
  setMix('enabled', false)
  setMix('scene', 20)
  makeRoom(1000, 'scene')
  assert.equal(song.volume, normal)
  assert.equal(getMix().enabled, false)
  setMix('enabled', true)
  assert.equal(getMix().scene, 20)
  makeRoom(1000, 'scene')
  const quiet = song.volume
  assert.ok(quiet < normal)
  makeRoom(800, 'tree')
  assert.ok(song.volume < quiet)
  const ringing = song.volume
  setMix('scene', 0)
  assert.equal(song.volume, ringing)
  setMix('tree', 0)
  assert.equal(song.volume, normal)
  makeRoom(800, 'scene')
  assert.equal(song.volume, normal)
})
