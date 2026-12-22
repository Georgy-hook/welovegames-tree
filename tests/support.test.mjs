import { test } from 'node:test'
import assert from 'node:assert/strict'
import { attach, depthAt, hookPixel, leader, seatY } from '../src/tree/support.js'

// A synthetic depth query, no renderer or texture upload.
function sample(depth) {
  const width = 400,
    height = 500
  const pixels = new Proxy(
    {},
    {
      get(_, prop) {
        const index = (Number(prop) - 3) / 4
        return depth(index % width, Math.floor(index / width))
      },
    },
  )
  return { width, height, pixels }
}

test('The socket ignores single stray needles and stops inside the leader', () => {
  const map = sample((x, y) =>
    (x === 200 && y === 25) || (x >= 194 && x < 200 && y >= 48 && y <= 88) ? 132 : 0,
  )
  const tip = leader(map)
  assert.ok(tip.x < 0.5 && tip.y >= 0.12 && tip.y < 0.15)
  assert.ok(depthAt(map, Math.floor(tip.x * 400), Math.floor(tip.y * 500)))
  assert.equal(depthAt(map, 400, 44), 0)
  assert.equal(depthAt(map, -1, 44), 0)
  assert.deepEqual(leader(null), { x: 0.5, y: 0.127 })
})

test('A high ornament hooks onto the exposed spray below the socket and keeps its saved branch', () => {
  const point = Object.freeze({ x: 0.5, y: 0.2, scale: 1, branchIndex: 2 })
  const map = sample((x, y) => (Math.abs(x - 200) <= 6 && y >= 76 && y < 130 ? 133 : 0))
  const mounted = attach(map, point, 10, [point])
  const { x, y } = hookPixel(map, mounted, 10)
  assert.ok(y > map.height * (1 - seatY / 100) + 4)
  assert.ok(depthAt(map, x, y))
  assert.equal(mounted.branchIndex, point.branchIndex)
  assert.equal(attach(map, mounted, 10, [mounted]), mounted)
  // A full tree cannot force this hook onto its neighbour.
  assert.equal(attach(map, point, 10, [point, { x: 0.5, y: 0.24 }]), point)
})

test('Closing a gap preserves the saved point and respects an occupied branch', () => {
  const hook = Object.freeze({ x: 0.5, y: 0.5, scale: 1, branchIndex: 17 })
  const map = sample((x, y) => (y >= 225 && y <= 234 && (x <= 193 || x >= 210) ? 160 : 0))
  const left = attach(map, hook, 10, [hook])
  assert.ok(left.x < 0.5)
  assert.equal(left.branchIndex, 17)
  const right = attach(map, hook, 10, [hook, { x: 0.393, y: 0.5 }])
  assert.ok(right.x > 0.5)
  assert.equal(attach(map, right, 10, [right]), right)
  assert.equal(attach(null, hook, 10, []), hook)
  assert.equal(
    attach(
      sample(() => 0),
      hook,
      10,
      [hook],
    ),
    hook,
  )
})
