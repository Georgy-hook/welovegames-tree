import test from 'node:test'
import assert from 'node:assert/strict'
import { projection, reframe, viewingFrame, visibleBand, wheelScale } from '../src/tree/cameraMath.js'
import { cameraInput } from '../src/tree/cameraInput.js'
import { visiblePosition } from '../src/tree/layout.js'

const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-8, x + ' != ' + y)
const centre = { x: 0.5, y: 0.5 }

test('a zoom with a moving midpoint keeps the same twig under the fingers', () => {
  const before = projection(0.7, 1760, { size: 1.25, side: -0.02, page: 0.5 })
  const from = { x: 0.7, y: 0.32 }
  const to = { x: 0.6, y: 0.4 }
  const after = reframe(before, 1.56, from, to)
  const back = reframe(after, before.size, to, from)
  close(back.side, before.side)
  close(back.page, before.page)
  close((from.y - before.top) / before.size, (to.y - after.top) / after.size)
  assert.ok(after.page > before.page)
  assert.ok(after.side > before.side)
})

test('camera cannot pan past the tree, and zooming out fits the current stage', () => {
  for (const ratio of [0.35, 0.78, 1, 3]) {
    for (const height of [110, 150, 500, 1760]) {
      const initial = projection(ratio, height)
      for (const direction of [-10, 10]) {
        const far = reframe(initial, 10, centre, { x: direction, y: direction })
        assert.equal(far.size, 1.68)
        close(far.side, direction < 0 ? far.travel : -far.travel)
        assert.equal(far.page, direction < 0 ? 0 : 1)
        const fit = reframe(far, 0, centre)
        assert.equal(fit.detail, false)
        close(fit.size, initial.size)
        close(fit.side, 0)
        close(fit.page, 0)
        close(fit.top + fit.size * 0.96, 0.9444)
      }
    }
  }
})

test('intermediate floors constrain the preview on both sides, inside the camera mask', () => {
  for (const size of [0.8, 1.01, 1.35, 1.68]) {
    for (const page of [0, 0.1, 0.5, 0.77, 1]) {
      const camera = projection(1, 110, { size, page })
      const [top, bottom] = visibleBand(size, page, true)
      assert.ok(top <= 0.5 && bottom >= 0.5)
      for (const y of [0, 0.17, 0.3, 0.6, 0.89, 1]) {
        const p = visiblePosition({ x: 0.5, y }, size, page, true)
        const at = camera.top + camera.size * p.y
        assert.ok(at >= 0.06 && at <= 0.94)
        assert.ok(p.y >= top && p.y <= bottom)
      }
    }
  }
})

test('a reciprocal zoom at the overview leaves no phantom close-up', () => {
  const overview = projection(0.58, 110)
  const reset = reframe(overview, overview.fit + Number.EPSILON, { x: 0.1, y: 0.75 })
  assert.equal(reset.detail, false)
  assert.equal(reset.size, overview.fit)
  close(reset.side, 0)
  close(reset.top, overview.top)
})

test('wheel units are normalized, with native browser shortcuts left alone', () => {
  const wheel = { deltaY: -96 }
  close(wheelScale(wheel), wheelScale({ deltaY: -3, deltaMode: 1 }))
  close(wheelScale({ deltaY: 1, deltaMode: 2 }), wheelScale({ deltaY: 1200 }))
  assert.ok(wheelScale(wheel) > 1)
  for (const modifier of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey'])
    assert.equal(wheelScale({ ...wheel, [modifier]: true }), 1)
})

function controls(t, selected = false, viewport, height = 1760, raw = false) {
  globalThis.window = new EventTarget()
  if (raw) window.onpointerrawupdate = null
  globalThis.document = Object.assign(new EventTarget(), {
    documentElement: { dataset: { motion: 'off' } },
  })
  globalThis.cancelAnimationFrame = clearTimeout
  const surfaces = new Map(
    ['.village', '.gramophone', '.clearing-open', '.figure-field'].map((selector) => [
      selector,
      new EventTarget(),
    ]),
  )
  const view = Object.assign(new EventTarget(), {
    parentElement: { querySelector: (selector) => surfaces.get(selector) },
    dataset: raw ? { view: 'world' } : {},
    closest: () => null,
    querySelector: () => null,
    getBoundingClientRect: () => ({ top: 0, left: 0, width: 400, height: 600 }),
    setPointerCapture(id) {
      this.captured = id
    },
    hasPointerCapture(id) {
      return this.captured === id
    },
    releasePointerCapture(id) {
      assert.equal(this.captured, id)
      delete this.captured
    },
  })
  let pose = projection(2 / 3, height, { size: 1.2, page: 0.5 })
  const input = cameraInput(
    view,
    selected,
    () => pose,
    (next) => (pose = next),
    viewport,
  )
  t.after(() => {
    input.dispose()
    for (const key of ['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame'])
      delete globalThis[key]
  })
  const fire = (type, options = {}) => {
    const e = Object.assign(
      new Event(type, { cancelable: true }),
      {
        pointerId: 7,
        isPrimary: true,
        clientX: 120,
        clientY: 250,
        pointerType: 'touch',
        button: 0,
      },
      options,
    )
    if (options.stamp != null) Object.defineProperty(e, 'timeStamp', { value: options.stamp })
    const target = ['pointerrawupdate', 'pointermove', 'pointerup', 'pointercancel'].includes(type)
      ? window
      : (surfaces.get(options.surface) ?? view)
    target.dispatchEvent(e)
    return e
  }
  return {
    view,
    input,
    fire,
    read: () => pose,
    feed(height) {
      pose = viewingFrame(pose.ratio, height, pose, false)
    },
  }
}

test('raw moves work before a paint without letting aligned duplicates rewind the lens', (t) => {
  const { fire, read } = controls(t, false, undefined, 1760, true)
  const initial = read()
  fire('pointerdown')
  fire('pointerrawupdate', { clientX: 87, stamp: 12 })
  const first = read()
  assert.ok(first.side > initial.side)
  assert.ok(fire('pointermove', { clientX: 87, stamp: 12 }).defaultPrevented)
  fire('pointerrawupdate', { clientX: 55, stamp: 36 })
  const second = read()
  assert.ok(second.side > first.side)
  fire('pointermove', { clientX: 60, stamp: 30 })
  assert.equal(read(), second)
  fire('pointerup')
  fire('pointerrawupdate', { clientX: 123, stamp: 55 })
  assert.equal(read(), second)
})

test('a second finger takes over from an ornament without a stray tap or pan', (t) => {
  const { fire, read, input } = controls(t)
  const original = read()
  input.claim(fire('pointerdown'))
  fire('pointermove', { clientX: 100 })
  assert.equal(read(), original)
  assert.equal(fire('wheel', { deltaY: -90 }).defaultPrevented, false)
  const second = { pointerId: 9, isPrimary: false }
  fire('pointerdown', { ...second, clientX: 220 })
  fire('pointermove', { ...second, clientX: 250 })
  const zoomed = read()
  close(zoomed.size, 1.5)
  fire('pointerup', second)
  fire('pointermove', { clientX: 130 })
  fire('pointerup')
  assert.equal(read(), zoomed)
  assert.equal(fire('click', { detail: 1 }).defaultPrevented, true)
  assert.equal(fire('click', { detail: 0 }).defaultPrevented, false)
  fire('pointerdown')
  fire('pointerup')
  assert.equal(fire('click', { detail: 1 }).defaultPrevented, false)
})

test('A swipe delivered in the up alone pans without capture, unless claimed or cancelled', (t) => {
  const { fire, read, view, input } = controls(t)
  const before = read()
  fire('pointerdown')
  assert.ok(fire('pointerup', { clientX: 60 }).defaultPrevented)
  assert.deepEqual(
    read(),
    reframe(before, before.size, { x: 0.3, y: 250 / 600 }, { x: 0.15, y: 250 / 600 }),
  )
  assert.equal(view.captured, undefined)
  assert.ok(fire('click', { detail: 1 }).defaultPrevented)
  const after = read()
  input.claim(fire('pointerdown'))
  assert.equal(fire('pointerup', { clientX: 180 }).defaultPrevented, false)
  fire('pointerdown')
  fire('pointercancel', { clientX: 190 })
  assert.equal(read(), after)
  fire('pointerdown')
  fire('pointermove', { clientX: 160 })
  assert.equal(view.captured, 7)
  window.dispatchEvent(new Event('blur'))
  assert.equal(view.captured, undefined)
  fire('pointerdown')
  fire('pointermove', { clientX: 90 })
  assert.equal(view.captured, 7)
  fire('pointercancel')
  assert.equal(view.captured, undefined)
  fire('pointerdown')
  fire('pointermove', { clientX: 90 })
  view.releasePointerCapture = () => {
    throw new Error('Already released')
  }
  input.dispose()
})

test('a figurine reserves horizontal motion but lets the camera take a vertical swipe', (t) => {
  const { fire, read, input, view } = controls(t, false, undefined, 1760, true)
  const start = () => {
    const down = fire('pointerdown', { surface: '.figure-field' })
    input.claim(down, (e) => {
      const dx = Math.abs(e.clientX - down.clientX)
      const dy = Math.abs(e.clientY - down.clientY)
      if (dx + dy >= 7) return dy > dx
    })
  }
  const original = read()
  start()
  fire('pointermove', { clientY: 252 })
  fire('pointerrawupdate', { clientY: 270 })
  fire('pointermove', { clientX: 155, clientY: 270 })
  fire('pointerup', { clientY: 388 })
  assert.equal(read(), original)
  start()
  fire('pointerup', { clientX: 155 })
  assert.equal(read(), original)
  start()
  fire('pointermove', { clientY: 290 })
  assert.equal(view.captured, 7)
  fire('pointerup', { clientY: 290 })
  assert.notEqual(read(), original)
  const after = read()
  start()
  fire('pointerup', { clientY: 280 })
  assert.notEqual(read(), after)
})

test('an empty bank, the gramophone and a branch share one gesture', (t) => {
  const { fire, read } = controls(t)
  const start = read()
  fire('pointerdown', { surface: '.village' })
  const second = { pointerId: 9, isPrimary: false }
  fire('pointerdown', { ...second, clientX: 220 })
  fire('pointermove', { ...second, clientX: 240 })
  fire('pointerup', second)
  fire('pointerup')
  close(read().size, start.size * 1.2)
  const side = read().side
  fire('pointerdown', { surface: '.gramophone' })
  fire('pointerup', { clientX: 100 })
  assert.ok(read().side > side)
  assert.ok(fire('click', { surface: '.gramophone', detail: 1 }).defaultPrevented)
  assert.ok(fire('wheel', { surface: '.village', deltaY: 100 }).defaultPrevented)
})

test('Overview swipes on gifts, music, lamps and figures cannot open a panel', (t) => {
  const { fire, read, input } = controls(t)
  input.overview()
  const before = read()
  // The present button lives inside the view and shares its capture listener.
  for (const surface of ['.present-target', '.gramophone', '.clearing-open', '.figure-field']) {
    fire('pointerdown', { surface })
    fire('pointerup', { clientX: 128 })
    assert.ok(fire('click', { surface, detail: 1 }).defaultPrevented)
    assert.equal(fire('click', { surface, detail: 0 }).defaultPrevented, false)
    fire('pointerdown', { surface })
    fire('pointermove', { clientY: 210 })
    fire('pointerup')
    assert.ok(fire('click', { surface, detail: 1 }).defaultPrevented)
    fire('pointerdown', { surface })
    fire('pointerup', { clientX: 127 })
    assert.equal(fire('click', { surface, detail: 1 }).defaultPrevented, false)
    assert.equal(read(), before)
  }
})

test('Pan and pinch rebase on resize even before the next React commit', (t) => {
  const frame = { top: 0, left: 0, width: 400, height: 600 }
  const { fire, read } = controls(t, false, () => frame)
  fire('pointerdown')
  fire('pointermove', { clientX: 80 })
  frame.width = 720
  const wide = projection(1.2, read().height, read())
  fire('pointermove', { clientX: 50 })
  assert.equal(read().ratio, 1.2)
  assert.deepEqual(
    read(),
    reframe(wide, wide.size, { x: 80 / 720, y: 250 / 600 }, { x: 50 / 720, y: 250 / 600 }),
  )
  fire('pointerup')
  const first = read()
  fire('pointerdown')
  frame.height = 720
  const remeasured = projection(1, first.height, first)
  fire('pointerup', { clientY: 268 })
  assert.deepEqual(
    read(),
    reframe(remeasured, remeasured.size, { x: 120 / 720, y: 250 / 720 }, { x: 120 / 720, y: 268 / 720 }),
  )
  const second = { pointerId: 9, isPrimary: false, clientX: 240 }
  fire('pointerdown')
  fire('pointerdown', second)
  frame.width = 360
  frame.height = 600
  const base = projection(0.6, read().height, read())
  fire('pointermove', { ...second, clientX: 270 })
  assert.deepEqual(
    read(),
    reframe(base, base.size * 1.25, { x: 180 / 360, y: 250 / 600 }, { x: 195 / 360, y: 250 / 600 }),
  )
  const third = { pointerId: 10, isPrimary: false, clientX: 310 }
  fire('pointerdown', third)
  fire('pointerup', second)
  fire('pointermove', { ...third, clientX: 291 })
  close(read().size, base.size * 1.25 * ((291 - 120) / (310 - 120)))
  fire('pointerup', third)
  fire('pointerup')
  assert.ok(fire('click', { detail: 1 }).defaultPrevented)
})

test('placement keeps one finger, and normal wheel zoom resets with 0', (t) => {
  const { fire, read, input, view } = controls(t, true)
  const original = read()
  fire('pointerdown')
  fire('pointermove', { clientX: 195 })
  fire('pointerup')
  assert.equal(read(), original)
  assert.equal(fire('wheel', { deltaY: -90, ctrlKey: true }).defaultPrevented, false)
  assert.equal(read(), original)
  assert.equal(fire('wheel', { deltaY: -90 }).defaultPrevented, true)
  assert.ok(read().size > original.size)
  input.keys({ key: '0', target: view, preventDefault() {} })
  assert.equal(read().detail, false)
})

test('wheel bursts converge in a single animation and mouse down interrupts it', (t) => {
  const { fire, read } = controls(t)
  document.documentElement.dataset.motion = 'on'
  window.matchMedia = () => ({ matches: false })
  let pending
  globalThis.requestAnimationFrame = (f) => {
    assert.equal(pending, undefined)
    pending = f
    return 1
  }
  globalThis.cancelAnimationFrame = () => {
    pending = undefined
  }
  const start = read()
  fire('wheel', { deltaY: -120 })
  fire('wheel', { deltaY: -120 })
  assert.equal(read(), start)
  let time = performance.now()
  for (let i = 0; i < 50 && pending; i++) {
    const step = pending
    pending = undefined
    const before = read().size
    step((time += 16))
    assert.ok(read().size > before)
  }
  assert.equal(pending, undefined)
  assert.equal(read().size, 1.68)
  fire('wheel', { deltaY: 120 })
  assert.ok(pending)
  fire('pointerdown', { pointerType: 'mouse' })
  assert.equal(pending, undefined)
})

test('dragging empty space pans on both axes, with slop and a clean cancel', (t) => {
  const { fire, view, read, input } = controls(t)
  const original = read()
  fire('pointerdown')
  fire('pointermove', { clientX: 123 })
  assert.equal(view.captured, undefined)
  fire('pointermove', { clientX: 79, clientY: 290 })
  assert.equal(view.captured, 7)
  const moved = read()
  assert.ok(moved.side > original.side && moved.page > original.page)
  fire('pointercancel')
  fire('pointermove', { clientX: 140 })
  assert.equal(read(), moved)
  input.keys({ key: 'PageUp', target: view, preventDefault() {} })
  assert.equal(read().page, 1)
  assert.equal(read().side, 0)
  input.keys({ key: 'PageDown', target: view, preventDefault() {} })
  assert.equal(read().page, 0)
})

test('pinch, pan and wheel follow the measured viewport and keep the zoom during a feed', (t) => {
  let frame = { top: 70, left: 20, width: 400, height: 600 }
  const { view, read, fire, feed } = controls(t, false, () => frame, 110)
  let reads = 0
  view.getBoundingClientRect = () => {
    reads++
    return frame
  }
  const second = { pointerId: 9, isPrimary: false }
  const first = read()
  fire('pointerdown')
  fire('pointerdown', { ...second, clientX: 240 })
  feed(8400)
  fire('pointermove', { ...second, clientX: 270 })
  const pinched = reframe(first, 1.5, { x: 160 / 400, y: 180 / 600 }, { x: 175 / 400, y: 180 / 600 })
  assert.deepEqual(read(), pinched)
  frame = { ...frame, left: 15, top: 60 }
  fire('pointermove', { ...second, clientX: 276 })
  const shifted = reframe(
    pinched,
    (1.5 * 156) / 150,
    { x: 175 / 400, y: 180 / 600 },
    { x: 183 / 400, y: 190 / 600 },
  )
  assert.deepEqual(read(), shifted)
  fire('pointerup', second)
  fire('pointerup')
  fire('pointerdown')
  fire('pointermove', { clientX: 80 })
  const panned = reframe(
    shifted,
    shifted.size,
    { x: 105 / 400, y: 190 / 600 },
    { x: 65 / 400, y: 190 / 600 },
  )
  assert.deepEqual(read(), panned)
  fire('pointerup')
  fire('wheel', { deltaY: 20 })
  assert.deepEqual(
    read(),
    reframe(panned, panned.size * wheelScale({ deltaY: 20 }), { x: 105 / 400, y: 190 / 600 }),
  )
  assert.equal(reads, 0)
})

test('panning against an edge consumes input without rendering the same pose again', (t) => {
  const { read, fire } = controls(t)
  fire('pointerdown')
  fire('pointermove', { clientX: -980, clientY: 1170 })
  const corner = read()
  assert.equal(corner.page, 1)
  assert.equal(corner.side, corner.travel)
  for (let i = 0; i < 80; i++) {
    assert.ok(fire('pointermove', { clientX: -990 - i, clientY: 1180 + i }).defaultPrevented)
    assert.equal(read(), corner)
  }
  fire('pointermove', { clientX: 111 })
  assert.notEqual(read(), corner)
  fire('pointerup')
  assert.ok(fire('click', { detail: 1 }).defaultPrevented)
})

test('drag auto-pan skips hit tests at rest and respects both controls and the empty margin', (t) => {
  const frame = { left: 20, top: 70, width: 400, height: 600, right: 420, bottom: 670 }
  const { view, fire, input, read } = controls(t, false, () => frame)
  const game = view.parentElement
  view.contains = (el) => el === view
  let hits = 0
  let under = view
  document.elementFromPoint = () => {
    hits++
    return under
  }
  input.claim(fire('pointerdown'))
  const drag = (clientX) => input.autoPan({ pointerId: 7, clientX, clientY: 370 }, 1 / 60, 1)
  assert.equal(drag(220), null)
  assert.equal(hits, 0)
  under = {}
  assert.equal(drag(416), null)
  assert.equal(hits, 1)
  under = view
  const edge = drag(416)
  assert.ok(edge.side > 0)
  under = game.querySelector('.village')
  assert.ok(drag(460).side > edge.side)
  assert.equal(read().page, 0.5)
  fire('pointerup')
  assert.equal(drag(416), null)
})
