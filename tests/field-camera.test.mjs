import test from 'node:test'
import assert from 'node:assert/strict'
import { projection, reframe, viewingFrame } from '../src/tree/cameraMath.js'
import { fieldProjection, projectField, watchField } from '../src/tree/fieldCamera.js'

const layouts = [
  [390, 844, 0, 219, 484, 0],
  [320, 480, 0, 131, 239, 0],
  [1280, 800, 137, 93, 559, 137],
  [1920, 1080, 152, 100, 817, 142],
  [844, 390, 84, 66, 235, 77],
  [1054, 901, 115, 91, 664, 101],
  [375, 932, 0, 190, 576, 0],
]
function layout([width, height, margin, sky, h, bank]) {
  const area = { left: 14, top: 11, width, height }
  const view = { left: area.left + margin, top: area.top + sky, width: width - 2 * margin, height: h }
  const controls = { width: bank || width * 0.73, right: area.left + (bank || width * 0.76) }
  return { ratio: view.width / h, project: (pose) => fieldProjection(pose, view, area, controls) }
}

test('camera covers the whole panorama through pan, pinch and reset at all growth stages', () => {
  for (const dims of layouts) {
    const [width, height] = dims
    const { ratio, project } = layout(dims)
    for (const stage of [110, 150, 220, 440, 880, 1760]) {
      const pose = projection(ratio, stage)
      const initial = project(pose)
      assert.equal(initial.scale, 1)
      assert.equal(initial.x, 0)
      assert.equal(initial.y, 0)
      assert.ok(Math.abs(initial.treeLeft - initial.plant.left) < 1e-8)
      assert.ok(Math.abs(initial.treeTop - initial.plant.top) < 0.001)
      for (const size of [pose.fit + 0.02, 1.1, 1.68]) {
        const mid = project(projection(ratio, stage, { size }))
        assert.equal(mid.scale, size / pose.fit)
        for (const page of [0, 0.5, 1]) {
          for (const side of [-1, 0, 1]) {
            const angled = projection(ratio, stage, { size, side, page })
            const frame = project(angled)
            assert.ok(frame.x <= 1e-8 && frame.y <= 1e-8)
            assert.ok(frame.x + width * frame.scale >= width - 1e-6)
            assert.ok(frame.y + height * frame.scale >= height - 1e-6)
            const error = (n) =>
              assert.ok(Math.abs(n) < 1e-8, JSON.stringify({ dims, stage, size, side, page, n }))
            error(frame.plant.left - (frame.x + frame.scale * initial.plant.left))
            error(frame.plant.top - (frame.y + frame.scale * initial.plant.top))
            error(frame.plant.width - frame.scale * initial.plant.width)
            error(frame.plant.height - frame.scale * initial.plant.height)
            assert.deepEqual(frame.horn, initial.horn)
            assert.equal(frame.treeWidth, initial.treeWidth)
            assert.deepEqual(project(reframe(angled, 0, { x: 0.43, y: 0.67 })), initial)
          }
        }
      }
    }
  }
})

test('growth keeps the lens, snow and gramophone still until the player returns to overview', () => {
  for (const dims of layouts) {
    const { ratio, project } = layout(dims)
    const start = project(projection(ratio, 110))
    for (const size of [0.48, 1.15, 1.68]) {
      const pose = projection(ratio, 110, { size, side: 0.14, page: 0.42 })
      const before = project(pose)
      for (const height of [150, 220, 350, 540, 880, 1760, 9000]) {
        const closeUp = viewingFrame(ratio, height, pose, false)
        assert.deepEqual(project(closeUp), before)
        const pan = { x: 0.39, y: 0.77 }
        assert.deepEqual(
          project(reframe(closeUp, size * 1.12, pan)),
          project(reframe(pose, size * 1.12, pan)),
        )
        const reset = project(viewingFrame(ratio, height, null, false))
        assert.deepEqual(reset.horn, start.horn)
        assert.ok(reset.treeWidth > start.treeWidth)
        assert.equal(reset.scale, 1)
        assert.deepEqual(viewingFrame(ratio, height, pose, true), projection(ratio, height, pose, true))
      }
    }
  }
})

test('both gramophone feet land on snow past the steps and the back fence', () => {
  // Reverse the village's cover projection. The two paths on either side
  // of the painted lamppost have different snowlines.
  const cases = [
    [[1366, 768, 137, 93, 559, 137], 600, 296, 410],
    [layouts[3], 600, 296, 410],
    [layouts[4], 590, 296, 410],
    [layouts[5], 565, 475, 694],
    [layouts[0], 525, 80, 212],
  ]
  for (const [dims, snow, start, end] of cases) {
    const [width, height] = dims
    const { ratio, project } = layout(dims)
    const { x, y, size } = project(projection(ratio, 110)).horn
    const map = width * 3 <= height * 2 ? 628 : 1672
    const unit = Math.max(width / map, height / 941)
    const cabinet = map / 2 + (x - width / 2) / unit
    const sole = 941 / 2 + (y + (0.921 - 0.5) * size - height / 2) / unit
    assert.ok(sole >= snow, width + 'px, sole at ' + sole)
    assert.ok(cabinet - (0.272 * size) / unit > start, width + 'px, left foot')
    assert.ok(cabinet + (0.344 * size) / unit < end, width + 'px, right foot')
  }
})

test('a pan moves snow, horn and branch by the exact same number of pixels', () => {
  const { ratio, project } = layout(layouts[0])
  const base = project(projection(ratio, 880, { size: 1.68 }))
  const tip = project(projection(ratio, 880, { size: 1.68, page: 1 }))
  const right = project(projection(ratio, 880, { size: 1.68, side: 0.15 }))
  assert.ok(tip.y > base.y && Math.abs(tip.y - base.y - (tip.plant.top - base.plant.top)) < 1e-8)
  assert.ok(right.x < base.x && Math.abs(base.x - right.x - (base.plant.left - right.plant.left)) < 1e-8)
  assert.equal(base.scale, right.scale)
  assert.equal(base.scale, tip.scale)
})

test('tinsel has a centred overview and keeps its own fit across a pinch', () => {
  for (const dims of layouts) {
    const { ratio } = layout(dims)
    const overview = projection(ratio, 110, null, true)
    assert.ok(Math.abs(overview.top + overview.size / 2 - 0.5) < 0.001)
    assert.ok(overview.size > projection(ratio, 110).size)
    const at = { x: 0.4, y: 0.44 }
    const zoomed = reframe(overview, 1.68, at)
    assert.equal(zoomed.editing, true)
    assert.ok(zoomed.span > 0)
    assert.deepEqual(reframe(zoomed, 0, at), overview)
  }
})

test('the frame tracks size and position independently and stops following a retired view', (t) => {
  const visual = new EventTarget()
  globalThis.window = Object.assign(new EventTarget(), { visualViewport: visual })
  let resized
  const watched = new Set()
  globalThis.ResizeObserver = class {
    constructor(sync) {
      resized = sync
    }
    observe(node) {
      watched.add(node)
    }
    disconnect() {
      watched.clear()
    }
  }
  t.after(() => {
    delete globalThis.window
    delete globalThis.ResizeObserver
  })
  const rail = { getBoundingClientRect: () => ({ width: 60, right: 95 }) }
  const game = {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 800 }),
    querySelector: () => rail,
  }
  let box = { left: 110, top: 90, width: 1060, height: 550 }
  const view = { parentElement: game, getBoundingClientRect: () => box }
  let frame
  const stop = watchField(view, (space) => {
    frame = space?.viewport
  })
  assert.deepEqual(watched, new Set([game, view, rail]))
  assert.deepEqual(frame, box)
  for (const target of [window, visual]) {
    for (const type of ['scroll', 'resize']) {
      box = { ...box, left: box.left + 3, top: box.top - 10 }
      target.dispatchEvent(new Event(type))
      assert.deepEqual(frame, box)
    }
  }
  box = { ...box, width: 0 }
  resized()
  assert.equal(frame, undefined)
  box = { ...box, width: 880 }
  resized()
  assert.deepEqual(frame, box)
  stop()
  assert.equal(watched.size, 0)
  box = { ...box, top: 80 }
  visual.dispatchEvent(new Event('resize'))
  window.dispatchEvent(new Event('scroll'))
  assert.equal(frame.top, 50)
})

test('zoom survives rotation and returns to the original pose within camera limits', () => {
  for (const height of [110, 220, 440, 1760]) {
    const current = projection(1.7, height, { size: projection(1.7, height).fit * 1.45 })
    const narrow = viewingFrame(0.48, height, current, false)
    const back = viewingFrame(1.7, height, narrow, false)
    for (const pose of [narrow, back]) assert.ok(Math.abs(pose.size / pose.fit - 1.45) < 1e-8)
    const overview = viewingFrame(0.48, height, projection(1.7, height), false)
    assert.equal(overview.detail, false)
    assert.equal(overview.size, overview.fit)
  }
})

test('camera publishes one transform, including the current position of a scrolled map', () => {
  const values = new Map()
  const game = Object.assign(new EventTarget(), {
    style: { setProperty: (name, value) => values.set(name, value) },
  })
  const view = { parentElement: game }
  const space = {
    viewport: { left: 10, top: 210, width: 390, height: 484 },
    area: { left: 10, top: -9, width: 390, height: 844 },
    rail: { width: 290, right: 295 },
  }
  let published
  game.addEventListener('field-camera', (e) => (published = e.detail))
  const ratio = 390 / 484
  projectField(view, projection(ratio, 110), space)
  assert.equal(values.get('--field-view'), 'none')
  projectField(view, projection(ratio, 110, { size: 1.45 }), space)
  const { x, y, scale } = game.fieldCamera
  assert.equal(values.size, 1)
  assert.equal(published, game.fieldCamera)
  assert.equal(published.left, 10)
  assert.equal(published.top, -9)
  assert.equal(values.get('--field-view'), `translate3d(${x}px,${y}px,0) scale(${scale})`)
})
