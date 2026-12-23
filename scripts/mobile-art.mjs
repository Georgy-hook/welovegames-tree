// Lossless delivery sizes for existing illustrations. Never change the game
// poses. Keep the original art for larger projections and denser screens.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import sharp from 'sharp'
import { scenes, sceneCover, smallCover } from '../src/parade/catalog.js'
import { framesFor, peekPose } from '../src/parade/sceneFrames.js'
import { compactArt, fallbackArt } from '../src/tree/ornamentPictures.js'

const write = process.argv.includes('--write')
if (write) await mkdir('public/parade/cards', { recursive: true })
if (write) await mkdir('public/parade/peek', { recursive: true })
if (write) await mkdir('public/art/hooks', { recursive: true })
async function resize(master, file, width) {
  const packed = await sharp('public' + master)
    .resize({ width, withoutEnlargement: true })
    .webp({ lossless: true, effort: 6 })
    .toBuffer()
  if (write) await writeFile('public' + file, packed)
  else if (!(await readFile('public' + file)).equals(packed))
    throw new Error('Refresh ' + file + ' using --write')
  return packed.byteLength
}

const cards = new Map()
for (const scene of scenes) {
  const url = smallCover(scene)
  if (url) cards.set(url, sceneCover(scene))
}
for (const n of framesFor('fox', 'fox-hide')) {
  const url = '/parade/fox/' + n + '.webp'
  cards.set(peekPose(url), url)
}
const bytes = await Promise.all([
  resize('/art/panel.webp', '/art/panel-2x.webp', 449),
  resize('/art/panel.webp', '/art/panel-1x.webp', 225),
  ...[...cards].map(([file, source]) => resize(source, file, 144)),
  ...[...fallbackArt].map(async ([source, [key, small, width]]) => {
    if ((await sharp('public' + source).metadata()).width !== width)
      throw new Error('Refresh width for ' + source)
    return resize(source, compactArt(key), small)
  }),
])
console.log(
  write ? 'Saved' : 'Verified',
  bytes.length,
  'sizes,',
  bytes.reduce((a, b) => a + b, 0),
  'bytes',
)
