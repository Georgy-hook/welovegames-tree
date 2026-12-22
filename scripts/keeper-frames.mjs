// Run from the project root after changing the keeper rig. Capture the existing
// model through the same camera, shaders, mixer and hand poses as the game.
// Each sheet holds eight 210px poses, sampled at about ten poses per second.
import { chromium } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { format, resolveConfig } from 'prettier'
import sharp from 'sharp'
import { scenes } from '../src/parade/catalog.js'

const target = process.argv[2] || '.'
const out = path.join(target, 'public/parade')
const data = path.join(target, 'src/parade')

const offsets = {}
const contacts = {}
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
    if (file === '/parade/keeper.glb') return route.fulfill({ path: 'public' + file })
    if (/^\/(three\/(build|examples\/jsm)|src\/parade)\/[\w./-]+\.js$/.test(file))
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
  for (const { clip, duration } of scenes.filter((s) => s.actor === 'keeper')) {
    const folder = path.join(out, 'fallback', clip)
    await mkdir(folder, { recursive: true })
    const slots = (offsets[clip] = [])
    const supports = (contacts[clip] = [])
    const pages = Math.max(1, Math.round(duration / 800))
    for (let sheet = 0; sheet < pages; sheet++) {
      const poses = await page.evaluate(
        ({ clip, duration, sheet, pages }) => {
          const canvas = document.querySelector('canvas')
          return Array.from({ length: 8 }, (_, i) => {
            const seconds = (duration * (sheet * 8 + i)) / (1000 * (pages * 8 - 1))
            const focus = clip === 'Window' ? window.lights(seconds) : undefined
            const { dx, contacts } = window.keeper.pose(clip, seconds, 1, 0, 0, 0, seconds, 0, focus)
            return { dx, contacts, pixels: canvas.toDataURL().split(',')[1] }
          })
        },
        { clip, duration, sheet, pages },
      )
      const cells = []
      for (const [i, { dx, contacts, pixels }] of poses.entries()) {
        const input = Buffer.from(pixels, 'base64')
        const { data: alpha, info } = await sharp(input)
          .extractChannel('alpha')
          .raw()
          .toBuffer({ resolveWithObject: true })
        if (
          info.width !== tile ||
          info.height !== tile ||
          !alpha.some(Boolean) ||
          alpha.some(
            (a, j) =>
              a && (j < tile || j >= tile * (tile - 1) || j % tile === 0 || j % tile === tile - 1),
          )
        )
          throw Error('Empty or clipped frame ' + clip + ' ' + sheet + '/' + i)
        slots.push(Number(dx.toFixed(5)))
        supports.push(contacts.map((point) => point.map((n) => Number(n.toFixed(5)))))
        cells.push({ input, left: (i % 4) * tile, top: Math.floor(i / 4) * tile })
      }
      await sharp({ create: { width: tile * 4, height: tile * 2, channels: 4, background: '#0000' } })
        .composite(cells)
        .webp({ quality: 85, alphaQuality: 100, effort: 5 })
        .toFile(path.join(folder, sheet + '.webp'))
    }
    console.log(clip, slots.length, 'poses')
  }
  const cover = await page.evaluate(() => {
    window.keeper.pose('Greet', 5.12, 1, -0.57)
    return document.querySelector('canvas').toDataURL().split(',')[1]
  })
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
