// Regenerate the clearing prints after exporting public/parade/porcelain.glb.
// Only trim the transparent border and resample the real WebGL camera image.
import { figureIds } from '../shared/figurines.mjs'
import { createServer } from 'vite'
import { launchGraphics } from './graphics-browser.mjs'
import sharp from 'sharp'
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
  await p.evaluate(async () => {
    let { createFigureView } = await import('/src/tree/figureView.js')
    window.camera = await createFigureView(
      document.querySelector('canvas'),
      new AbortController().signal,
      true,
    )
  })
  for (const [i, id] of figureIds.entries()) {
    let data = await p.evaluate(
      ([id, angle]) => {
        window.camera.show(id, angle)
        return document.querySelector('canvas').toDataURL().split(',')[1]
      },
      [id, [10, 7, -6, -8, -10, 5][i]],
    )
    const png = Buffer.from(data, 'base64')
    const img = await sharp(png).trim({ threshold: 1 }).png().toBuffer()
    const file = await sharp(img)
      .resize({ height: 288 })
      .webp({ quality: 94, alphaQuality: 100 })
      .toFile('public/tree/figurines/' + id + '.webp')
    console.log(id, file.width, file.height, file.size)
  }
} finally {
  await browser.close()
  await server.close()
}
