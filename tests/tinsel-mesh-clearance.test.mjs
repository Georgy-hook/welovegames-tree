import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Matrix4, Scene, Triangle, Vector3 } from 'three'
import { growth } from '../src/tree/growth.js'
import { createTinsel } from '../src/tree/tinselStage.js'
import { glassBody } from '../src/tree/tinselShapes.js'

// Reconstruct the vertex shader on the CPU. Measure triangle interiors too:
// an edge may cut a corner even when its endpoints clear the ornament.
function clearance(mesh, body) {
  const { index, attributes, instanceCount } = mesh.geometry
  const { position, ribbonStart, ribbonEnd, bendA, bendB, bendC, leftLink, rightLink } = attributes
  const start = new Matrix4(),
    end = new Matrix4()
  const center = new Vector3(body.x, body.y, body.z + body.lift)
  const points = Array.from({ length: position.count }, () => new Vector3())
  const tmp = new Vector3(),
    triangle = new Triangle()
  let nearest = Infinity
  for (let i = 0; i < (ribbonStart ? instanceCount : mesh.count); i++) {
    if (ribbonStart) {
      start.fromArray(ribbonStart.array, i * 16)
      end.fromArray(ribbonEnd.array, i * 16)
    } else {
      mesh.getMatrixAt(i, start)
      const reach = mesh.geometry.boundingSphere.radius * start.getMaxScaleOnAxis()
      tmp.copy(mesh.geometry.boundingSphere.center).applyMatrix4(start)
      if (tmp.distanceTo(center) > Math.sqrt(nearest) + reach) continue
    }
    for (let j = 0; j < points.length; j++) {
      const p = points[j].fromBufferAttribute(position, j)
      if (!ribbonStart) {
        if (leftLink) {
          const t = Math.max(0, Math.min(1, (Math.abs(p.x) - 0.76) / 0.229))
          p.addScaledVector(
            tmp.fromBufferAttribute(p.x < 0 ? leftLink : rightLink, i),
            t * t * (3 - 2 * t),
          )
        }
        p.applyMatrix4(start)
        continue
      }
      const t = Math.max(0, Math.min(1, 0.5 + p.x / 2.036))
      p.x = 0
      tmp.copy(p).applyMatrix4(end)
      p.applyMatrix4(start).lerp(tmp, t)
      for (const [k, bend] of [bendA, bendB, bendC].entries()) {
        p.addScaledVector(tmp.fromBufferAttribute(bend, i), Math.max(0, 1 - Math.abs(4 * t - (k + 1))))
      }
    }
    for (let j = 0; j < index.count; j += 3) {
      triangle.setFromPointsAndIndices(points, index.getX(j), index.getX(j + 1), index.getX(j + 2))
      triangle.closestPointToPoint(center, tmp)
      nearest = Math.min(nearest, tmp.distanceToSquared(center))
    }
  }
  return Math.sqrt(nearest) - body.r
}

for (const key of ['champagne', 'pearl', 'velvet']) {
  test(key + ' triangles clear the glass during sharp turns and repinning', async (t) => {
    globalThis.window = new EventTarget()
    t.mock.method(
      globalThis,
      'fetch',
      async (path) => new Response(await readFile(new URL('../public' + path, import.meta.url))),
    )
    const scene = new Scene()
    const canvas = Object.assign(new EventTarget(), { dataset: {} })
    const style = {
      turns: 3,
      sag: 71,
      phase: 0,
      key,
      pins: [
        { slot: 25, x: 41, y: 34 },
        { slot: 48, x: 63, y: 39 },
      ],
    }
    const model = { ...growth({ height: 880, species: 'fir', seed: 123 }), treeKey: 'my', tinsel: style }
    let bodies
    const ready = Promise.withResolvers()
    const trim = createTinsel(scene, canvas, ready.resolve, () => bodies)
    t.after(() => {
      trim.dispose()
      delete globalThis.window
    })
    trim.update(model, true, 0, false)
    await ready.promise
    trim.update(model, true, 0, false)
    assert.equal(canvas.dataset.tinselKey, key)
    const mesh = scene.children[0]
    mesh.geometry.computeBoundingSphere()
    let now = 0
    for (const [shape, x, y, z, size] of [
      ['classic', 2, 64, 10, 5],
      ['heart', -4, 63, 8, 6],
      ['facet', 6, 58, 8, 4],
    ]) {
      const mount = { x, y: y + size * 0.575, z, pin: z, size }
      const body = { id: shape, node: null, mount, ...glassBody(mount, shape, 0.11) }
      bodies = [body]
      const pin = { slot: 25, x: 47, y: 43 }
      let raised = false
      for (const draft of [
        style,
        { ...style, pull: { slot: 25, x: 70, y: 49 } },
        { ...style, pull: pin },
        { ...style, pins: [pin, style.pins[1]] },
      ]) {
        canvas.dispatchEvent(new CustomEvent('fir-thread', { detail: draft }))
        now += 34
        trim.update(model, true, now, true)
        raised ||= body.lift > 0
        const gap = clearance(mesh, body)
        assert.ok(Number.isFinite(gap) && gap > 0, shape + ' gap ' + gap + ' at ' + now)
      }
      assert.ok(raised, shape + ' must experience a contact')
    }
  })
}
