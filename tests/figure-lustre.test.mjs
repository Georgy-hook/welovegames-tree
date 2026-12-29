import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lightCeramic, reflectPose, releaseLustre } from '../src/tree/figureLustre.js'

test('moving porcelain reuses its pose and pulse, switches light banks and leaves no glow at dawn', (t) => {
  const document = { documentElement: { dataset: { motion: 'on' } } }
  const media = { matches: false }
  const window = { matchMedia: () => media }
  for (const [key, value] of Object.entries({ document, window })) {
    const old = globalThis[key]
    globalThis[key] = value
    t.after(() => (old === undefined ? delete globalThis[key] : (globalThis[key] = old)))
  }
  const samples = [],
    animations = []
  const mask = { width: 92, height: 126 }
  const context = {
    drawImage(source, x, y) {
      assert.equal(source, mask)
      samples.push([x, y])
    },
    fillRect() {
      assert.equal(this.globalCompositeOperation, 'source-in')
    },
  }
  const lustre = {
    dataset: {},
    style: {},
    animate(frames, options) {
      const animation = {
        id: options.id,
        playState: 'running',
        cancel() {
          this.playState = 'idle'
        },
      }
      animations.push(animation)
      return animation
    },
    getContext(type) {
      assert.equal(type, '2d')
      return context
    },
  }
  const part = { previous: { x: 220, y: 430, height: 60 }, shadow: { firstElementChild: mask }, lustre }
  const source = { r: 0.39, g: 0.125, b: 0.02, side: 0.75, channel: 0 }
  const game = {
    nightLight: (...args) => {
      assert.deepEqual(args, [220, 430, 60])
      return source
    },
  }
  lightCeramic(game, part, 0)
  const count = samples.length
  assert.ok(count > 1)
  assert.ok(samples.at(-1)[0] < 0 && samples.at(-1)[1] > 0)
  assert.equal(animations[0].startTime, 0)
  lightCeramic(game, part, 0)
  assert.equal(samples.length, count)
  source.side = -0.75
  lightCeramic(game, part, 0)
  assert.ok(samples.at(-1)[0] > 0)
  reflectPose(mask, lustre)
  assert.equal(samples.length, count * 3)
  assert.equal(animations.length, 1)
  const tint = context.fillStyle
  lightCeramic(game, part, 1)
  assert.notEqual(context.fillStyle, tint)
  source.channel = 1
  lightCeramic(game, part, 1)
  assert.equal(animations[0].playState, 'idle')
  assert.equal(animations[1].id, 'night-light-1')
  media.matches = true
  lightCeramic(game, part, 1)
  assert.equal(animations[1].playState, 'idle')
  assert.ok(lustre.style.opacity > 0)
  media.matches = false
  source.channel = null
  lightCeramic(game, part, 1)
  assert.equal(animations.length, 2)
  assert.equal(lustre.dataset.channel, 'steady')
  assert.ok(lustre.style.opacity > 0)
  source.channel = 2
  lightCeramic(game, part, 1)
  assert.equal(animations[2].id, 'night-light-2')
  const last = samples.length
  lightCeramic({}, part, 1)
  assert.equal(animations[2].playState, 'idle')
  reflectPose(mask, lustre)
  assert.equal(samples.length, last)
  assert.equal(lustre.dataset.channel, undefined)
  releaseLustre(lustre)
})
