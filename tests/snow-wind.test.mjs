import test from 'node:test'
import assert from 'node:assert/strict'
import { fallingSnow, snowDrift } from '../src/snowfall.js'
import { startWind, windDuration } from '../src/parade/wind.js'

function layer(t) {
  const game = new EventTarget()
  const nodes = []
  globalThis.window = Object.assign(new EventTarget(), {
    innerWidth: 390,
    innerHeight: 844,
    matchMedia: () => ({ matches: false }),
  })
  globalThis.document = Object.assign(new EventTarget(), {
    hidden: false,
    documentElement: { dataset: {} },
  })
  globalThis.Image = class {
    style = {}
    animations = []
    animate(keys, options) {
      const animation = {
        keys,
        options,
        currentTime: 0,
        playState: 'running',
        pause() {
          this.playState = 'paused'
        },
        play() {
          this.playState = 'running'
        },
        cancel() {
          this.playState = 'idle'
        },
      }
      this.animations.push(animation)
      return animation
    }
    remove() {
      nodes.splice(nodes.indexOf(this), 1)
    }
  }
  const host = {
    parentElement: game,
    append: (node) => nodes.push(node),
    animate: true,
    hasAttribute: () => false,
  }
  const snow = fallingSnow(host)
  let gust
  t.after(() => {
    gust?.abort()
    snow.stop()
    delete globalThis.window
    delete globalThis.document
    delete globalThis.Image
  })
  return {
    nodes,
    snow,
    game,
    blow(side, time) {
      gust?.abort()
      gust = new AbortController()
      startWind(side, gust.signal, time)
      return gust
    },
  }
}

test('Wind advances flakes with depth parallax and ceases at their own ground contact', (t) => {
  const { blow } = layer(t)
  const storm = { startedAt: 100, duration: windDuration }
  for (const [side, direction] of [
    ['left', 1],
    ['right', -1],
  ]) {
    blow(side, storm.startedAt)
    const drift = (index, landAt = 9000) =>
      snowDrift(
        {
          left: 50,
          index,
          landAt,
          animation: { currentTime: 100 },
        },
        { ...storm, direction },
        storm.startedAt,
      )
    const distances = [1, 0, 2].map((index) => {
      const { translate, duration, drift: x } = drift(index)
      assert.equal(duration, windDuration)
      assert.ok(translate.length <= 42)
      const z = translate.map((v) => parseFloat(v.split(' ')[2]))
      assert.ok(Math.max(...z) > 1 && Math.min(...z) < -1)
      assert.equal(Math.abs(z.at(-1)), 0)
      assert.equal(x[0], 0)
      assert.ok(x.every((v, i) => !i || direction * (v - x[i - 1]) >= 0))
      return direction * x.at(-1)
    })
    assert.ok(distances[0] > 4)
    assert.ok(distances[0] < distances[1] && distances[1] < distances[2])
    assert.equal(drift(2, 1950).duration, 1850)
    assert.equal(drift(2, 150), undefined)
    assert.equal(drift(2, 90), undefined)
  }
})

test('Snow keeps its new lane on skip, stops when hidden, and uses the same elements and assets', (t) => {
  const { snow, nodes, blow, game } = layer(t)
  snow.update(1)
  const assets = nodes.map((node) => node.src)
  // The first flake always starts in the upper third, clear of the ground.
  const node = nodes[0]
  const start = parseFloat(node.style.left)
  const first = blow('left')
  const gust = node.animations[1]
  assert.ok(gust.keys.translate)
  game.dispatchEvent(new CustomEvent('fir-cue', { detail: { kind: 'gust', x: 0, power: 1 } }))
  assert.equal(node.animations.length, 2)
  gust.currentTime = gust.options.duration * 0.53
  first.abort()
  assert.equal(gust.playState, 'idle')
  assert.ok(parseFloat(node.style.left) > start)
  assert.deepEqual(
    nodes.map((node) => node.src),
    assets,
  )
  blow('right')
  const second = node.animations.at(-1)
  document.hidden = true
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(second.playState, 'idle')
  assert.equal(node.animations[0].playState, 'paused')
  document.hidden = false
  document.documentElement.dataset.motion = 'off'
  snow.update(1)
  const count = node.animations.length
  blow('left')
  assert.equal(node.animations.length, count)
  snow.stop()
  assert.equal(nodes.length, 0)
})
