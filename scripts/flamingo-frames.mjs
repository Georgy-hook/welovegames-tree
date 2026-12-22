// Capture the same GLB, pivots and physical bill contact as actors.js.
// One row per wing beat phase keeps changes of gaze in a single image.
import { chromium } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { format, resolveConfig } from 'prettier'
import sharp from 'sharp'

const root = process.argv[2] || '.'
const output = path.join(root, 'public/parade/fallback/Cruise-v2')
const data = path.join(root, 'src/parade')
const tips = []
const captures = []
const tile = 210
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 })
  await page.route('**/*', (route) => {
    const file = new URL(route.request().url()).pathname
    if (file === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: '<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script><canvas style="width:140px;height:140px"></canvas>',
      })
    if (file === '/parade/flamingo.glb') return route.fulfill({ path: 'public' + file })
    if (/^\/(three\/(build|examples\/jsm)|src\/parade)\/[\w./-]+\.js$/.test(file))
      return route.fulfill({
        path: file.startsWith('/three/') ? 'node_modules' + file : file.slice(1),
        contentType: 'text/javascript',
      })
    return route.abort()
  })
  await page.goto('http://flamingo.invalid/')
  await page.evaluate(async () => {
    const { createActor } = await import('/src/parade/actors.js')
    window.bird = await createActor(document.querySelector('canvas'), 'flamingo')
  })
  for (let wing = 0; wing < 8; wing++) {
    const poses = await page.evaluate(
      (phase) => {
        const canvas = document.querySelector('canvas')
        return [-0.5, 0, 0.21, 0.57].map((y) => {
          const { x, y: down } = window.bird.pose('Cruise', phase, 1, 0, 0, 0, phase, 0, {
            x: 0.84,
            y,
            weight: 1,
          })
          return { x, down, pixels: canvas.toDataURL().split(',')[1] }
        })
      },
      (2 * wing) / 19,
    )
    const cells = []
    const anchors = []
    for (const [i, pose] of poses.entries()) {
      const input = Buffer.from(pose.pixels, 'base64')
      const { data: alpha, info } = await sharp(input)
        .extractChannel('alpha')
        .raw()
        .toBuffer({ resolveWithObject: true })
      const clipped = alpha.some(
        (a, j) => a && (j < tile || j >= tile * (tile - 1) || j % tile === 0 || j % tile === tile - 1),
      )
      if (info.width !== tile || info.height !== tile || !alpha.some(Boolean) || clipped)
        throw Error('Empty or clipped flamingo at ' + wing + '/' + i)
      cells.push({ input, left: i * tile, top: 0 })
      anchors.push([Number(pose.x.toFixed(5)), Number(pose.down.toFixed(5))])
    }
    tips.push(anchors)
    captures.push(
      await sharp({
        create: { width: tile * 4, height: tile, channels: 4, background: '#0000' },
      })
        .composite(cells)
        .webp({ quality: 87, alphaQuality: 100, effort: 5 })
        .toBuffer(),
    )
  }
} finally {
  await browser.close()
}
await mkdir(output, { recursive: true })
await mkdir(data, { recursive: true })
for (const [i, sheet] of captures.entries()) await writeFile(path.join(output, i + '.webp'), sheet)
await writeFile(
  path.join(data, 'flamingoTips.json'),
  await format(JSON.stringify(tips), {
    ...(await resolveConfig('src/parade/flamingoTips.json')),
    parser: 'json',
  }),
)
console.log(captures.length, 'wing poses, each with four gaze directions')
