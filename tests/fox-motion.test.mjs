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
  const supports = []
  let fox
  playForest({
    ...scene,
    ...layout,
    p,
    time: (p * scene.duration) / 1000,
    ground(key, x, y, width, lift) {
      if (key.startsWith('hero')) supports.push({ x, y, width, lift })
    },
    sprite(key, actor, frame, x, y, width, angle, opacity, face) {
      fox = { frame, face, x, y, width, angle: (angle * Math.PI) / 180, opacity }
    },
    prop(key, art, x, y, width, angle, opacity, originX, cell) {
      props.push({ key, x, y, width, opacity, originX, cell })
    },
    cue() {},
  })
  return { fox, props, supports }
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

test('The fox looks up before the star appears and follows it until it fades', () => {
  for (const side of ['left', 'right']) {
    const at = (p) => project('fox-star', p, { ...desktop, side })
    assert.equal(at(0.271).props[0].opacity, 0)
    assert.equal(at(0.271).fox.frame, 6)
    assert.equal(at(0.714).fox.frame, 6)
    assert.equal(at(0.733).fox.frame, 4)
  }
})

test('All six sparks leave the moving lamp and the first leads the gaze', () => {
  for (const side of ['left', 'right']) {
    for (const layout of [phone, desktop]) {
      const { w, size, stop } = layout
      const hold = 0.096
      const speed = (w + 1.08 * size) / (1 - 2 * hold)
      for (const [i, mark] of [stop, w - stop].entries()) {
        const at = (t) =>
          project('fox-lantern', (mark + 0.35 * size) / speed + (i + t) * hold, { ...layout, side })
        assert.equal(at(0.1).fox.frame, 7)
        assert.equal(at(0.99).fox.frame, 4)
        if (layout === desktop) assert.equal(at(0.8).fox.frame, 6)
        for (let j = 0; j < 3; j++) {
          const { fox, props } = at(0.111 + j * 0.18)
          const light = props.find((prop) => prop.key === 'spark' + i + j)
          const { x, y, width, angle } = fox
          const lx = x + (width * (95 * Math.cos(angle) - 56 * Math.sin(angle))) / 320
          const ly = y + (width * (95 * Math.sin(angle) + 56 * Math.cos(angle))) / 320
          assert.ok(Math.hypot(light.x - lx, light.y - ly) < 0.01)
          assert.ok(Math.abs(light.originX - x) < 0.01)
        }
      }
    }
  }
})

test('Snowman meets both peeks, responds to the wink and hides the gaze change under a blink', () => {
  for (const side of ['left', 'right']) {
    const at = (p) => project('fox-hide', p, { ...desktop, side }).props[0].cell
    assert.deepEqual(
      [0.12, 0.36, 0.397, 0.419, 0.483, 0.5, 0.533, 0.63, 0.675, 0.725, 0.755, 0.8, 0.9].map(at),
      [1, 4, 4, 0, 4, 3, 2, 5, 3, 5, 3, 4, 1],
    )
  }
})

test('The snowman pivots around a stationary mark even on the bend by the horn', () => {
  for (const side of ['left', 'right']) {
    for (const tap of [undefined, () => ({ pulse: 1, swing: 1, side: -1, age: 0.14 })]) {
      for (const p of [0.21, 0.29, 0.35, 0.42, 0.55, 0.63, 0.694, 0.71, 0.79]) {
        const {
          props: [prop],
        } = project('fox-hide', p, { ...desktop, side, tap })
        assert.equal(prop.originX, desktop.stop)
      }
    }
  }
})

test('Boot roll cannot speed up the height transfer along a curved path', () => {
  for (const scene of scenes.filter((s) => s.actor === 'fox')) {
    for (const side of ['left', 'right']) {
      for (let i = 1; i < 370; i++) {
        const s = {
          ...desktop,
          side,
          id: scene.id,
          p: i / 370,
          time: (i * scene.duration) / 370000,
          cue() {},
          prop() {},
          sprite(key, actor, frame, x, y, width, angle, opacity, face, origin) {
            if (frame < 10) return
            const path = x - width * (140 / 320) * Math.sin((angle * Math.PI) / 180)
            assert.ok(Math.abs(origin - path) < 1e-6, scene.id + ' drift at ' + i)
          },
        }
        playForest(s)
      }
    }
  }
})

test('Both peeks face the player and blink on the same planted boots', () => {
  for (const [p, frame] of [
    [0.336, 4],
    [0.36, 8],
    [0.395, 9],
    [0.407, 8],
    [0.415, 4],
  ]) {
    const first = project('fox-hide', p)
    const second = project('fox-hide', p + 0.248)
    assert.equal(first.fox.frame, frame)
    assert.equal(second.fox.frame, frame)
    assert.equal(first.fox.face, -second.fox.face)
    assert.ok(Math.abs(first.fox.angle + second.fox.angle) < 1e-8)
    assert.equal(first.supports.length, 2)
    for (const [i, boot] of first.supports.entries()) {
      assert.ok(Math.abs(boot.x + second.supports[i].x - desktop.stop * 2) < 1e-8)
      assert.ok(Math.abs(boot.lift - second.supports[i].lift) < 1e-8)
    }
    assert.equal(first.supports[0].lift, 0)
  }
})

test('Heel and sole share a footprint until weight transfers, including on the mirrored bank', () => {
  for (const layout of [desktop, phone]) {
    for (const side of ['left', 'right']) {
      for (const fps of [24, 30, 60]) {
        for (const scene of scenes.filter(({ actor }) => actor === 'fox')) {
          let previous
          let total = 0,
            planted = 0
          const count = (scene.duration * fps) / 1000
          for (let i = 0; i + 0.5 < count; i++) {
            const { fox, supports } = project(scene.id, (i + 0.5) / count, { ...layout, side })
            const leg = Math.floor((fox.frame - 10) / 4)
            const x = side === 'right' ? layout.w - supports[0].x : supports[0].x
            if (leg >= 0 && previous?.leg === leg && previous.face === fox.face) {
              const slide = Math.abs(previous.x - x) / fox.width
              assert.ok(slide < 0.025, scene.id + ' ' + fps + ' ' + i)
              if (slide < 1e-8) planted++
              total++
            }
            previous = { x, leg, face: fox.face }
          }
          assert.ok(total > 3 * fps && planted > 0.9 * total)
        }
      }
    }
  }
})
