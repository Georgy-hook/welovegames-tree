// Run after npm run build. Measure only GLB pixels before the CSS lamps,
// the sky and the camera's page transform can affect the measurements.
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { growth } from '../src/tree/growth.js'
import { arrangeView } from '../src/tree/layout.js'
import { launchGraphics } from './graphics-browser.mjs'

const paint = '/api/paint/s00000000-0000-0000-0000-000000000001.webp'
const model = growth({ seed: 18241, species: 'fir', height: 880, crown: 'classic', color: 'green' })
// Isolate the middle bulb between two hooks. Its reflection must be to the
// right on the left shell and to the left on the right shell.
const distance = (b) => Math.hypot(b.x - 50, b.y - 49)
model.bulbs = [model.bulbs.reduce((a, b) => (distance(a) < distance(b) ? a : b))]
model.treeKey = 'my'
const { diameter, positions } = arrangeView(
  [
    { id: 'plain', shape: 'classic', x: 0.4, y: 0.51 },
    { id: 'ink', shape: 'round', x: 0.6, y: 0.51, entry: { image: paint } },
  ],
  model,
)
const items = positions.map(({ item, point }) => ({ ...item, point }))

async function measure({ module, model, items, diameter }) {
  const { createView } = await import(module)
  const canvas = document.querySelector('canvas')
  const gl = canvas.getContext('webgl2', { alpha: true, preserveDrawingBuffer: true })
  const frame = () => new Promise(requestAnimationFrame)
  let surface, failed
  async function until(ok, label) {
    const start = performance.now()
    while (!ok()) {
      if (failed || performance.now() - start > 7000) throw Error('Missing ' + label)
      await frame()
    }
  }
  const noop = () => {}
  const fail = () => (failed = true)
  const ready = (map) => (surface = map)
  const view = createView(canvas, gl, fail, noop, ready, noop)

  // Subtract two illuminants on the same pose. Painted surface features
  // and static window reflections cancel out. Discard cap, rim and wire.
  async function sample(palette, tilt) {
    view.render(model.seed, model, false, 0.62, palette)
    await frame()
    const { width, height } = canvas
    return items.map(({ point }) => {
      const size = height * 0.008 * diameter * point.scale
      const arm = 0.59 * Math.cos(0.115 + 0.4 * tilt)
      const cx = point.x * width - size * arm * Math.sin(tilt)
      const cy = (1 - point.y) * height + size * (0.512 - arm * Math.cos(tilt))
      const half = Math.ceil(0.41 * size)
      const pixels = new Uint8Array(half * half * 16)
      const x = Math.round(cx),
        y = Math.round(cy)
      gl.readPixels(x - half, y - half, 2 * half, 2 * half, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      return { pixels, half, size, ox: x - cx, oy: y - cy }
    })
  }
  async function pose(yaw = 0, tilt = 0) {
    view.turn(items.map(({ id }) => [id, yaw]))
    // Pause the wind pendulum at a real tilt for the two colour passes.
    const motion = { playState: 'paused', currentTime: 0, cancel: noop }
    for (const { id } of items) view.swing({ id, angles: [tilt, tilt], motion })
    // A village bitmap can finish decoding between any two draws on a
    // cold cache. Count only colour that changes in both directions.
    const warm = await sample('honey', tilt),
      cool = await sample('ice', tilt),
      again = await sample('honey', tilt)
    return warm.map(({ pixels, half, size, ox, oy }, idx) => {
      const blue = cool[idx].pixels
      const gold = again[idx].pixels
      let x = 0,
        y = 0,
        total = 0,
        peak = 0,
        count = 0
      for (let i = 0; i < pixels.length; i += 4) {
        const dx = (((i / 4) % (2 * half)) + 0.5 - half + ox) / size
        const dy = (Math.floor(i / (8 * half)) + 0.5 - half + oy) / size
        if (dx * dx + dy * dy > 0.407 ** 2 || pixels[i + 3] !== 255 || blue[i + 3] !== 255) continue
        const diff = Math.min(pixels[i] - pixels[i + 2], gold[i] - gold[i + 2]) - blue[i] + blue[i + 2]
        if (diff <= 12) continue
        const weight = diff ** 2
        total += weight
        x += weight * dx
        y += weight * dy
        peak = Math.max(peak, diff)
        count++
      }
      return { x: x / (total || 1), y: y / (total || 1), peak, count }
    })
  }
  async function mount() {
    document.documentElement.dataset.motion = 'off'
    view.render(model.seed, model, false, 0.62, 'honey')
    await until(() => surface?.model === model, 'needle map')
    view.decorate({ treeKey: model.treeKey, items, diameter, surface })
    await frame()
    await until(
      () =>
        document.querySelector('[data-projected]') &&
        document.querySelectorAll('[data-solid]').length === 2,
      'painted GLB',
    )
  }
  try {
    await mount()
    document.documentElement.dataset.motion = 'on'
    const rest = await pose()
    const turn = await pose(40)
    const wind = await pose(0, 0.13)
    const reverse = await pose(0, -0.13)
    const initial = canvas.height
    canvas.style.height = '1240px'
    await until(() => canvas.height > initial, 'zoom')
    const zoom = await pose()
    // Visit another tree with the same seed and ornament ids but no lamps.
    // Reused instance slots must not carry their old source across visits.
    model = { ...model, treeKey: 'other', bulbs: [] }
    await mount()
    const dark = await pose()
    return { rest, turn, wind, reverse, zoom, dark }
  } finally {
    view.dispose()
  }
}

// Vite retains one older module graph for players with an open tab.
const old = new Set(
  (
    await readFile('dist/.weloveyolki-previous', 'utf8').catch((error) => {
      if (error.code === 'ENOENT') return ''
      throw error
    })
  ).split('\n'),
)
const module = (await readdir('dist/assets')).find(
  (name) => /^view-[\w-]+\.js$/.test(name) && !old.has('assets/' + name),
)
assert(module, 'Build the game first')
async function check(browser, library) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 940 } })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (msg) => {
    if (/WebGL: INVALID|Shader Error/.test(msg.text())) errors.push(msg.text())
  })
  await page.route('**/*', (route) => {
    const { origin, pathname } = new URL(route.request().url())
    if (origin === 'http://localhost') {
      if (pathname === '/')
        return route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><html data-motion="off"><div class="plant"><div class="winter-fir"><canvas style="height:920px"></canvas></div><i data-ornament="plain"></i><i data-ornament="ink"></i></div></html>',
        })
      // Fully opaque game art exercises the artist's 360° surface, where
      // an effect applied only to the base material would be invisible.
      if (pathname === paint) return route.fulfill({ path: 'dist/hud/night-wide.webp' })
      // Force both detail levels through precisely the same camera and
      // lighting. The actual LOD switch is exercised in tree-crowd.mjs.
      if (pathname === '/tree/baubles.glb')
        return route.fulfill({ path: 'dist/tree/' + library + '.glb' })
      if (/^\/(assets|tree|hud|tree\/wrap)\/[\w.-]+$/.test(pathname))
        return route.fulfill({ path: 'dist' + pathname })
    }
    return route.abort()
  })
  await page.goto('http://localhost/')
  const result = await page.evaluate(measure, { module: '/assets/' + module, model, items, diameter })
  await page.close()
  const describe = ({ x, y, count, peak }, i) =>
    `${items[i].shape} ${count}px peak ${peak} at ${x.toFixed(3)},${y.toFixed(3)}`
  for (const [pose, lights] of Object.entries(result))
    console.log(library, pose, lights.map(describe).join(' | '))
  assert.deepEqual(errors, [])
  const { rest, turn, wind, reverse, zoom, dark } = result
  assert(
    dark.every(({ count }) => !count),
    'Lingering highlight after a visit to an unlit tree',
  )
  for (const [name, lights] of Object.entries({ rest, turn, wind, reverse, zoom })) {
    for (const [i, light] of lights.entries())
      assert(light.peak >= 40 && light.count >= 3, name + ' lost the ' + items[i].shape + ' lamp')
  }
  assert(rest[0].x > 0.08 && rest[1].x < -0.08, 'Both highlights should face the actual source')
  assert(rest[0].x - turn[0].x > 0.06, 'Turning flattened glass should move the glint inwards')
  assert(
    Math.abs(rest[1].x - turn[1].x) < 0.04,
    'A round shell should not carry the glint around with the paint',
  )
  const travel = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
  for (const [i, light] of rest.entries()) {
    assert(travel(wind[i], reverse[i]) > 0.012, 'Sway must change reflection relative to the glass')
    assert(travel(light, zoom[i]) < 0.02, 'Reflection slipped at zoom')
  }
  return rest
}

const browser = await launchGraphics()
try {
  const full = await check(browser, 'baubles')
  const small = await check(browser, 'baubles-small')
  for (const [i, p] of full.entries()) {
    const q = small[i]
    // At the 21 CSS-pixel LOD threshold even a 4% shift would still be subpixel.
    assert(Math.hypot(p.x - q.x, p.y - q.y) < 0.04, 'Reflection jumped between detail levels')
  }
} finally {
  await browser.close()
}
