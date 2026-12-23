// Run from the project root after changing the keeper rig. Capture the existing
// model through the same camera, shaders, mixer and hand poses as the game.
// Crop only empty padding. The poses keep the original 210px projection.
import { launchGraphics } from './graphics-browser.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { format, resolveConfig } from 'prettier'
import sharp from 'sharp'
import { scenes } from '../src/parade/catalog.js'
import { packPoses } from './pose-sheet.mjs'
import { keeperSheet } from '../src/parade/keeperSheets.js'

const target = process.argv.slice(2).find((arg) => !arg.startsWith('--')) || '.'
const out = path.join(target, 'public/parade')
const data = path.join(target, 'src/parade')

const offsets = {}
const contacts = {}
const captures = new Map()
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
    if (file === '/parade/keeper.glb') return route.fulfill({ path: 'public' + file })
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
  await page.goto('http://keeper.invalid/')
  await page.evaluate(async () => {
    const { createActor } = await import('/src/parade/actors.js')
    const { garlandFocus } = await import('/src/parade/visitors.js')
    window.lights = (t) => garlandFocus(t, 280, 469, 238, { w: 1366, h: 610 })
    window.keeper = await createActor(document.querySelector('canvas'), 'keeper')
  })
  for (const { clip } of scenes.filter((s) => s.actor === 'keeper')) {
    const folder = path.join(out, 'fallback', clip + '-v2')
    await mkdir(folder, { recursive: true })
    const slots = (offsets[clip] = [])
    const supports = (contacts[clip] = [])
    const track = keeperSheet(clip)
    const { pages, cells: count } = track
    for (let sheet = 0; sheet < pages; sheet++) {
      const poses = await page.evaluate(
        ({ clip, times }) => {
          const canvas = document.querySelector('canvas')
          return times.map((seconds) => {
            const focus = clip === 'Window' ? window.lights(seconds) : undefined
            const { dx, contacts } = window.keeper.pose(clip, seconds, 1, 0, 0, 0, seconds, 0, focus)
            return { dx, contacts, pixels: canvas.toDataURL().split(',')[1] }
          })
        },
        { clip, times: Array.from({ length: count }, (_, i) => track.seconds(sheet * count + i)) },
      )
      for (const { dx, contacts } of poses) {
        slots.push(Number(dx.toFixed(5)))
        supports.push(contacts.map((point) => point.map((n) => Number(n.toFixed(5)))))
      }
      const file = path.join(folder, sheet + '.webp')
      captures.set(
        file,
        await packPoses(
          poses.map((pose) => pose.pixels),
          track,
          85,
          file,
        ),
      )
    }
    console.log(clip, slots.length, 'poses')
  }
  const cover = await page.evaluate(() => {
    window.keeper.pose('Greet', 5.12, 1, -0.57)
    return document.querySelector('canvas').toDataURL().split(',')[1]
  })
  for (const [file, buffer] of captures) await writeFile(file, buffer)
  await sharp(Buffer.from(cover, 'base64')).webp({ quality: 94 }).toFile(path.join(out, 'keeper.webp'))
  await mkdir(data, { recursive: true })
  await writeFile(
    path.join(data, 'keeperFrames.json'),
    await format(JSON.stringify(offsets), {
      ...(await resolveConfig('src/parade/keeperFrames.json')),
      parser: 'json',
    }),
  )
  await writeFile(
    path.join(data, 'keeperContacts.json'),
    await format(JSON.stringify(contacts), {
      ...(await resolveConfig('src/parade/keeperContacts.json')),
      parser: 'json',
    }),
  )
} finally {
  await browser.close()
}
