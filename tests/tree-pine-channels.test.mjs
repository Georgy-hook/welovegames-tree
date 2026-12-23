import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FloatType, RGFormat, Texture } from 'three'
import { cachePineChannels } from '../src/tree/pineChannels.js'

function example({ driver = 'ANGLE (Vulkan SwiftShader Device)', missing, fail } = {}) {
  const calls = []
  const source = new Texture({ width: 512, height: 512 })
  const material = { uniforms: { pineMap: { value: source } }, defines: { ORNAMENT_CONTACT: 1 } }
  const screen = {}
  let target = screen,
    mip = 0,
    releases = 0
  const gl = {
    getExtension(name) {
      if (missing === 'denied') throw Error('Disabled by browser')
      return name === missing ? null : {}
    },
    getParameter: () => driver,
    FRAMEBUFFER_COMPLETE: 1,
    checkFramebufferStatus: () => (missing === 'mip' && mip === 7 ? 0 : 1),
  }
  const renderer = {
    getContext: () => gl,
    getRenderTarget: () => target,
    setRenderTarget(next, face, level) {
      if (next !== screen && level === 0) next.addEventListener('dispose', () => releases++)
      target = next
      mip = level
    },
    render({ material: { uniforms } }) {
      assert.equal(uniforms.source.value, source)
      assert.equal(uniforms.level.value, mip)
      assert.equal(target.texture.generateMipmaps, mip === 0)
      calls.push(mip)
      if (fail === mip) throw Error('Lost upload')
    },
  }
  const cache = cachePineChannels(renderer, material)
  assert.equal(target, screen)
  return { cache, source, material, calls, releases: () => releases }
}

test('Incomplete mip levels keep the original pine texture and free their partial target', () => {
  const { cache, source, material, calls, releases } = example({ missing: 'mip' })
  assert.equal(cache, undefined)
  assert.equal(material.uniforms.pineMap.value, source)
  assert.equal(calls.length, 7)
  assert.equal(releases(), 1)
})

test('The software renderer copies every original pine mip once and can retry from the original texture', () => {
  const { cache, source, material, calls, releases } = example()
  assert.deepEqual(
    calls,
    Array.from({ length: 10 }, (_, i) => i),
  )
  const texture = material.uniforms.pineMap.value
  assert.equal(texture.format, RGFormat)
  assert.equal(texture.type, FloatType)
  assert.equal(texture.generateMipmaps, false)
  assert.equal(texture.minFilter, source.minFilter)
  assert.equal(material.defines.LINEAR_PINE, 1)
  assert.equal(releases(), 0)
  cache.restore()
  assert.equal(releases(), 1)
  assert.equal(material.uniforms.pineMap.value, source)
  assert.deepEqual(material.defines, { ORNAMENT_CONTACT: 1 })
  assert.equal(material.needsUpdate, true)
  const fresh = example()
  fresh.cache.dispose()
  assert.equal(fresh.releases(), 1)
})

test('Native hardware, privacy limits and interrupted cache creation preserve the direct pine upload', () => {
  for (const options of [
    { driver: 'Adreno' },
    { driver: 'ANGLE (NVIDIA, Direct3D11)' },
    { missing: 'denied' },
    { missing: 'WEBGL_debug_renderer_info' },
    { missing: 'EXT_color_buffer_float' },
    { missing: 'OES_texture_float_linear' },
    { fail: 3 },
  ]) {
    const { cache, source, material, calls, releases } = example(options)
    assert.equal(cache, undefined)
    assert.equal(material.uniforms.pineMap.value, source)
    assert.deepEqual(material.defines, { ORNAMENT_CONTACT: 1 })
    assert.equal(releases(), options.fail ? 1 : 0)
    assert.equal(calls.length, options.fail ? 4 : 0)
  }
})
