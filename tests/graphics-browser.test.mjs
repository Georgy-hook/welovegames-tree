import { test } from 'node:test'
import assert from 'node:assert/strict'
import { graphicsOptions, hardwareRenderer } from '../scripts/graphics-browser.mjs'

test('Windows uses hardware D3D11 in the full browser while preserving test options', () => {
  const flags = graphicsOptions({ software: false, args: ['--disable-webgl', '--mute-audio'] }, 'win32')
  assert.equal(flags.channel, 'chromium')
  for (const key of [
    '--enable-gpu',
    '--use-angle=d3d11',
    '--disable-software-rasterizer',
    '--disable-webgl',
    '--mute-audio',
  ])
    assert.ok(flags.args.includes(key))
  assert.ok(flags.ignoreDefaultArgs.includes('--enable-unsafe-swiftshader'))
  assert.ok(!flags.args.some((flag) => flag.includes('swiftshader')))
  const other = graphicsOptions(
    { software: false, channel: 'chrome', headless: false, ignoreDefaultArgs: ['--mute-audio'] },
    'linux',
  )
  assert.equal(other.headless, false)
  assert.deepEqual(other.ignoreDefaultArgs, ['--mute-audio', '--enable-unsafe-swiftshader'])
  assert.equal(other.channel, 'chrome')
  assert.ok(!other.args.includes('--use-angle=d3d11'))
  const cpu = graphicsOptions({ software: true }, 'win32')
  assert.ok(cpu.args.includes('--use-angle=swiftshader'))
  assert.ok(!cpu.args.includes('--use-angle=d3d11'))
})

test('fallback renderers cannot be mistaken for hardware results', () => {
  for (const name of [
    undefined,
    '',
    '  ',
    'WebKit WebGL',
    'unknown',
    'disabled',
    'Google SwiftShader',
    'ANGLE (Microsoft Basic Render Driver)',
    'WARP',
    'llvmpipe (LLVM 17)',
    'Mesa softpipe',
  ])
    assert.equal(hardwareRenderer(name), false)
  for (const name of [
    'ANGLE (NVIDIA, GeForce RTX 5070 Ti, D3D11)',
    'Apple M2',
    'Mesa Intel(R) Graphics',
  ])
    assert.equal(hardwareRenderer(name), true)
})
