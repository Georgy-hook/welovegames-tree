// Technical exports of the existing artwork. Run only when public/art changes.
// Full-size originals stay available to the shop, close-ups and other screens.
import sharp from 'sharp'
import { mkdir } from 'node:fs/promises'

const widths = {
  'fir-icon': 176,
  menu: 120,
  snow: 66,
  leaf: 108,
  'my-tree': 80,
  forest: 84,
  shop: 140,
  cup: 180,
  bag: 180,
  games: 180,
  gift: 180,
  food: 132,
  'heart-toy': 136,
  ruler: 56,
  love: 56,
  friend: 60,
  chat: 112,
  close: 94,
  profile: 132,
  home: 132,
  moon: 98,
  sun: 98,
  avatar: 128,
  coin: 80,
  bubble: 384,
  green: 540,
  'top-gold': 216,
  blue: 472,
  chalet: 768,
  hanger: 216,
}
await mkdir('public/hud', { recursive: true })
const save = (image, name, quality = 94) =>
  image.webp({ quality, alphaQuality: 100, effort: 6 }).toFile('public/hud/' + name + '.webp')
for (const [name, width] of Object.entries(widths)) {
  const img = sharp('public/art/' + name + '.webp')
  await save(img.resize({ width, kernel: 'nearest', withoutEnlargement: true }), name)
}
// With background-size:cover only the middle 2/3 of the height in width can
// ever be visible in a narrow portrait viewport. Keep every source row.
for (const name of ['night', 'day']) {
  const img = sharp('public/art/' + name + '.webp')
  const { width, height } = await img.metadata()
  const half = Math.ceil(height / 3)
  await save(img.clone(), name + '-wide', 83)
  await save(img.extract({ left: width / 2 - half, top: 0, width: half * 2, height }), name, 83)
}

// 512 px is more than twice the usual on-screen span of a single needle card.
await sharp('node_modules/@dgreenheck/ez-tree/src/lib/assets/leaves/pine_color.png')
  .resize({ width: 512, kernel: 'nearest', withoutEnlargement: true })
  .webp({ quality: 95, alphaQuality: 100, effort: 6 })
  .toFile('src/tree/pine.webp')
