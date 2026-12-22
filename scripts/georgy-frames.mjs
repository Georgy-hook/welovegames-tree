// Run from the project root: node scripts/georgy-frames.mjs [output-root] [--software]
// Sample scene time, not mixer time. A held toast still has cloud motion and
// the two nods can share a clip time while banking in different directions.
import { chromium } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { scenes } from '../src/parade/catalog.js'

import { cloudSheets as pages } from '../src/parade/cloudFlight.js'
const clips = scenes.filter((scene) => scene.actor === 'georgy')
const tile = 210
const out = path.join(process.argv.slice(2).find((arg) => !arg.startsWith('--')) || '.', 'public/parade')
const files = new Map()
const software = process.argv.includes('--software') || process.platform !== 'win32'
const browser = await chromium.launch({
  args: software ? ['--enable-unsafe-swiftshader'] : ['--enable-gpu', '--use-angle=d3d11'],
})

// Validate the stored alpha along every cell boundary, including the internal
// seams. A clipped glint here would appear on the next pose at small scales.
async function validate(buffer, size, columns, rows, label) {
  const { data, info } = await sharp(buffer)
    .extractChannel('alpha')
    .raw()
    .toBuffer({ resolveWithObject: true })
  if (info.width !== size * columns || info.height !== size * rows) throw Error('Wrong size: ' + label)
  const occupied = new Set()
  for (let i = 0; i < data.length; ++i) {
    if (!data[i]) continue
    const x = i % info.width
    const y = Math.floor(i / info.width)
    if (x % size === 0 || y % size === 0 || x % size === size - 1 || y % size === size - 1)
      throw Error('Clipped ' + label + ' at ' + x + ',' + y)
    occupied.add(Math.floor(x / size) + columns * Math.floor(y / size))
  }
  if (occupied.size !== columns * rows) throw Error('Empty frame: ' + label)
}

try {
  const page = await browser.newPage({ deviceScaleFactor: 1 })
  const errors = []
  page.on('pageerror', (error) => errors.push(error))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(new Error(message.text()))
  })
  const models = new Set()
  await page.route('**/*', (route) => {
    const file = new URL(route.request().url()).pathname
    if (file === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: '<link rel="icon" href="data:,"><script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script><canvas></canvas>',
      })
    if (file === '/parade/georgy.glb' || file === '/parade/cloud.glb') {
      models.add(file)
      return route.fulfill({ path: 'public' + file })
    }
    if (/^\/(three\/(build|examples\/jsm)|src\/parade)\/[\w./-]+\.js$/.test(file))
      return route.fulfill({
        path: file.startsWith('/three/') ? 'node_modules' + file : file.slice(1),
        contentType: 'text/javascript',
      })
    return route.abort()
  })
  await page.goto('http://georgy.invalid/')
  await page.evaluate(async (size) => {
    const { createActor } = await import('/src/parade/actors.js')
    const { playVisitors } = await import('/src/parade/visitors.js')
    const { scenes } = await import('/src/parade/catalog.js')
    const stage = {
      w: 1366,
      h: 610,
      stop: 300,
      size: 144,
      floor: 570,
      prop() {},
      cue() {},
      model(x, y, d, t, yaw, pitch, roll, alpha, bank, focus) {
        if (![t, yaw, pitch, roll, bank, ...Object.values(focus ?? {})].every(Number.isFinite))
          throw Error('Invalid pose: ' + this.clip)
        window.actor.pose(this.clip, t, 1, yaw, pitch, roll, this.time, bank, focus)
      },
    }
    const canvas = document.querySelector('canvas')
    window.prepare = async (pixels) => {
      // The game renders at 1.5x when devicePixelRatio is one.
      canvas.style.width = canvas.style.height = pixels / 1.5 + 'px'
      window.actor = await createActor(canvas, 'georgy')
      if (canvas.width !== pixels || canvas.height !== pixels)
        throw Error('Actor camera resolution changed')
    }
    window.capture = (clip, seconds) => {
      // Use the live flight path, including the leading spark and hearts.
      playVisitors({ ...stage, ...scenes.find((s) => s.clip === clip), time: seconds })
      return canvas.toDataURL().split(',')[1]
    }
    await window.prepare(size)
  }, tile)
  if (models.size !== 2) throw Error('Expected both Georgy and his cloud')
  for (const { clip, duration } of clips) {
    const count = pages[clip] * 8
    if (!count) throw Error('Missing frame count for ' + clip)
    for (let sheet = 0; sheet < pages[clip]; ++sheet) {
      const poses = await page.evaluate(
        ({ clip, duration, count, sheet }) =>
          Array.from({ length: 8 }, (_, i) =>
            window.capture(clip, (duration * (8 * sheet + i)) / (1000 * (count - 1))),
          ),
        { clip, duration, count, sheet },
      )
      const cells = poses.map((pose, i) => ({
        input: Buffer.from(pose, 'base64'),
        left: (i % 4) * tile,
        top: Math.floor(i / 4) * tile,
      }))
      const file = path.join(out, 'fallback', clip, sheet + '.webp')
      const buffer = await sharp({
        create: { width: tile * 4, height: tile * 2, channels: 4, background: '#0000' },
      })
        .composite(cells)
        .webp({ quality: 86, alphaQuality: 100, effort: 5 })
        .toBuffer()
      await validate(buffer, tile, 4, 2, file)
      files.set(file, buffer)
    }
    console.log(clip, count, 'poses')
  }
  const cover = await page.evaluate(
    async (seconds) => {
      await window.prepare(240)
      const picture = window.capture('Toast', seconds)
      window.actor.dispose()
      return picture
    },
    (clips.find((s) => s.clip === 'Toast').duration * 0.412) / 1000,
  )
  const image = await sharp(Buffer.from(cover, 'base64'))
    .webp({ quality: 94, alphaQuality: 100 })
    .toBuffer()
  await validate(image, 240, 1, 1, 'cover')
  files.set(path.join(out, 'georgy.webp'), image)
  if (errors.length) throw new AggregateError(errors, 'Errors in the actor renderer')
} finally {
  await browser.close()
}

// A model or camera error must not leave the old and new animations mixed.
for (const [file, buffer] of files) {
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, buffer)
}
