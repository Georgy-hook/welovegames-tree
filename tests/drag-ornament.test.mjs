import { test } from 'node:test'
import assert from 'node:assert/strict'
import { carriedTarget, holdDrag, dragTarget, gripOffset } from '../src/tree/dragOrnament.js'
import { growth } from '../src/tree/growth.js'
import { arrange } from '../src/tree/layout.js'
import { branchPoint } from '../server/placement.mjs'

function pointer(t, pointerType = 'touch', callbacks = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const log = []
  globalThis.window = new EventTarget()
  globalThis.document = new EventTarget()
  globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 16)
  globalThis.cancelAnimationFrame = clearTimeout
  t.after(() => {
    for (const key of ['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame'])
      delete globalThis[key]
  })
  const root = Object.assign(new EventTarget(), {
    dataset: {},
    closest: () => null,
    isConnected: true,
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
  const props = { pointerId: 7, isPrimary: true, clientX: 100, clientY: 210, pointerType, button: 0 }
  const fire = (type, options = {}, target = window) => {
    const { timeStamp, ...rest } = options
    const event = Object.assign(new Event(type, { cancelable: true }), props, rest)
    if ('timeStamp' in options) Object.defineProperty(event, 'timeStamp', { value: timeStamp })
    target.dispatchEvent(event)
    return event
  }
  const press = (nativeEvent) =>
    holdDrag(
      { ...props, currentTarget: root, nativeEvent },
      {
        onPick: (p) => log.push('pick ' + p.clientX),
        onMove: (p) => log.push('preview ' + p.clientX),
        onRelease: (p) => log.push('release ' + p.clientX),
        onCancel: () => log.push('cancel'),
        ...callbacks,
      },
    )
  return { root, log, fire, cancel: press(), press }
}

function turningPointer(t, pointerType = 'touch', options = {}) {
  const device = pointer(t, pointerType, {
    onTurn: (dx, down) => device.log.push(['turn', dx, down.clientX]),
    onTurnEnd: (dx, down) => device.log.push(['end', dx, down.clientX]),
    ...options,
  })
  return device
}

// Each pair gives elapsed milliseconds and signed CSS pixels from the press.
// Deliver the whole gesture before a paint, with the last point on pointerup.
function flicks(t) {
  const results = []
  const { fire, press } = turningPointer(t, 'touch', {
    onTurnEnd: (dx, down, velocity) => results.push({ dx, down, velocity }),
  })
  fire('pointerup') // End the fixture's initial untimed tap.
  return (...points) => {
    const down = fire('pointerdown', { timeStamp: 0 })
    press(down)
    for (const [i, [timeStamp, dx, extra]] of points.entries()) {
      fire(i === points.length - 1 ? 'pointerup' : 'pointermove', {
        clientX: down.clientX + dx,
        timeStamp,
        ...extra,
      })
    }
    assert.equal(results.length, 1)
    const result = results.pop()
    assert.equal(result.down, down)
    assert.equal(result.dx, points.at(-1)[1])
    return result.velocity
  }
}

test('a turn measures signed CSS px/ms, including the final release and a flick with no move', (t) => {
  const flick = flicks(t)
  assert.equal(flick([10, 20], [20, 40], [30, 60]), 2)
  assert.equal(flick([25, -35]), -1.4)
  assert.equal(flick([18, 30], [30, 54], [40, 34]), -2, 'release reversed before the next paint')
  assert.equal(flick([15, 30], [16, 20]), 0, 'too little time to infer the new direction')
})

test('coalesced turns retain a recent reversal and ignore duplicate, foreign and stale samples', (t) => {
  const flick = flicks(t)
  const direct = flick([12, 23], [24, 47], [34, 28], [42, 12])
  const batch = [
    { timeStamp: 12, clientX: 123 },
    { timeStamp: 24, clientX: 147 },
    { timeStamp: 10, clientX: 0 },
    { timeStamp: 28, clientX: 500, pointerId: 8 },
    { timeStamp: 34, clientX: 128 },
    { timeStamp: 51, clientX: 700 },
  ]
  assert.ok(direct < -1.9)
  assert.equal(flick([34, 28, { getCoalescedEvents: () => batch }], [42, 12]), direct)
  assert.equal(flick([42, 12, { getCoalescedEvents: () => batch }]), direct)
})

test('high-rate one-pixel samples accumulate without changing the speed of a steady swipe', (t) => {
  const flick = flicks(t)
  const points = Array.from({ length: 32 }, (_, i) => [i + 1, -(i + 1)])
  assert.equal(flick(...points), flick([16, -16], [32, -32]))
  assert.equal(flick(...points), -1)
})

test('slower motion reduces inertia and a still finger fades to rest despite tiny jitter', (t) => {
  const flick = flicks(t)
  const fast = flick([16, 32], [32, 64])
  const braking = flick([16, 32], [32, 48])
  const slow = flick([16, 32], [32, 48], [48, 52], [64, 56])
  assert.ok(fast > braking && braking > slow && slow > 0 && slow < 0.5)
  assert.equal(flick([40, 3], [80, 6], [120, 9], [160, 12]), 0)
  const short = flick([20, 40], [39, 39])
  const longer = flick([20, 40], [60, 41], [84, 40])
  assert.ok(short < 2 && short > longer && longer > 0)
  assert.equal(flick([20, 40], [40, 41], [90, 39], [115, 41]), 0)
  assert.equal(flick([20, 40], [180, 40]), 0)
  assert.equal(flick([20, 40], [180, 40], [190, 25]), -1.5)
})

test('a missing, repeated or backwards clock cannot launch a turn', (t) => {
  const flick = flicks(t)
  assert.equal(flick([0, 60]), 0)
  assert.equal(flick([undefined, 60]), 0)
  assert.equal(flick([20, 40], [NaN, 45]), 0)
  assert.equal(flick([20, 40], [19, 51]), 0)
  assert.equal(flick([0.1, 25]), 0)
})

test('a quick horizontal drag turns in CSS pixels from the press and never lifts or pans', (t) => {
  const { root, log, fire } = turningPointer(t, 'mouse', { autoPan: assert.fail })
  fire('pointermove', { clientX: 104, buttons: 1 })
  assert.deepEqual(log, [])
  fire('pointermove', { clientX: 105, clientY: 212, buttons: 1 })
  assert.equal(root.captured, 7)
  assert.ok(!('holding' in root.dataset))
  fire('pointermove', { clientX: 125, buttons: 1 })
  fire('pointermove', { clientX: 92, clientY: 270, buttons: 1 })
  t.mock.timers.tick(320)
  fire('pointermove', { clientX: 87, buttons: 1 })
  fire('pointerup', { clientX: 71 })
  fire('pointerup', { clientX: 85 })
  t.mock.timers.tick(20)
  assert.deepEqual(log, [
    ['turn', 5, 100],
    ['turn', -8, 100],
    ['end', -29, 100],
  ])
  assert.equal(root.captured, null)
  assert.equal(fire('click', { detail: 0 }).defaultPrevented, false)
  assert.equal(fire('click', { detail: 1 }).defaultPrevented, true)
  assert.equal(fire('click', { detail: 1 }).defaultPrevented, false)
})

test('a flick with only a final pointerup can turn or rehang without requesting capture', (t) => {
  const { root, log, fire, press } = turningPointer(t)
  fire('pointerup', { pointerId: 9, clientX: 160 })
  fire('pointerup', { clientX: 72, clientY: 209 })
  assert.deepEqual(log, [['end', -28, 100]])
  assert.equal(fire('click', { detail: 1, pointerId: 9 }).defaultPrevented, false)
  assert.equal(fire('click', { detail: 1 }).defaultPrevented, true)
  fire('pointerdown')
  press()
  fire('pointerup', { clientX: 113, clientY: 180 })
  t.mock.timers.tick(400)
  assert.deepEqual(log, [['end', -28, 100], 'pick 100', 'release 113'])
  assert.equal(root.captured, undefined)
})

test('a vertical start or a 310 ms hold lets the owner rehang horizontally', (t) => {
  const { root, log, fire, press } = turningPointer(t)
  fire('pointermove', { clientX: 103, clientY: 220 })
  assert.equal(root.dataset.holding, '')
  fire('pointerup', { clientX: 168 })
  fire('pointerdown')
  press()
  fire('pointermove', { clientX: 108 })
  t.mock.timers.tick(309)
  assert.equal(root.captured, null)
  t.mock.timers.tick(1)
  assert.equal(root.captured, 7)
  fire('pointermove', { clientX: 59 })
  fire('pointerup', { clientX: 55 })
  assert.deepEqual(log, [
    'pick 100',
    'preview 103',
    'release 168',
    'pick 100',
    'preview 108',
    'release 55',
  ])
})

test('a late hold timer still respects the native press time and a delayed horizontal release', (t) => {
  const { fire, press, log, cancel } = turningPointer(t)
  cancel()
  const down = fire('pointerdown')
  Object.defineProperty(down, 'timeStamp', { value: down.timeStamp - 311 })
  press(down)
  fire('pointerup', { clientX: 142 })
  t.mock.timers.tick(400)
  assert.deepEqual(log, ['cancel', 'pick 100', 'release 142'])
})

test('without an onTurn handler the original drag path wins even with turn options', (t) => {
  const { fire, log } = pointer(t, 'mouse', { turnOnly: true, onTurnEnd: assert.fail })
  fire('pointermove', { clientX: 125, buttons: 1 })
  fire('pointerup', { clientX: 138 })
  assert.deepEqual(log, ['pick 100', 'preview 125', 'release 138'])
})

test('a shared or guest ornament keeps author taps and permits a turn even after a hold', (t) => {
  const { root, log, fire, press } = turningPointer(t, 'touch', { turnOnly: true })
  t.mock.timers.tick(700)
  fire('pointermove', { clientX: 108 })
  fire('pointerup', { clientX: 108 })
  assert.deepEqual(log, [])
  assert.equal(fire('click', { detail: 1 }).defaultPrevented, false)
  fire('pointerdown')
  press()
  t.mock.timers.tick(500)
  fire('pointermove', { clientX: 91 })
  fire('pointerup', { clientX: 79 })
  assert.deepEqual(log, [
    ['turn', -9, 100],
    ['end', -21, 100],
  ])
  assert.ok(!('holding' in root.dataset))
  assert.equal(fire('click', { detail: 1 }).defaultPrevented, true)
  fire('pointerdown')
  press()
  fire('pointermove', { clientY: 189 })
  fire('pointerup', { clientX: 180, clientY: 189 })
  assert.deepEqual(log.slice(2), ['cancel'])
  assert.equal(fire('click', { detail: 1 }).defaultPrevented, true)
})

test('a second finger cancels the turn and leaves both touch events available for pinch', (t) => {
  const { root, log, fire, press } = turningPointer(t)
  fire('pointermove', { clientX: 111 })
  fire('pointermove', { clientX: 125 })
  const other = { pointerId: 8, isPrimary: false }
  assert.equal(fire('pointerdown', other).defaultPrevented, false)
  assert.equal(root.captured, null)
  assert.equal(fire('pointermove', other).defaultPrevented, false)
  assert.equal(fire('pointermove', { clientX: 161 }).defaultPrevented, false)
  fire('pointerup', other)
  fire('pointerup')
  t.mock.timers.tick(400)
  assert.deepEqual(log, [['turn', 11, 100], 'cancel'])
  fire('pointerdown')
  press()
  fire('pointerup')
  assert.equal(fire('click', { detail: 1 }).defaultPrevented, false)
})

for (const reason of ['pointercancel', 'lostpointercapture', 'blur', 'modal', 'unmount']) {
  test(reason + ' cancels a queued turn exactly once, with no release or click', (t) => {
    const { root, log, fire, cancel } = turningPointer(t, 'mouse')
    fire('pointermove', { clientX: 86, buttons: 1 })
    fire('pointermove', { clientX: 53, buttons: 1 })
    if (reason === 'unmount') cancel()
    else if (reason === 'modal') root.closest = () => root
    else fire(reason, {}, reason === 'lostpointercapture' ? root : window)
    fire('pointerup', { clientX: 36 })
    cancel()
    t.mock.timers.tick(400)
    assert.deepEqual(log, [['turn', -14, 100], 'cancel'])
    assert.equal(root.captured, null)
    assert.equal(fire('click', { detail: 1 }).defaultPrevented, true)
  })
}

test('small finger drift keeps a normal click and never captures the ornament', (t) => {
  const { root, log, fire } = pointer(t)
  fire('pointermove', { clientX: 105 })
  fire('pointerup', { clientX: 105 })
  t.mock.timers.tick(500)
  assert.deepEqual(log, [])
  assert.equal(root.captured, undefined)
  assert.equal(fire('click', { detail: 1 }).defaultPrevented, false)
})

test('a long press lifts once, coalesces moves and releases at the final coordinate', (t) => {
  const { root, log, fire } = pointer(t)
  t.mock.timers.tick(320)
  assert.equal(root.captured, 7)
  fire('pointermove', { clientX: 110 })
  fire('pointermove', { clientX: 122 })
  t.mock.timers.tick(17)
  fire('pointermove', { clientX: 130 })
  fire('pointerup', { clientX: 154 })
  fire('pointerup', { clientX: 154 })
  t.mock.timers.tick(16)
  assert.deepEqual(log, ['pick 100', 'preview 100', 'preview 122', 'release 154'])
  assert.equal(root.captured, null)
  assert.equal(fire('click', { detail: 0 }).defaultPrevented, false)
  assert.equal(fire('click', { detail: 1 }).defaultPrevented, true)
  assert.equal(fire('click', { detail: 1 }).defaultPrevented, false)
})

test('a deliberate mouse drag takes hold immediately', (t) => {
  const { log, fire } = pointer(t, 'mouse')
  fire('pointermove', { clientX: 106 })
  fire('pointerup', { clientX: 130 })
  assert.deepEqual(log, ['pick 100', 'preview 106', 'release 130'])
})

test('a fast release works without intermediate frames or capture and ignores another pointer', (t) => {
  const { root, log, fire } = pointer(t)
  fire('pointerup', { pointerId: 10, clientX: 143 })
  fire('pointerup', { clientX: 127 })
  t.mock.timers.tick(500)
  assert.deepEqual(log, ['pick 100', 'release 127'])
  assert.equal(root.captured, undefined)
  assert.equal(fire('click', { detail: 1, pointerId: 10 }).defaultPrevented, false)
  assert.equal(fire('click', { detail: 1 }).defaultPrevented, true)
})

test('a reused mouse id after an interrupted drag does not swallow the next tap', (t) => {
  const { log, fire, press } = pointer(t, 'mouse')
  fire('pointermove', { clientX: 111, buttons: 1 })
  fire('pointerdown')
  press()
  fire('pointerup')
  assert.equal(fire('click', { detail: 1 }).defaultPrevented, false)
  fire('pointerdown')
  press()
  fire('pointermove', { clientX: 120, buttons: 1 })
  fire('pointerup', { clientX: 125 })
  assert.deepEqual(log, ['pick 100', 'preview 111', 'cancel', 'pick 100', 'preview 120', 'release 125'])
})

test('a mouse returning without its primary button cancels the queued move', (t) => {
  const { root, log, fire } = pointer(t, 'mouse')
  fire('pointermove', { clientX: 112, buttons: 1 })
  fire('pointermove', { clientX: 123, buttons: 1 })
  fire('pointermove', { clientX: 135, buttons: 0 })
  t.mock.timers.tick(400)
  fire('pointerup', { clientX: 149 })
  assert.deepEqual(log, ['pick 100', 'preview 112', 'cancel'])
  assert.equal(root.captured, null)
  assert.ok(!('holding' in root.dataset))
})

test('a modal opening after lift vetoes release and a failed capture never lifts', (t) => {
  const { root, log, fire, press } = pointer(t)
  t.mock.timers.tick(320)
  root.closest = () => root
  fire('pointerup', { clientX: 160 })
  assert.deepEqual(log, ['pick 100', 'preview 100', 'cancel'])
  root.closest = () => null
  root.setPointerCapture = () => {
    throw new Error('pointer lost')
  }
  fire('pointerdown')
  press()
  fire('pointermove', { clientX: 120 })
  fire('pointerup', { clientX: 141 })
  assert.deepEqual(log, ['pick 100', 'preview 100', 'cancel', 'cancel'])
})

for (const reason of [
  'pointercancel',
  'pointerdown',
  'lostpointercapture',
  'Escape',
  'unmount',
  'blur',
  'pagehide',
  'Tab',
  'visibilitychange',
]) {
  test(reason + ' restores the ornament without committing the drag', (t) => {
    const { log, fire, root, cancel } = pointer(t)
    fire('pointermove', { clientX: 116 })
    if (reason === 'unmount') cancel()
    else if (reason === 'Escape' || reason === 'Tab') fire('keydown', { key: reason })
    else if (reason === 'visibilitychange') {
      document.hidden = true
      fire(reason, {}, document)
    } else if (reason === 'pointerdown') fire('pointerdown', { pointerId: 8, isPrimary: false })
    else fire(reason, {}, reason === 'lostpointercapture' ? root : window)
    fire('pointerup', { clientX: 144 })
    cancel()
    t.mock.timers.tick(700)
    assert.equal(fire('click', { detail: 1 }).defaultPrevented, true)
    assert.deepEqual(log, ['pick 100', 'preview 116', 'cancel'])
    assert.equal(root.captured, null)
    assert.equal(fire('click', { detail: 1 }).defaultPrevented, false)
  })
}

test('a rim grab follows the contact through camera motion, including gaps and clipped edges', () => {
  const down = { clientX: 165, clientY: 190, pointerType: 'touch' }
  const grip = gripOffset(down, { left: 120, top: 170, width: 60, height: 60 })
  const start = { x: 0.41, y: 0.59, scale: 0.92 }
  const hook = { x: 0.6, y: 0.7 }
  const placement = { start, positions: [], diameter: 10, nearest: () => hook }
  const held = { placement, grip, down, detail: true, page: 0, size: 1.5 }
  const box = { left: -100, top: -250, width: 600, height: 750, right: 500, bottom: 500 }
  const view = { left: 20, top: 0, right: 385, bottom: 480 }
  const at = (clientX, clientY) => dragTarget(held, { clientX, clientY }, box, view)
  for (const [x, y] of [
    [165, 190],
    [170, 192],
    [280, 260],
    [281, 261],
    [40, 49],
    [420, 400],
  ]) {
    const { point } = at(x, y)
    assert.ok(Math.abs(box.left + point.x * box.width + 15 - x) < 1e-8)
    assert.ok(Math.abs(box.top + point.y * box.height - 10 - y) < 1e-8)
    assert.equal(point.scale, start.scale)
  }
  assert.equal(at(170, 192).valid, false)
  assert.equal(at(280, 260).valid, true)
  assert.equal(at(281, 261).hook, hook)
  assert.equal(at(40, 49).outside, true)
  hook.x = 0.8
  assert.equal(at(380, 265).valid, false, 'hook would clip through the right edge')
  hook.x = 0.75
  assert.equal(at(386, 265).valid, false, 'finger is over the UI outside the view')
  assert.equal(at(365, 265).valid, true)
  box.left -= 12
  box.right -= 12
  assert.equal(at(353, 265).point.x, hook.x)
})

function floatingTree() {
  const box = { left: 80, top: 100, width: 400, height: 500, right: 480, bottom: 600 }
  const view = { left: 50, top: 80, width: 460, height: 540, right: 510, bottom: 620 }
  const screen = { offsetLeft: 0, offsetTop: 0, width: 560, height: 720 }
  const start = { x: 0.5, y: 0.3 }
  const hook = { x: 0.6, y: 0.6 }
  const down = { clientX: 298, clientY: 250, pointerType: 'touch' }
  const placement = { start, positions: [], diameter: 10, nearest: () => hook }
  const held = { placement, grip: { x: 18, y: 0 }, down, size: 0.92, page: 0, detail: false }
  const root = {
    getBoundingClientRect: () => box,
    contains: (node) => node?.inside === true,
    ownerDocument: { defaultView: { visualViewport: screen }, elementFromPoint: () => root },
  }
  const at = (clientX, clientY) => carriedTarget(root, held, { clientX, clientY }, view)
  return { root, screen, held, at, hook, start }
}

test('the floating image clamps to all four screen edges, preserving the original grip on return', () => {
  const { screen, at, hook } = floatingTree()
  assert.equal(at(338, 400).floating, false)
  for (const [x, y, left, top] of [
    [-31, -5, 26, 26],
    [590, -12, 534, 26],
    [600, 730, 534, 694],
    [-40, 730, 26, 694],
  ]) {
    const target = at(x, y)
    assert.ok(target.floating && target.outside && !target.valid)
    assert.deepEqual(target.frame, { left, top, width: 40 })
    assert.equal(target.point.x, (x - 18 - 80) / 400)
  }
  Object.assign(screen, { offsetLeft: 100, offsetTop: 200, width: 280, height: 360 })
  assert.deepEqual(at(400, 660).frame, { left: 354, top: 534, width: 40 })
  screen.width = 230
  assert.equal(at(338, 400).valid, false, 'the raw finger is outside the visible viewport')
  screen.width = 280
  const back = at(338, 400)
  assert.deepEqual(back.frame, { left: 320, top: 400, width: 40 })
  assert.ok(back.valid && !back.floating)
  assert.equal(back.hook, hook)
})

test('a control under the finger, a gift under the glass or a covered hook vetoes the drop', () => {
  const { root, at, start } = floatingTree()
  const hud = { inside: false }
  const gift = { inside: true, closest: () => null }
  const other = { inside: true, closest: () => other }
  // With the cursor at 348, the centre is at 330 and the landing hook at 320.
  for (const [x, node] of [
    [348, hud],
    [330, gift],
    [320, hud],
  ]) {
    root.ownerDocument.elementFromPoint = (u) => (u === x ? node : root)
    const target = at(348, 400)
    assert.ok(target.floating && target.outside && !target.valid)
    assert.equal(target.hook, start)
  }
  root.ownerDocument.elementFromPoint = (u) => (u === 350 ? hud : root)
  assert.ok(at(348, 400).floating && at(348, 400).valid, 'rim alone passes above the HUD')
  root.ownerDocument.elementFromPoint = (u) => (u === 348 ? other : root)
  assert.ok(!at(348, 400).floating && at(348, 400).valid)
})

test('a partial camera pan can place a toy between the top and bottom page stops', () => {
  const { held, at } = floatingTree()
  Object.assign(held, { size: 1.68, detail: true, page: 0.5 })
  assert.equal(at(338, 400).valid, true)
  held.page = 1
  assert.equal(at(338, 400).valid, false)
})

test('an occupied centre cancels without blocking the nearest legal neighbour', () => {
  const tree = { height: 500, seed: 82, species: 'fir', items: [] }
  const model = growth(tree)
  for (const [id, y] of [
    ['fixed', 0.68],
    ['mobile', 0.32],
  ]) {
    const item = { id, placedHeight: tree.height }
    const hook = arrange(tree.items, tree.height, item, model).nearest({ x: 0.5, y })
    tree.items.push({ ...item, x: hook.x, y: hook.y })
  }
  const placement = arrange(tree.items, tree.height, tree.items[1], model)
  const occupied = placement.positions[0].point
  const legal = placement.nearest(occupied)
  const down = { clientX: 0, clientY: 0, pointerType: 'mouse' }
  const held = { placement, origin: placement.start, down, size: 1, page: 0 }
  const box = { width: 400, height: 500 }
  const at = ({ x, y }) =>
    dragTarget(
      held,
      {
        clientX: (x - held.origin.x) * box.width,
        clientY: (y - held.origin.y) * box.height,
      },
      box,
    )
  assert.equal(at(occupied).outside, true)
  assert.equal(at(occupied).valid, false)
  assert.equal(at(legal).valid, true)
  assert.equal(at(legal).hook, legal)
  assert.equal(branchPoint(tree, tree.items[1], legal).x, legal.x)
})

test('drag preserves the grip offset, snaps to a server-approved hook and rejects empty sky', () => {
  for (const height of [110, 220, 1760]) {
    const tree = { height, seed: 82, species: 'fir', items: [] }
    const model = growth(tree)
    const item = { id: 'bauble', shape: 'drop', placedHeight: height }
    const initial = arrange([], height, item, model).nearest({ x: 0.5, y: 0.33 })
    tree.items.push({ ...item, x: initial.x, y: initial.y })
    const placement = arrange(tree.items, height, item, model)
    const down = { clientX: 77, clientY: 93 }
    const held = { origin: placement.start, down, placement, detail: false, page: 0, size: 0.9 }
    const box = { width: 240, height: 300 }
    const goal = placement.nearest({ x: 0.61, y: 0.7 })
    const target = dragTarget(
      held,
      {
        clientX: down.clientX + (goal.x - held.origin.x) * box.width,
        clientY: down.clientY + (goal.y - held.origin.y) * box.height,
      },
      box,
    )
    assert.equal(target.valid, true)
    assert.equal(target.hook, goal)
    const server = branchPoint(tree, tree.items[0], target.hook)
    assert.equal(server.x, goal.x)
    assert.equal(server.y, goal.y)
    assert.equal(dragTarget(held, down, box).valid, false)
    assert.equal(dragTarget(held, { clientX: -10, clientY: -140 }, box).valid, false)
    assert.equal(dragTarget(held, { clientX: 450, clientY: 190 }, box).valid, false)
    assert.equal(
      dragTarget({ ...held, detail: true, page: 1, size: 1.6 }, { clientX: 90, clientY: 250 }, box)
        .valid,
      false,
    )
  }
})
