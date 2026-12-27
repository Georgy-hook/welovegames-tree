import { test } from 'node:test'
import assert from 'node:assert/strict'
import { figureIds } from '../shared/figurines.mjs'
import { startWind } from '../src/parade/wind.js'
import { figureGiftBounds, figureSeats } from '../src/tree/figureSeats.js'
import { figureTaps } from '../src/tree/useFigureInput.js'
import {
  figureImpulse,
  figureRoom,
  figureSpring,
  rockFigure,
  watchFigureMotion,
} from '../src/tree/figureMotion.js'

const free = { left: 0.145, right: 0.145 }

test('one knock per short tap, second tap inspects even without native double click', () => {
  const taps = figureTaps()
  function tap(id, time, type = 'touch', detail = 1, duration = 45, dx = 0) {
    const down = { pointerType: type, timeStamp: time, clientX: 100, clientY: 10 }
    taps.release(id, down, { ...down, timeStamp: time + duration, clientX: 100 + dx })
    return taps.click(id, detail)
  }
  assert.equal(tap('frog', 0), 'knock')
  assert.equal(taps.click('frog', 1), undefined)
  assert.equal(tap('frog', 400), 'inspect')
  assert.equal(tap('frog', 450), 'knock')
  assert.equal(tap('frog', 851), 'knock')
  assert.equal(tap('gnome', 900), 'knock')
  assert.equal(tap('gnome', 1000, 'mouse'), 'knock')
  assert.equal(tap('gnome', 1100, 'mouse', 2), 'inspect')
  assert.equal(tap('frog', 1200, 'touch', 1, 330), undefined)
  assert.equal(tap('frog', 1600, 'mouse', 1, 50, -7), undefined)
  assert.equal(tap('frog', 1700), 'knock')
  taps.clear()
  assert.equal(taps.click('frog', 1), undefined)
  assert.equal(tap('frog', 1800), 'knock')
  assert.equal(taps.click('frog', 0), 'inspect')
})

test('ground impacts spread outwards in unscaled field coordinates and have finite reach', () => {
  const seat = Object.freeze({ x: 30, y: 120 })
  const hit = { x: 60, y: 120, radius: 60 }
  assert.equal(figureImpulse(seat, hit), -0.5)
  assert.equal(figureImpulse(seat, { ...hit, direction: 1, strength: 0.4 }), 0.2)
  assert.equal(figureImpulse(seat, { ...hit, y: 60 }), 0)
  assert.equal(figureImpulse(seat, { ...hit, x: 30, strength: 20 }), 1)
  for (const bad of [null, {}, { ...hit, radius: -1 }, { ...hit, x: NaN }])
    assert.equal(figureImpulse(seat, bad), 0)
})

test('lighter figurines respond faster, rebound and settle exactly even after a stalled frame', () => {
  for (const fps of [20, 60, 144]) {
    const light = figureSpring('gnome4')
    const heavy = figureSpring('frog')
    rockFigure(light, free, 1 / fps, 0, 0.6)
    rockFigure(heavy, free, 1 / fps, 0, 0.6)
    assert.ok(light.angle > heavy.angle && heavy.angle > 0)
    let rebound = false
    for (let i = 0; i < fps * 3; i++) {
      rockFigure(heavy, free, i === 2 ? 3 : 1 / fps, 0)
      rebound ||= heavy.angle < 0
    }
    assert.ok(rebound)
    assert.equal(heavy.angle, 0)
    assert.equal(heavy.speed, 0)
  }
})

test('packed rows keep hits and rocked silhouettes clear of neighbours and gift boxes', () => {
  for (const [width, height, top, h, rail] of [
    [320, 568, 178, 270, 0],
    [390, 844, 219, 484, 0],
    [480, 280, 56, 135, 81],
    [1366, 768, 93, 529, 139],
    [3440, 1440, 109, 1168, 154],
  ]) {
    const area = { left: 47, top: 13, width, height }
    const view = { left: area.left + rail, top: area.top + top, width: width - 2 * rail, height: h }
    const controls = { right: area.left + (rail || width), width: rail || width }
    const seats = figureSeats(view, area, controls, figureIds, 1)
    const gifts = figureGiftBounds(view, area, 1)
    const obstacles = [...seats, ...gifts]
    const before = structuredClone(seats)
    const boxes = seats.map((s) => {
      const room = figureRoom(s, obstacles, area)
      const [t, r, b, l] = room.inset.split(' ').map(parseFloat)
      const body = figureSpring(s.id)
      for (let i = 0; i < 80; i++) {
        rockFigure(body, room, 1 / 30, i < 40 ? 1 : -1, (i % 3) - 1)
        assert.ok(body.angle <= room.right && body.angle >= -room.left)
      }
      const lift = (Math.max(room.left, room.right) * s.width) / 2
      return {
        x: s.x,
        y: s.y,
        w: s.width / 2,
        h: s.height,
        hit: [-l, -r, -t, -b],
        tilt: [room.left * s.height, room.right * s.height, lift, lift],
      }
    })
    for (const g of gifts)
      boxes.push({ x: g.x, y: g.y, w: g.width / 2, h: g.height, hit: [0, 0, 0, 0], tilt: [0, 0, 0, 0] })
    for (const [i, a] of boxes.entries())
      for (const b of boxes.slice(i + 1)) {
        for (const key of ['hit', 'tilt']) {
          const [l, r, t, d] = a[key]
          const [L, R, T, D] = b[key]
          const gap = Math.max(
            b.x - b.w - L - a.x - a.w - r,
            a.x - a.w - l - b.x - b.w - R,
            b.y - b.h - T - a.y - d,
            a.y - a.h - t - b.y - D,
          )
          assert.ok(gap >= -1e-6, JSON.stringify({ width, a, b, key, gap }))
        }
      }
    assert.deepEqual(seats, before)
  }
})

test('the field wakes only on contact, yields to input and stops on reduced motion and cleanup', (t) => {
  const previous = {}
  let next,
    reduced = false,
    editing = false
  const root = new EventTarget()
  const doc = Object.assign(new EventTarget(), { documentElement: { dataset: {} } })
  for (const [name, value] of Object.entries({
    window: Object.assign(root, { matchMedia: () => ({ matches: reduced }) }),
    document: doc,
    requestAnimationFrame: (cb) => {
      assert.equal(next, undefined)
      next = cb
      return 1
    },
    cancelAnimationFrame: () => {
      next = undefined
    },
  })) {
    previous[name] = globalThis[name]
    globalThis[name] = value
  }
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key]
      else globalThis[key] = value
    }
  })
  const game = new EventTarget()
  const node = Object.assign(new EventTarget(), {
    parentElement: game,
    figureSeats: [{ id: 'frog', x: 10, y: 15 }],
    querySelector: () => editing,
  })
  const style = new Map()
  style.setProperty = style.set
  style.removeProperty = style.delete
  const narrow = { left: 0.018, right: 0.018 }
  const close = watchFigureMotion(node, new Map([['frog', { button: { style }, room: narrow }]]))
  const knock = (id = 'frog', offset = 0) =>
    node.dispatchEvent(new CustomEvent('figure-knock', { detail: { id, offset } }))
  const hit = (x = 10) =>
    game.dispatchEvent(new CustomEvent('figure-impact', { detail: { x, y: 15, radius: 20 } }))
  const tick = (time) => {
    const run = next
    next = undefined
    run(time)
  }
  hit(200)
  knock('gnome')
  assert.equal(next, undefined)
  for (const [offset, sign] of [
    [0, 1],
    [0, -1],
    [0.35, -1],
    [-0.3, 1],
  ]) {
    knock('frog', offset)
    const start = performance.now()
    tick(start + 70)
    const angle = parseFloat(style.get('--figure-lean'))
    assert.equal(Math.sign(angle), sign)
    assert.ok(Math.abs(angle) <= narrow.right)
    assert.match(style.get('--figure-nod'), /^rotateX\(/)
    for (let i = 5; i < 160 && next; i++) tick(start + i * 20)
    assert.equal(next, undefined)
    assert.equal(style.size, 0)
  }
  hit()
  hit()
  tick(performance.now() + 20)
  assert.ok(style.has('--figure-lean'))
  node.dispatchEvent(new Event('pointerdown'))
  assert.equal(next, undefined)
  assert.equal(style.size, 0)
  editing = true
  hit()
  knock()
  assert.equal(next, undefined)
  editing = false
  hit()
  reduced = true
  tick(performance.now() + 20)
  hit()
  knock()
  assert.equal(next, undefined)
  reduced = false
  const gust = new AbortController()
  const now = performance.now()
  startWind('right', gust.signal, now - 1700)
  tick(now + 50)
  assert.ok(parseFloat(style.get('--figure-lean')) < 0)
  gust.abort()
  for (let i = 3; i < 160 && next; i++) tick(now + i * 20)
  assert.equal(next, undefined)
  assert.equal(style.size, 0)
  hit()
  close()
  hit()
  knock()
  assert.equal(next, undefined)
})
