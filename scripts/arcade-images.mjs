// Normalized nearest-neighbour exports from the original illustrations.
// Use tiny fallbacks behind the posters and scaled icons for the rules.
import sharp from 'sharp'
import { copyFile, mkdir } from 'node:fs/promises'
import { kinds } from '../shared/arcade.mjs'
import { exportsByName } from '../src/games/spriteSizes.js'

await mkdir('src/games/previews', { recursive: true })
async function exportImage(src, width, dest, quality = 94) {
  await sharp('public/art/' + src + '.webp')
    .resize({ width, kernel: 'nearest', withoutEnlargement: true })
    .webp({ quality, alphaQuality: 100, effort: 6 })
    .toFile(dest + '.webp')
}
for (const [index, kind] of kinds.entries()) {
  await exportImage('game' + (index + 1), 72, 'src/games/previews/' + kind, 82)
}
for (const name of ['book', 'medal1', 'cup']) {
  await exportImage(name, 44, 'src/games/previews/' + name, 85)
}
await exportImage('ribbon', 148, 'src/games/previews/title', 85)
await exportImage('book', 96, 'public/hud/book')
await exportImage('medal1', 108, 'public/hud/medal1')

for (const name of [
  'card',
  'find',
  'target',
  'snowball',
  'snake-head',
  'shield',
  'snow',
  'leaf',
  'bolt',
  'arc-lamp',
  'arc-sled',
]) {
  await exportImage(name, 42, 'src/games/previews/rule-' + name, 84)
}
await copyFile('public/hud/coin.webp', 'src/games/previews/rule-coin.webp')
await sharp('public/arcade/present-duck.webp')
  .resize({ width: 42, kernel: 'nearest' })
  .webp({ quality: 84, alphaQuality: 100, effort: 6 })
  .toFile('src/games/previews/rule-duck.webp')
await sharp('public/music/art/note.webp')
  .resize({ width: 52, kernel: 'nearest', withoutEnlargement: true })
  .webp({ quality: 88, alphaQuality: 100, effort: 6 })
  .toFile('src/games/previews/music-note.webp')

await mkdir('public/arcade', { recursive: true })
for (const [name, side] of Object.entries(exportsByName)) {
  await sharp('public/art/' + name + '.webp')
    .resize({ width: side, height: side, fit: 'inside', kernel: 'nearest', withoutEnlargement: true })
    .webp({ quality: 94, alphaQuality: 100, effort: 6 })
    .toFile('public/arcade/' + name + '.webp')
}

// These previews are only seen while the high density edition is in flight.
for (const [name, width] of [
  ['theatre', 96],
  ['theatre-day', 96],
  ['phone', 66],
  ['phone-day', 66],
  ['ribbon', 148],
  ['blue', 54],
  ['gold', 54],
  ['orb-blue', 24],
  ...kinds.map((kind) => ['ticket-' + kind, 39]),
  ['label-navy', 58],
  ['label-frost', 58],
]) {
  await sharp('public/arcade/fair/' + name + '.webp')
    .resize({ width, kernel: 'nearest' })
    .webp({ quality: 58, alphaQuality: 80, effort: 6 })
    .toFile('src/games/previews/fair-' + name + '.webp')
}
