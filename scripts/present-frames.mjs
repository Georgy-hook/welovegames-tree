// Run from the project root: node scripts/present-frames.mjs [output-root] [--software]
import { chromium } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

const root = process.argv.slice(2).find((arg) => !arg.startsWith('--')) || '.'
const out = path.join(root, 'public/tree/presents')
const size = 192
const columns = 4
const software = process.argv.includes('--software') || process.platform !== 'win32'
const files = new Map()

// Check the compressed images themselves. Never trim them: the snow anchor
// and pivot of all poses must stay at the same point in the frame.
async function validate(buffer, name) {
  const { data, info } = await sharp(buffer)
    .extractChannel('alpha')
    .raw()
    .toBuffer({ resolveWithObject: true })
  if (info.width !== size * columns || info.height !== size) throw Error('Wrong resolution: ' + name)
  const occupied = new Set()
  for (let i = 0; i < data.length; i++) {
    if (!data[i]) continue
    const x = i % info.width
    const y = Math.floor(i / info.width)
    if (x % size === 0 || x % size === size - 1 || y === 0 || y === size - 1)
      throw Error('Clipped: ' + name + ' at ' + x + ',' + y)
    occupied.add(Math.floor(x / size))
  }
  if (occupied.size !== columns) throw Error('Empty frame: ' + name)
  console.log(name, buffer.length, 'bytes')
}

const browser = await chromium.launch({
  args: software
    ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader']
    : ['--enable-gpu', '--use-angle=d3d11'],
})
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(new Error(message.text()))
  })
  await page.route('**/*', (route) => {
    const file = new URL(route.request().url()).pathname
    if (file === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: '<link rel="icon" href="data:,"><script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>',
      })
    if (file === '/tree/presents.glb' || /^\/tree\/wrap\/\d+\.webp$/.test(file))
      return route.fulfill({ path: 'public' + file })
    if (/^\/(three\/(build|examples\/jsm)|src)\/[\w./-]+\.js$/.test(file))
      return route.fulfill({
        path: file.startsWith('/three/') ? 'node_modules' + file : file.slice(1),
        contentType: 'text/javascript',
      })
    return route.abort()
  })
  await page.goto('http://presents.invalid/')
  const frames = await page.evaluate(
    async ({ size, columns }) => {
      const THREE = await import('three')
      const { loadPresents, wrapPresent } = await import('/src/tree/presentModels.js')
      const { pitch, fallbackYaw } = await import('/src/tree/presentLayout.js')
      const template = await loadPresents()
      const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true })
      renderer.setSize(size * columns, size, false)
      renderer.setScissorTest(true)
      const scene = new THREE.Scene()
      const camera = new THREE.OrthographicCamera(-0.8, 0.8, 1.35, -0.25, 0.1, 20)
      camera.position.z = 10
      // Match createView in src/tree/view.js, without the tree and contact shadows.
      const sunlight = new THREE.DirectionalLight(0xffe6cb, 3.2)
      sunlight.position.set(-5, 6, 4)
      const rim = new THREE.DirectionalLight(0xccdbff, 3.3)
      rim.position.set(1, 2, -3)
      scene.add(sunlight, rim, new THREE.HemisphereLight(0xe4f8ff, 0xd7b5ee, 1.58))
      const result = []
      for (const shape of ['Cube', 'Round', 'Wide']) {
        const yaw = fallbackYaw[shape]
        for (let palette = 0; palette < 6; palette++) {
          // Restrict both the render and its automatic clear to this print's cell.
          for (let pattern = 0; pattern < columns; pattern++) {
            if (!template.ink[pattern]) throw Error('Missing print: ' + pattern)
            const mesh = wrapPresent(template, { shape, palette, pattern, yaw }, false)
            mesh.rotation.set(pitch, yaw, 0, 'XYZ')
            scene.add(mesh)
            renderer.setViewport(pattern * size, 0, size, size)
            renderer.setScissor(pattern * size, 0, size, size)
            renderer.render(scene, camera)
            scene.remove(mesh)
          }
          result.push([shape + '-' + palette + '.webp', renderer.domElement.toDataURL().split(',')[1]])
        }
      }
      renderer.dispose()
      return result
    },
    { size, columns },
  )
  if (errors.length) throw new AggregateError(errors, 'Present renderer failed')
  for (const [name, png] of frames) {
    const buffer = await sharp(Buffer.from(png, 'base64'))
      .webp({ quality: 94, alphaQuality: 100, effort: 5 })
      .toBuffer()
    await validate(buffer, name)
    files.set(name, buffer)
  }
} finally {
  await browser.close()
}

await mkdir(out, { recursive: true })
for (const [name, buffer] of files) await writeFile(path.join(out, name), buffer)
