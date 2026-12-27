import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { AVATAR_SOURCE_BYTES, AVATAR_SOURCE_PIXELS } from '../shared/avatar.mjs'
import { photoIssue } from '../src/profile/photoFile.js'

const check = (bytes, type = '') => photoIssue(new Blob([bytes], { type }))
const hex = (text) => Buffer.from(text.replaceAll(' ', ''), 'hex')
const asset = (path) => readFileSync(new URL('../public/' + path, import.meta.url))
const png = asset('welovegames.png')

test('real photos accept matching and generic picker types only', async () => {
  for (const [mime, bytes] of [
    ['image/jpeg', asset('arcade/weloveyolki.jpg')],
    ['image/png', png],
    ['image/webp', asset('arcade/card.webp')],
  ]) {
    for (const type of [mime, '', 'application/octet-stream'])
      assert.equal(await check(bytes, type), null)
    for (const type of ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'])
      if (type !== mime) assert.equal(await check(bytes, type), 'format')
  }
})

test('check bytes before reading, handle inaccessible and short files', async () => {
  let reads = 0
  const unavailable = {
    size: AVATAR_SOURCE_BYTES + 1,
    slice() {
      reads++
      throw Error()
    },
  }
  assert.equal(await photoIssue(unavailable), 'size')
  assert.equal(reads, 0)
  assert.equal(await photoIssue({ ...unavailable, size: 33 }), 'format')
  assert.equal(reads, 1)
  assert.equal(await photoIssue(null), 'format')
  assert.equal(await photoIssue(new Blob()), 'format')
  assert.equal(await photoIssue(new Blob([png, Buffer.alloc(AVATAR_SOURCE_BYTES - png.length)])), null)
  for (let i = 1; i < 33; i++) assert.equal(await check(png.subarray(0, i)), 'format')
})

test('PNG admits the exact area limit and rejects invalid dimensions or IHDR', async () => {
  assert.equal(AVATAR_SOURCE_PIXELS, 4096 * 4096)
  const header = Buffer.from(png.subarray(0, 33))
  header.writeUInt32BE(8192, 16)
  header.writeUInt32BE(2048, 20)
  assert.equal(await check(header), null)
  header.writeUInt32BE(2049, 20)
  assert.equal(await check(header), 'pixels')
  header.writeUInt32BE(0, 16)
  assert.equal(await check(header), 'format')
  header.writeUInt32BE(100, 16)
  header[12] = 0
  assert.equal(await check(header), 'format')
})

test('JPEG skips EXIF thumbnails and marker padding, stops before scan data', async () => {
  const sof = hex('ffc0 000b 08 1000 1000 01 011100')
  const big = hex('ffc2 000b 08 1000 1001 01 011100')
  const jpeg = (...parts) => photoIssue(new Blob([hex('ffd8'), ...parts]))
  assert.equal(await jpeg(sof), null)
  assert.equal(await jpeg(hex('ffe1 000f'), sof, hex('ff'), big), 'pixels')
  assert.equal(await jpeg(hex('ffe1 000f'), big, sof), null)
  for (const bad of [
    'ffe1 0000',
    'ffe1 ffff',
    'ffda 0002',
    'ffd9 0002',
    'ff00 0002',
    'ffc0 0008 080001000101',
  ])
    assert.equal(await jpeg(hex(bad), sof), 'format')
  for (let i = 0; i < sof.length; i++) assert.equal(await jpeg(sof.subarray(0, i)), 'format')
})

test('WebP checks RIFF bounds, VP8, VP8L and extended canvas dimensions including padded metadata', async () => {
  const vp8 = hex('56503820 0a000000 100000 9d012a 0010 0010')
  const vp8l = hex('5650384c 05000000 2f ffcfff03 00')
  const vp8x = hex('56503858 0a000000 10000000 ff0f00 ff0f00')
  const webp = (...chunks) => {
    const data = Buffer.concat([hex('52494646 00000000 57454250'), ...chunks])
    data.writeUInt32LE(data.length - 8, 4)
    return check(data)
  }
  assert.equal(await webp(vp8), null)
  assert.equal(await webp(vp8l), null)
  assert.equal(await webp(vp8x, hex('414c5048 01000000 0000'), vp8), null)
  assert.equal(await webp(vp8x, vp8l), null)
  const animated = Buffer.from(vp8x)
  animated[8] = 2
  assert.equal(await webp(animated), 'format')
  assert.equal(await webp(animated, vp8), 'format')
  assert.equal(
    await webp(animated, hex('414e494d 06000000 000000000000 414e4d46 10000000'), Buffer.alloc(16)),
    null,
  )
  assert.equal(await webp(vp8x, vp8.subarray(0, 16)), 'format')
  assert.equal(await webp(hex('56503820 ffffffff'), vp8), 'format')
  vp8[14] = 1
  assert.equal(await webp(vp8), 'pixels')
  assert.equal(await webp(vp8x, vp8), 'format')
  vp8l.writeUInt32LE(4096 + (4095 << 14), 9)
  assert.equal(await webp(vp8l), 'pixels')
  vp8x[14] = 1
  assert.equal(await webp(vp8x), 'pixels')
  animated[17] = 1
  assert.equal(await webp(animated), 'pixels')
})
