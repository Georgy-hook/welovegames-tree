// Export the artist's saved poses through Aseprite. No painting, scaling
// or interpolation here. The vertical order is shared with parade/fox.js.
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

try {
  const cat = await verify('public/parade/cat/60.webp', [await pose('Ambush')])
  const friend = [await decode('public/art/snow-friend.webp')]
  for (const expression of ['right', 'left', 'laugh', 'lowright', 'lowleft'])
    friend.push(await pose('snow-' + expression))
  const snow = await verify('public/parade/snow-friend.webp', friend)
  for (const { file, bytes } of [cat, snow]) {
    if (write) await writeFile(file, bytes)
    console.log(write ? 'Exported' : 'Verified', file)
  }
} finally {
  await rmdir(dir)
}
