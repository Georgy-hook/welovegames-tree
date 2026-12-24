import { test } from 'node:test'
import assert from 'node:assert/strict'
import { holdDrag, dragTarget } from '../src/tree/dragOrnament.js'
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
  const cancel = holdDrag(
    { ...props, currentTarget: root },
    {
      onPick: (p) => log.push('pick ' + p.clientX),
      onMove: (p) => log.push('preview ' + p.clientX),
      onRelease: (p) => log.push('release ' + p.clientX),
      onCancel: () => log.push('cancel'),
    },
  )
  return { root, log, fire, cancel }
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

for (const reason of [
  'pointercancel',
  'pointerdown',
  'lostpointercapture',
  'Escape',
  'unmount',
  'blur',
]) {
  test(reason + ' restores the ornament without committing the drag', (t) => {
    const { log, fire, root, cancel } = pointer(t)
    fire('pointermove', { clientX: 116 })
    if (reason === 'unmount') cancel()
    else if (reason === 'Escape') fire('keydown', { key: 'Escape' })
    else if (reason === 'pointerdown') fire('pointerdown', { pointerId: 8, isPrimary: false })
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
