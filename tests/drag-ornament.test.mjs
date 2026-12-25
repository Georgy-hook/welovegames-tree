import { test } from 'node:test'
import assert from 'node:assert/strict'
import { holdDrag, dragTarget, gripOffset } from '../src/tree/dragOrnament.js'
import { growth } from '../src/tree/growth.js'
import { arrange } from '../src/tree/layout.js'
import { branchPoint } from '../server/placement.mjs'

function pointer(t, pointerType = 'touch') {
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
    const event = Object.assign(new Event(type, { cancelable: true }), props, options)
    target.dispatchEvent(event)
    return event
  }
  const press = () =>
    holdDrag(
      { ...props, currentTarget: root },
      {
        onPick: (p) => log.push('pick ' + p.clientX),
        onMove: (p) => log.push('preview ' + p.clientX),
        onRelease: (p) => log.push('release ' + p.clientX),
        onCancel: () => log.push('cancel'),
      },
    )
  return { root, log, fire, cancel: press(), press }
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
