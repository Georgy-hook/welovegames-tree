// Capture the same GLB, pivots and physical bill contact as actors.js.
// One row per wing beat phase keeps changes of gaze in a single image.
import { chromium } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { format, resolveConfig } from 'prettier'
import { packPoses } from './pose-sheet.mjs'
import { cruiseSheet } from '../src/parade/flamingoFrames.js'

const root = process.argv[2] || '.'
const output = path.join(root, 'public/parade/fallback/Cruise-v3')
const data = path.join(root, 'src/parade')
const tips = []
const captures = []
const cells = []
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
    if (
      file === '/src/packedModel.js' ||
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
    tips.push(poses.map(({ x, down }) => [Number(x.toFixed(5)), Number(down.toFixed(5))]))
    cells.push(...poses.map((pose) => pose.pixels))
    if (cells.length === cruiseSheet.cells) {
      captures.push(await packPoses(cells, cruiseSheet, 87, 'Cruise/' + wing))
      cells.length = 0
    }
  }
  if (cells.length || captures.length !== cruiseSheet.pages) throw Error('Incomplete wing cycle')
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
console.log(tips.length, 'wing poses, each with four gaze directions')
