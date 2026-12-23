// Pack the artist's saved poses from Aseprite. Frame order is shared with parade/fox.js.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rmdir, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import sharp from 'sharp'

const run = promisify(execFile)
const aseprite = process.env.ASEPRITE_PATH || 'aseprite'
const write = process.argv.includes('--write')
const side = 320
const dir = await mkdtemp(join(tmpdir(), 'weloveyolki-poses-'))

async function decode(source, height = side) {
  const { data, info } = await sharp(source).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  assert.deepEqual([info.width, info.height, info.channels], [side, height, 4])
  return data
}

async function pose(name) {
  const png = join(dir, name + '.png')
  try {
    await run(aseprite, ['-b', resolve('models/sprites', name + '.aseprite'), '--save-as', png], {
      windowsHide: true,
    })
    return await decode(png)
  } finally {
    await unlink(png).catch((error) => {
      if (error.code !== 'ENOENT') throw error
    })
  }
}

async function verify(file, frames) {
  const raw = { width: side, height: side * frames.length, channels: 4 }
  const pixels = Buffer.concat(frames)
  const bytes = write
    ? await sharp(pixels, { raw }).webp({ lossless: true, effort: 6 }).toBuffer()
    : await readFile(file)
  const actual = await decode(bytes, raw.height)
  for (let i = 0; i < pixels.length; i += 4) {
    if (!pixels[i + 3] && !actual[i + 3]) continue
    if (pixels.readUInt32LE(i) !== actual.readUInt32LE(i))
      throw Error('Pixel mismatch in ' + file + ' on row ' + Math.floor(i / (4 * side)))
  }
  return { file, bytes }
}

// All six poses share one coat. Normalise both layers by the same 2:1
// ratio. Only the small eye strip changes during a peek. The card uses
// the fully assembled wink so browsing the gallery never loads the set.
async function peekaboo() {
  const paths = []
  async function exportLayer(name, flags, count) {
    const inputs = Array.from({ length: count }, (_, i) => join(dir, name + '-' + i + '.png'))
    paths.push(...inputs)
    await run(
      aseprite,
      [
        '-b',
        ...flags,
        resolve('models/sprites/Peekaboo.aseprite'),
        ...(count === 1 ? ['--frame-range', '0,0'] : []),
        '--save-as',
        join(dir, name + '-{frame}.png'),
      ],
      { windowsHide: true },
    )
    return inputs
  }
  async function check(name, pipeline, options) {
    const file = 'public/parade/' + name + '.webp'
    const bytes = await pipeline.webp({ effort: 6, ...options }).toBuffer()
    if (!write && !(await readFile(file)).equals(bytes))
      throw new Error('Refresh ' + file + ' using --write')
    return { file, bytes }
  }
  try {
    const [coat] = await exportLayer('body', ['--layer', 'Snowman'], 1)
    const [cover] = await exportLayer('portrait', [], 1)
    const expressions = await exportLayer('eyes', ['--ignore-layer', 'Snowman'], 6)
    const rect = { left: 528, top: 282, width: 330, height: 240 }
    const poses = []
    for (const src of expressions) {
      const shape = await sharp(src).metadata()
      assert.deepEqual([shape.width, shape.height], [1254, 1254])
      const bounds = await sharp(src).trim({ threshold: 0 }).toBuffer({ resolveWithObject: true })
      const { width, height, trimOffsetLeft, trimOffsetTop } = bounds.info
      assert.ok(
        -trimOffsetLeft > rect.left &&
          -trimOffsetTop > rect.top &&
          width - trimOffsetLeft < rect.left + rect.width &&
          height - trimOffsetTop < rect.top + rect.height,
        'Expression clipped on ' + src,
      )
      poses.push(await sharp(src).extract(rect).resize(165, 120).ensureAlpha().raw().toBuffer())
    }
    const strip = sharp(Buffer.concat(poses), { raw: { width: 165, height: 720, channels: 4 } })
    return await Promise.all([
      check('snowman', sharp(coat).resize(627), {
        quality: 96,
        alphaQuality: 100,
        smartSubsample: true,
      }),
      check('snowman-eyes', strip, { lossless: true }),
      check('snowman-wink', sharp(cover).resize(168), {
        quality: 94,
        alphaQuality: 100,
        smartSubsample: true,
      }),
    ])
  } finally {
    for (const png of paths)
      await unlink(png).catch((error) => {
        if (error.code !== 'ENOENT') throw error
      })
  }
}

try {
  const cat = await verify('public/parade/cat/60.webp', [await pose('Ambush')])
  const snow = await peekaboo()
  for (const { file, bytes } of [cat, ...snow]) {
    if (write) await writeFile(file, bytes)
    console.log(write ? 'Exported' : 'Verified', file)
  }
} finally {
  await rmdir(dir)
}
