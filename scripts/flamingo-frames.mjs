// Capture the same GLB, pivots and physical bill contact as actors.js.
// One row per wing beat phase keeps changes of gaze in a single image.
import { launchGraphics } from './graphics-browser.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { format, resolveConfig } from 'prettier'
import sharp from 'sharp'
import { packPoses } from './pose-sheet.mjs'
import { cruiseSheet, escortSheet } from '../src/parade/flamingoFrames.js'

const root = process.argv.slice(2).find((arg) => !arg.startsWith('--')) || '.'
const output = path.join(root, 'public/parade/fallback/Cruise-v3')
const data = path.join(root, 'src/parade')
const tips = []
const captures = []
const cells = []
const turns = []
let portrait
const browser = await launchGraphics()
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
    if (
      ['/src/packedModel.js', '/src/actorVectors.js', '/src/webglOptions.js'].includes(file) ||
      /^\/(three\/(build|examples\/jsm)|src\/parade)\/[\w./-]+\.js$/.test(file)
    )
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
        const ahead = [-0.5, 0, 0.21, 0.57].map((y) => ({ x: 0.84, y, weight: 1 }))
        // The sleigh trails the scout and runs below it. Reuse its real
        // neck and head pivots, looking into the bank on the way round.
        const escort = [0.25, 0.5, 0.75, 1].map((lookBack) => ({
          x: 0.92 - 2.42 * lookBack,
          y: 0.78 * lookBack,
          weight: 1,
          lookBack,
        }))
        return [...ahead, ...escort].map((focus) => {
          const { x, y: down } = window.bird.pose('Cruise', phase, 1, 0, 0, 0, phase, 0, focus)
          return { x, down, pixels: canvas.toDataURL().split(',')[1] }
        })
      },
      (2 * wing) / 19,
    )
    tips.push(poses.map(({ x, down }) => [Number(x.toFixed(5)), Number(down.toFixed(5))]))
    cells.push(...poses.slice(0, 4).map((pose) => pose.pixels))
    turns.push(...poses.slice(4).map((pose) => pose.pixels))
    if (cells.length === cruiseSheet.cells) {
      captures.push(await packPoses(cells, cruiseSheet, 87, 'Cruise/' + wing))
      cells.length = 0
    }
  }
  if (cells.length || captures.length !== cruiseSheet.pages) throw Error('Incomplete wing cycle')
  // Render the catalogue portrait directly at 240px. The downstroke shows
  // both wings and leaves the sunglasses clear of the leading edge.
  const png = await page.evaluate(async () => {
    const canvas = document.querySelector('canvas')
    canvas.style.width = canvas.style.height = '160px'
    const { createActor } = await import('/src/parade/actors.js')
    const bird = await createActor(canvas, 'flamingo')
    bird.pose('Cruise', 0.47, 1, 0.72, 0.48, 0.25, 0.47, 0, {
      x: 0.88,
      y: -0.11,
      weight: 1,
      lookBack: 0.17,
    })
    return canvas.toDataURL().split(',')[1]
  })
  portrait = await sharp(Buffer.from(png, 'base64')).webp({ lossless: true, effort: 6 }).toBuffer()
} finally {
  await browser.close()
}
const escort = await packPoses(turns, escortSheet, 87, 'Escort')
await mkdir(output, { recursive: true })
await mkdir(data, { recursive: true })
for (const [i, sheet] of captures.entries()) await writeFile(path.join(output, i + '.webp'), sheet)
await writeFile(path.join(output, '..', 'Escort-v1.webp'), escort)
await writeFile(path.join(root, 'public/parade/flamingo.webp'), portrait)
await writeFile(
  path.join(data, 'flamingoTips.json'),
  await format(JSON.stringify(tips), {
    ...(await resolveConfig('src/parade/flamingoTips.json')),
    parser: 'json',
  }),
)
console.log(tips.length, 'wing poses with four gaze directions and four escort turns, plus portrait')
