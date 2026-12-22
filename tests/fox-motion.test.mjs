import test from 'node:test'
import assert from 'node:assert/strict'
import { scenes } from '../src/parade/catalog.js'
import { playForest } from '../src/parade/forest.js'

const desktop = { w: 1366, size: 108, stop: 375, treeWidth: 408, floor: 430 }
const phone = {
  w: 390,
  size: 60,
  stop: 46,
  treeWidth: 324,
  top: 202,
  floor: 363,
  gramophone: { left: 21, right: 88, bottom: 489 },
  slope: () => 0,
}

function project(id, p, layout = desktop) {
  const scene = scenes.find((entry) => entry.id === id)
  const props = []
  let fox
  playForest({
    ...scene,
    ...layout,
    p,
    time: (p * scene.duration) / 1000,
    sprite(key, actor, frame, x, y, width, angle, opacity) {
      fox = { frame, x, y, width, angle: (angle * Math.PI) / 180, opacity }
    },
    prop(key, art, x, y, width, angle, opacity, originX) {
      props.push({ key, x, y, width, opacity, originX })
    },
    cue() {},
  })
  return { fox, props }
}

test('The fox follows the falling star and holds it in the light through the catch', () => {
  const pose = (p) => project('fox-star', p).fox.frame
  assert.deepEqual([0.31, 0.37, 0.39, 0.43, 0.52, 0.58, 0.61, 0.68].map(pose), [6, 5, 4, 7, 7, 4, 5, 6])
  for (const p of [0.453, 0.47, 0.49, 0.52, 0.534]) {
    const {
      fox,
      props: [star],
    } = project('fox-star', p)
    const { x, y, width, angle } = fox
    // Lamp centre at (255,216) on a 320 pixel pose. Follow the hand
    // during the recoil, with the same slope offset as the actor.
    const expectedX = x + (width * (95 * Math.cos(angle) - 56 * Math.sin(angle))) / 320
    const expectedY = y + (width * (95 * Math.sin(angle) + 56 * Math.cos(angle))) / 320
    assert.ok(Math.hypot(star.x - expectedX, star.y - expectedY) < 0.01)
    assert.equal(star.originX, x)
  }
})

test('All six lantern sparks fit the phone and clear the instrument from either direction', () => {
  for (const side of ['left', 'right']) {
    const sparks = new Set()
    for (const id of ['fox-lantern', 'fox-star']) {
      for (let i = 0; i < 360; i++) {
        const { props } = project(id, i / 360, { ...phone, side })
        for (const { key, x, y, width, opacity } of props) {
          if (opacity < 0.05) continue
          if (id === 'fox-lantern') sparks.add(key)
          const cx = side === 'left' ? x : phone.w - x
          assert.ok(cx > width / 2 && cx + width / 2 < phone.w)
          const g = phone.gramophone
          if (cx + width / 2 >= g.left && cx - width / 2 <= g.right)
            assert.ok(y + phone.top - width / 2 > g.bottom, id + ' ' + side + ' ' + i)
        }
      }
    }
    assert.equal(sparks.size, 6)
  }
})

test('The eight walk poses stay in order at 30 Hz without a last-second dash', () => {
  for (const scene of scenes.filter((s) => s.actor === 'fox')) {
    for (const layout of [desktop, phone]) {
      let prev
      const used = new Set()
      for (let i = 0; i < scene.duration * 0.03; i++) {
        const { fox } = project(scene.id, i / (scene.duration * 0.03), layout)
        if (fox.frame >= 10) used.add(fox.frame)
        if (prev) {
          const speed = (30 * Math.abs(fox.x - prev.x)) / fox.width
          assert.ok(speed < 2.3, scene.id + ' ' + speed)
          if (fox.frame >= 10 && prev.frame >= 10) {
            const step = Math.abs(fox.frame - prev.frame)
            assert.ok(step <= 1 || step === 7, scene.id + ' ' + i)
          }
        }
        prev = fox
      }
      assert.equal(used.size, 8)
    }
  }
})
