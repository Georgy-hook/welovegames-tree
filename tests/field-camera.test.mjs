import test from 'node:test'
import assert from 'node:assert/strict'
import { projection, reframe, viewingFrame } from '../src/tree/cameraMath.js'
import { fieldProjection } from '../src/tree/fieldCamera.js'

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
      assert.ok(Math.abs(initial.treeTop - initial.plant.top) < 0.001)
      for (const size of [pose.fit + 0.02, 1.1, 1.68]) {
        const mid = project(projection(ratio, stage, { size }))
        assert.ok(mid.scale > 1 && mid.scale < size / pose.fit)
        const { horn, x, scale } = mid
        const cx = x + horn.x * scale
        assert.ok(
          cx < horn.x && cx >= horn.bank + horn.size * scale * 0.3,
          JSON.stringify({ dims, stage, size, cx, horn }),
        )
        for (const page of [0, 0.5, 1]) {
          for (const side of [-1, 0, 1]) {
            const angled = projection(ratio, stage, { size, side, page })
            const frame = project(angled)
            assert.ok(frame.x <= 0 && frame.y <= 0)
            assert.ok(frame.x + width * frame.scale >= width - 1e-6)
            assert.ok(frame.y + height * frame.scale >= height - 1e-6)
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

test('in a close-up the snow and horn move with the branch, at a lesser distance', () => {
  const { ratio, project } = layout(layouts[0])
  const base = project(projection(ratio, 880, { size: 1.68 }))
  const tip = project(projection(ratio, 880, { size: 1.68, page: 1 }))
  const right = project(projection(ratio, 880, { size: 1.68, side: 0.15 }))
  assert.ok(tip.y > base.y && tip.y - base.y < tip.plant.top - base.plant.top)
  assert.ok(right.x < base.x && base.x - right.x < base.plant.left - right.plant.left)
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
