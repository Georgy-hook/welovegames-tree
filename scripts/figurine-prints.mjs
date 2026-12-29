// Regenerate the clearing prints after exporting porcelain.glb or petite.glb.
// The shelf images are tightly cropped. --field captures both times of day
// using the exact camera, framing and pose the player sees while turning.
import { createServer } from 'vite'
import { mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import sharp from 'sharp'
import { launchGraphics } from './graphics-browser.mjs'
import { figureIds, gnomeColors, figureType } from '../shared/figurines.mjs'
import { figureImage, petite } from '../src/tree/figureAssets.js'
import { figureSizes } from '../src/tree/figureSnapshots.js'
const field = process.argv.includes('--field')
const jobs = figureIds
  .filter(
    (id) =>
      id === figureType(id) &&
      (!process.argv.includes('--petite') || petite(id)) &&
      (!process.argv.includes('--porcelain') || !petite(id)),
  )
  .flatMap((id) => (id === 'gnome' ? gnomeColors : [null]).map((color) => ({ id, color })))
const server = await createServer({
  configFile: false,
  server: { port: 0, host: '127.0.0.1', strictPort: false },
  optimizeDeps: {
    include: [
      'three',
      'three/addons/loaders/GLTFLoader.js',
      'three/addons/environments/RoomEnvironment.js',
    ],
  },
})
const browser = await launchGraphics()
try {
  await server.listen()
  const base = server.resolvedUrls.local[0]
  const p = await browser.newPage({ viewport: { width: 700, height: 840 }, deviceScaleFactor: 1 })
  p.on('pageerror', (e) => console.log(e.message))
  p.on('console', (e) => {
    if (e.type() === 'error') console.log(e.text().slice(-500))
  })
  await p.route('**/studio-print', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: '<body style="margin:0"><canvas style="width:640px;height:800px"></canvas></body>',
    }),
  )
  await p.goto(base + 'studio-print')
  await p.evaluate(
    async (first) => {
      const { createFigureView, printAngles, prepareFigure } = await import('/src/tree/figureView.js')
      window.printAngles = printAngles
      window.prepareFigure = prepareFigure
      window.camera = await createFigureView(
        document.querySelector('canvas'),
        new AbortController().signal,
        first.field ? 'field' : true,
        first.id,
      )
    },
    { field, id: jobs[0].id },
  )
  for (const { id, color } of jobs) {
    const size = figureSizes[id] ?? figureSizes.regular
    for (const day of field ? [true, false] : [null]) {
      const data = await p.evaluate(
        async ({ id, color, size, day }) => {
          await window.prepareFigure(id)
          window.camera.show(id, day == null ? window.printAngles[id] : 0, color, size, day)
          return document.querySelector('canvas').toDataURL().split(',')[1]
        },
        { id, color, size: { width: size.width * 3, height: size.height * 3 }, day },
      )
      const png = Buffer.from(data, 'base64')
      const img = field ? png : await sharp(png).trim({ threshold: 1 }).png().toBuffer()
      const path = 'public' + figureImage(id, color, day).split('?')[0]
      await mkdir(dirname(path), { recursive: true })
      const file = await sharp(img)
        .resize({ height: 288 })
        .webp({ quality: 94, alphaQuality: 100 })
        .toFile(path)
      console.log(path, file.width, file.height, file.size)
    }
  }
} finally {
  await browser.close()
  await server.close()
}
