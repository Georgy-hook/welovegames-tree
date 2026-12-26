import assert from 'node:assert/strict'
import test from 'node:test'
import { holdDrag } from '../src/tree/dragOrnament.js'
import { bindTurnLayer, createTurns } from '../src/tree/useTreeTurns.js'

function install(t, values) {
  for (const [name, value] of Object.entries(values)) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true })
    t.after(() => {
      if (saved) Object.defineProperty(globalThis, name, saved)
      else delete globalThis[name]
    })
  }
}

function clock(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const frames = new Map()
  let time = 0,
    ticket = 0
  t.mock.method(performance, 'now', () => time)
  install(t, {
    document: Object.assign(new EventTarget(), { documentElement: { dataset: {} } }),
    window: Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false }) }),
    requestAnimationFrame(fn) {
      frames.set(++ticket, fn)
      return ticket
    },
    cancelAnimationFrame(key) {
      frames.delete(key)
    },
  })
  return {
    frames,
    at(now) {
      time = now
    },
    paint(stamp = time) {
      const callbacks = [...frames.values()]
      frames.clear()
      for (const fn of callbacks) fn(stamp)
    },
  }
}

test('a late callback samples the throw at delivery, with one final exact angle', (t) => {
  const { at, paint, frames } = clock(t)
  const turns = createTurns(null, 'world', assert.fail)
  const close = turns.start()
  const samples = []
  turns.subscribe((rows) => samples.push(rows[0][1]))
  at(20)
  turns.release('ball', 314, false, { duration: 400, travel: 100, swing: -0.5 })
  paint(20)
  at(120)
  paint(35)
  at(420)
  paint(200)
  const queued = frames.size
  close()
  assert.deepEqual(samples, [314, 54 - 100 * 0.75 ** 4, 54])
  assert.equal(queued, 0)
})

test('a replaced button takes over a throw and can be turned back before it settles', (t) => {
  const { at, paint } = clock(t)
  const turns = createTurns(null, 'world', assert.fail)
  const close = turns.start()
  const button = () => ({
    dataset: { ornament: 'ball', projected: '' },
    style: { setProperty: assert.fail, removeProperty() {} },
  })
  const original = button()
  let node = original
  const angles = []
  const layer = bindTurnLayer(
    { querySelectorAll: () => [node] },
    { turn: (rows) => angles.push(rows[0][1]) },
    turns,
  )
  layer.collect()
  turns.release('ball', 25, false, { duration: 400, travel: 100, swing: -0.5 })
  at(80)
  paint()
  const current = turns.angle('ball')
  assert.ok(current > 25 && current < 125)
  node = button()
  layer.collect()
  assert.equal(angles.at(-1), current)
  assert.equal(node.dataset.turn, original.dataset.turn)
  turns.preview('ball', current - 9)
  at(500)
  paint()
  assert.equal(angles.at(-1), current - 9)
  assert.notEqual(node.dataset.turn, original.dataset.turn)
  turns.cancel('ball')
  at(800)
  paint()
  assert.equal(angles.at(-1), 0)
  assert.equal(node.dataset.turn, undefined)
  layer.dispose()
  close()
})

function gesture(t) {
  const timer = clock(t)
  const log = []
  const root = Object.assign(new EventTarget(), {
    isConnected: true,
    dataset: {},
    closest: () => null,
    setPointerCapture(id) {
      this.captured = id
    },
    hasPointerCapture(id) {
      return this.captured === id
    },
    releasePointerCapture() {
      this.captured = null
    },
  })
  function fire(type, time, x = 0, y = 0, pointerId = 7) {
    timer.at(time)
    const event = Object.assign(new Event(type, { cancelable: true }), {
      clientX: 100 + x,
      clientY: 210 + y,
      pointerId,
      isPrimary: pointerId === 7,
      pointerType: 'touch',
      button: 0,
    })
    Object.defineProperty(event, 'timeStamp', { value: time })
    window.dispatchEvent(event)
    return event
  }
  function start(time, turnOnly = true) {
    const down = fire('pointerdown', time)
    return holdDrag(
      { currentTarget: root, nativeEvent: down },
      {
        turnOnly,
        onPick: () => log.push('pick'),
        onMove: () => log.push('move'),
        onRelease: () => log.push('drop'),
        onTurn: (dx) => log.push(dx),
        onTurnEnd: (dx) => log.push('end ' + dx),
        onCancel: () => log.push('cancel'),
      },
    )
  }
  return { ...timer, fire, log, start, root }
}

test('an early touch turn ignores the later frame duplicate and keeps the final finger position', (t) => {
  const { start, fire, log, paint, frames } = gesture(t)
  window.onpointerrawupdate = null
  start(0)
  fire('pointerrawupdate', 10, 16)
  fire('pointermove', 10, 16)
  assert.deepEqual(log, [16])
  assert.equal(frames.size, 0)
  fire('pointerrawupdate', 30, 42)
  fire('pointermove', 25, 20)
  paint()
  fire('pointerup', 45, 47)
  assert.deepEqual(log, [16, 42, 'end 47'])
})

test('a resize preserves an active swipe and a shared press but cancels a placement', (t) => {
  const { log, fire, start, root } = gesture(t)
  start(0)
  fire('resize', 2)
  fire('pointermove', 10, 18)
  fire('resize', 14)
  fire('pointerup', 15, 23)
  start(30, false)
  fire('pointermove', 40, -26)
  fire('resize', 42)
  fire('pointerup', 44, -30)
  start(60, false)
  fire('pointermove', 70, 0, 20)
  fire('resize', 72)
  fire('pointerup', 74, 0, 22)
  assert.deepEqual(log, [18, 'end 23', -26, 'end -30', 'pick', 'move', 'cancel'])
  assert.equal(root.captured, null)
})

test('after resizing, pinch, blur and changing trees still release capture once', (t) => {
  const { fire, log, root, start, paint } = gesture(t)
  for (const [index, reason] of ['pinch', 'blur', 'switch'].entries()) {
    const time = index * 100
    const close = start(time)
    fire('pointermove', time + 10, 16)
    fire('pointermove', time + 12, 21)
    fire('resize', time + 13)
    assert.equal(root.captured, 7)
    if (reason === 'pinch')
      assert.equal(fire('pointerdown', time + 14, 30, 0, 8).defaultPrevented, false)
    else if (reason === 'blur') fire('blur', time + 14)
    else close()
    fire('pointerup', time + 15, 40)
    paint()
    close()
    assert.equal(root.captured, null)
  }
  assert.deepEqual(log, [16, 'cancel', 16, 'cancel', 16, 'cancel'])
})

test('a delayed paint does not hold a fresh swipe sample behind an older queued one', (t) => {
  const { start, log, fire, frames, paint } = gesture(t)
  start(0)
  fire('pointermove', 10, 12)
  fire('pointermove', 12, 15)
  fire('pointermove', 14, 17)
  assert.deepEqual(log, [12])
  assert.equal(frames.size, 1)
  fire('pointermove', 110, 63)
  assert.deepEqual(log, [12, 63])
  paint()
  fire('pointerup', 120, 71)
  assert.deepEqual(log, [12, 63, 'end 71'])
})

test('growth keeps the turn index current across 130 + 20 buttons, remounts and previews', (t) => {
  let observer, receive, disposed
  class Observer {
    records = []
    constructor(update) {
      this.update = update
      observer = this
    }
    observe() {}
    takeRecords() {
      return this.records.splice(0)
    }
    disconnect() {
      disposed = true
    }
  }
  install(t, { MutationObserver: Observer })
  let scans = 0
  const nodes = []
  const root = {
    nodeType: 1,
    querySelectorAll() {
      scans++
      return nodes
    },
  }
  const mount = (id) => ({
    dataset: { ornament: String(id), projected: '' },
    style: { setProperty: assert.fail, removeProperty() {} },
    parentNode: root,
  })
  for (let i = 0; i < 130; i++) nodes.push(mount(i))
  const uploads = []
  const view = { turn: (rows) => uploads.push([rows, nodes[3].dataset.turn]) }
  const layer = bindTurnLayer(root, view, {
    subscribe(update) {
      receive = update
      return () => (receive = null)
    },
    angle: (id) => (id === '3' ? 100 : 0),
  })
  layer.collect()
  for (let i = 130; i < 150; i++) {
    const node = mount(i)
    nodes.push(node)
    observer?.records.push({ addedNodes: [node], removedNodes: [] })
    layer.collect()
    layer.collect()
  }
  receive([
    ['3', 102.5],
    ['149', 218],
    ['late', 35],
  ])
  assert.deepEqual(uploads.at(-1), [
    [
      ['3', 102.5],
      ['149', 218],
    ],
    '100',
  ])
  assert.equal(nodes[3].dataset.turn, '103')
  assert.equal(nodes[149].dataset.turn, '218')
  const previous = nodes[3]
  previous.parentNode = null
  const replacement = (nodes[3] = mount(3))
  observer.update([{ removedNodes: [previous], addedNodes: [replacement] }])
  assert.equal(replacement.dataset.turn, '100')
  receive([['3', 127]])
  assert.equal(previous.dataset.turn, '103')
  assert.equal(replacement.dataset.turn, '127')
  const preview = mount('preview')
  nodes.push(preview)
  observer.records.push({ addedNodes: [preview], removedNodes: [] })
  layer.collect('new', 36)
  layer.collect('new', 81)
  assert.equal(preview.dataset.turn, '81')
  receive([['new', 90]])
  assert.deepEqual(uploads.at(-1)[0], [['preview', 90]])
  layer.dispose()
  assert.equal(receive, null)
  assert.equal(disposed, true)
  assert.equal(scans, 1)
})
