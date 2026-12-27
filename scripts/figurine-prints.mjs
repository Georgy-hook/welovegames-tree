// Regenerate the clearing prints after exporting porcelain.glb or petite.glb.
// Only trim the transparent border and resample the real WebGL camera image.
import { createServer } from 'vite'
import sharp from 'sharp'
import { launchGraphics } from './graphics-browser.mjs'
import { figureIds, gnomeColors, figureType } from '../shared/figurines.mjs'
import { figureImage, petite } from '../src/tree/figureAssets.js'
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
  await p.evaluate(async (first) => {
    const { createFigureView, printAngles, prepareFigure } = await import('/src/tree/figureView.js')
    window.printAngles = printAngles
    window.prepareFigure = prepareFigure
    window.camera = await createFigureView(
      document.querySelector('canvas'),
      new AbortController().signal,
      true,
      first,
    )
  }, jobs[0].id)
  for (const { id, color } of jobs) {
    const data = await p.evaluate(
      async ({ id, color }) => {
        await window.prepareFigure(id)
        window.camera.show(id, window.printAngles[id], color)
        return document.querySelector('canvas').toDataURL().split(',')[1]
      },
      { id, color },
    )
    const png = Buffer.from(data, 'base64')
    const img = await sharp(png).trim({ threshold: 1 }).png().toBuffer()
    const file = await sharp(img)
      .resize({ height: 288 })
      .webp({ quality: 94, alphaQuality: 100 })
      .toFile('public' + figureImage(id, color).split('?')[0])
    console.log(id, color, file.width, file.height, file.size)
  }
} finally {
  await browser.close()
  await server.close()
}
