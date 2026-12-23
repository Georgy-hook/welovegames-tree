import assert from 'node:assert/strict'
import test from 'node:test'
import { receiveGlass, recordGlass } from '../src/tree/glassLayer.js'
import { hitPosition, nearbyOrnament } from '../src/tree/hitPose.js'

const a = { x: -10, y: 34, size: 8 }
const b = { x: 10, y: 53, size: 6 }
const c = { x: 0, y: 77, size: 4 }
const center = ({ x, y, size }) => ({ x: 0.5 + x / 80, y: 1 - (y - size / 2) / 100 })

function fixture(id = 'copy') {
  const node = {
    dataset: { ornament: id },
    style: {
      setProperty(key, value) {
        this[key] = value
      },
      removeProperty(key) {
        delete this[key]
      },
    },
    removeAttribute(key) {
      delete this.dataset[key.slice(5)]
    },
    toggleAttribute(key, enabled) {
      if (enabled) this.dataset[key.slice(5)] = ''
      else this.removeAttribute(key)
    },
  }
  const dom = receiveGlass({
    querySelectorAll: (selector) => (selector === '[data-ornament]' ? [node] : []),
    querySelector: () => null,
  })
  const frames = []
  const worker = recordGlass(
    (frame) => frames.push(frame),
    () => 600,
  )
  const marker = worker.nodes({ items: [{ id }] }).get(id)
  let base
  function collect(mount, home) {
    base = home ?? mount
    const toPoint = (m) => ({ ...center(m), scale: m.size / 8 })
    dom.collect({
      diameter: 10,
      items: [{ id, point: toPoint(mount), home: home && { point: toPoint(home), diameter: 10 } }],
    })
  }
  function draw(mount, pose = mount, projected = true) {
    worker.show(marker, 'classic')
    worker.project(marker, projected)
    worker.position({ node: marker, mount }, pose)
    worker.present()
  }
  function check(pose) {
    const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-8, x + ' != ' + y)
    const hit = hitPosition(node, center(base))
    close(hit.x, center(pose).x)
    close(hit.y, center(pose).y)
    const [tx, ty] = (node.style.translate || '-50% -50%').split(' ').map(parseFloat)
    close(base.x + ((tx + 50) * base.size) / 100, pose.x)
    close(base.y - base.size / 2 - ((ty + 50) * base.size) / 100, pose.y - pose.size / 2)
    close(base.size * Number(node.style.scale || 1), pose.size)
  }
  return {
    node,
    dom,
    worker,
    marker,
    collect,
    draw,
    check,
    frames,
    deliver: () => dom.apply(frames.shift()),
  }
}

test('a late first frame and consecutive refits keep both DOM and nearby taps on the glass', () => {
  const { collect, draw, deliver, check, frames, node } = fixture()
  collect(a)
  draw(a)
  collect(b)
  check(b)
  deliver()
  check(a)
  collect(c)
  check(a)
  const halfway = { x: -4, y: 40, size: 7 }
  draw(b, halfway, false)
  deliver()
  check(halfway)
  collect(a)
  collect(b)
  check(halfway)
  draw(b)
  deliver()
  check(b)
  assert.equal(node.style.translate, undefined)
  assert.equal(node.style.scale, undefined)
  draw(b)
  assert.equal(frames.length, 0)
})

test('a skipped subpixel frame preserves the last delivered pose until final alignment', () => {
  const { collect, draw, deliver, check, frames } = fixture()
  collect(b)
  draw(b, a)
  deliver()
  draw(b, { ...a, x: a.x + 0.01 })
  assert.equal(frames.length, 0)
  collect(c)
  check(a)
  draw(c)
  deliver()
  check(c)
})

test('losing a mesh or the worker releases its hit pose, including when a button is reused', () => {
  const { collect, draw, deliver, check, dom, marker, worker, node } = fixture()
  collect(a)
  draw(a)
  deliver()
  collect(b)
  check(a)
  worker.clear(marker)
  worker.present()
  deliver()
  check(b)
  assert.equal(node.dataset.solid, undefined)
  assert.equal(node.dataset.projected, undefined)
  collect(c)
  check(c)
  draw(a)
  deliver()
  check(a)
  dom.clear()
  check(c)
  collect(b)
  check(b)
  assert.equal(node.style.translate, undefined)
  assert.equal(node.style.scale, undefined)
})

test('a nearby tap uses the home position until a new frame is drawn, then follows the glass', () => {
  const { collect, draw, deliver, node } = fixture()
  const twin = fixture('other')
  const box = { left: 100, top: 60, width: 200, height: 250 }
  const left = { x: 0, y: 52, size: 4 },
    right = { x: 8, y: 52, size: 4 }
  const targets = [
    { id: 'copy', point: center(right), home: { point: center(left) } },
    { id: 'other', point: center(left), home: { point: center(right) } },
  ]
  const tap = (x) => nearbyOrnament([node, twin.node], targets, box, x, 185)
  collect(left, left)
  twin.collect(right, right)
  draw(left)
  twin.draw(right)
  deliver()
  twin.deliver()
  collect(right, left)
  twin.collect(left, right)
  assert.equal(tap(209), 'copy')
  assert.equal(tap(211), 'other')
  assert.equal(tap(238), undefined)
  draw(right)
  twin.draw(left)
  deliver()
  twin.deliver()
  assert.equal(tap(209), 'other')
  assert.equal(tap(211), 'copy')
  assert.equal(nearbyOrnament([twin.node, node], targets, box, 209, 185), undefined)
})

test('fallback images lose stale transforms when the depth layout times out', () => {
  const { collect, check, node } = fixture()
  collect(b, a)
  check(b)
  collect(c, a)
  check(c)
  collect(b)
  check(b)
  assert.equal(node.style.translate, undefined)
  assert.equal(node.style.scale, undefined)
})

test('losing a mesh midway through a growth refit restores the current flat hook', () => {
  const { collect, draw, deliver, check, marker, worker, node } = fixture()
  collect(a, a)
  draw(a)
  deliver()
  collect(c, a)
  draw(c, b)
  deliver()
  check(b)
  worker.clear(marker)
  worker.present()
  deliver()
  check(c)
  assert.equal(node.dataset.solid, undefined)
  collect(a)
  check(a)
})
