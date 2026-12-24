import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Color } from 'three'
import { DEFAULT_TINSEL, tinsels } from '../shared/tinsels.mjs'
import { tinselMaterial } from '../src/tree/tinselMaterials.js'

// Each end must mate with the next section, including any painted edging.
function ends(geometry, side) {
  const { position, color } = geometry.attributes
  const result = []
  for (let i = 0; i < position.count; i++) {
    if (side * position.getX(i) < 1) continue
    result.push(
      [position.getY(i), position.getZ(i), color.getX(i), color.getY(i), color.getZ(i)]
        .map((value) => Math.round(value * 1e4))
        .join(':'),
    )
  }
  return result.sort()
}

test('Gallery and live tinsel share three lazy downloads and can discard their copies independently', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (path) => {
    requests.push(path)
    if (requests.length === 1) return new Response(null, { status: 503 })
    return new Response(await readFile(new URL('../public' + path, import.meta.url)))
  })
  await assert.rejects(tinselMaterial(DEFAULT_TINSEL), /503/)
  const sections = await Promise.all(tinsels.map(({ key }) => tinselMaterial(key)))
  const legacy = await tinselMaterial('missing-key')
  const first = sections[tinsels.findIndex(({ key }) => key === DEFAULT_TINSEL)]
  assert.equal(legacy.kind, 'foil')
  assert.deepEqual(legacy.geometry.attributes.color.array, first.geometry.attributes.color.array)
  first.geometry.attributes.color.setX(0, -1)
  assert.ok(legacy.geometry.attributes.color.getX(0) > 0)
  first.geometry.attributes.color.setX(0, legacy.geometry.attributes.color.getX(0))
  assert.deepEqual(requests.sort(), [
    '/tree/tinsel-beads.glb',
    '/tree/tinsel-ribbon.glb',
    '/tree/tinsel.glb',
    '/tree/tinsel.glb',
  ])
  assert.equal(new Set(sections.map((part) => part.material)).size, sections.length)
  for (const [i, { geometry, material, length, width, kind }] of sections.entries()) {
    const style = tinsels[i]
    assert.equal(kind, style.kind)
    assert.equal(length, 2)
    assert.ok(width > 0 && width <= 1)
    const { position, normal, color } = geometry.attributes
    assert.equal(position.count, normal.count)
    assert.equal(position.count, color.count)
    assert.ok(material.vertexColors)
    assert.ok(color.array.every((v) => Number.isFinite(v) && v >= 0))
    if (kind !== 'foil') {
      const start = ends(geometry, -1)
      assert.ok(start.length > 0)
      assert.deepEqual(start, ends(geometry, 1))
    }
    if (style.key !== DEFAULT_TINSEL) {
      // Tinting may alter brightness, but neither dye may be lost or swapped.
      const palette = style.colors.map((hex) => new Color(hex))
      const seen = new Set()
      for (let j = 0; j < color.count; j++) {
        const c = new Color().fromBufferAttribute(color, j)
        const match = palette.findIndex(
          (dye) =>
            Math.abs(c.r * dye.g - c.g * dye.r) < 1e-6 && Math.abs(c.b * dye.g - c.g * dye.b) < 1e-6,
        )
        assert.ok(match >= 0, style.key)
        seen.add(match)
        if (kind === 'beads' && Math.abs(position.getX(j)) < 0.1) assert.equal(match, 0)
      }
      assert.equal(seen.size, 2)
    }
    material.dispose()
    geometry.dispose()
  }
  legacy.geometry.dispose()
  legacy.material.dispose()
})
