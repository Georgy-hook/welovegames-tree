// After npm run build, run node scripts/needles-light.mjs. Read the actual
// needle colour and placement passes before CSS, scenery or lamps can mask
// a dark canopy. No screenshots, fixture accounts or network access.
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { growth } from '../src/tree/growth.js'
import { launchGraphics } from './graphics-browser.mjs'

async function measure({ module, trees }) {
  const { createView } = await import(module)
  const canvas = document.querySelector('canvas')
  const gl = canvas.getContext('webgl2', { alpha: true, preserveDrawingBuffer: true })
  let accept,
    fail,
    captures = 0
  const noop = () => {}
  const view = createView(
    canvas,
    gl,
    () => fail(Error('WebGL failure')),
    noop,
    (map) => {
      captures++
      accept(map)
    },
    noop,
  )
  async function render(tree, day, snow, palette) {
    const model = { ...tree }
    const map = await new Promise((resolve, reject) => {
      fail = reject
      const guard = setTimeout(() => reject(Error('Missing needle map')), 7000)
      accept = (map) => {
        clearTimeout(guard)
        resolve(map)
      }
      view.render(model.seed, model, day, snow, palette)
    })
    if (map?.model !== model) throw Error('Stale needle map')
    return sample(map)
  }
  function sample(map) {
    const { width, height } = canvas
    const pixels = new Uint8Array(width * height * 4)
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    // Sample the shoulders above the presents. Ignore the trunk, where
    // switching materials would change the comparison with the far rim.
    let left = 0,
      right = 0,
      nl = 0,
      nr = 0,
      cool = 0,
      middle = 0,
      lower = 0
    for (let y = Math.floor(height * 0.26); y < height * 0.78; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4
        if (pixels[i + 3] !== 255) continue
        const light = 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]
        if (y > height * 0.53 && y < height * 0.64) middle += light
        if (y < height * 0.31) lower += light
        if (x < width * 0.35) {
          left += light
          nl++
        } else if (x > width * 0.65) {
          right += light
          cool += pixels[i + 2] - pixels[i]
          nr++
        }
      }
    }
    if (Math.min(nl, nr) < 400) throw Error('Missing needle coverage')
    return { left: left / nl, right: right / nr, cool: cool / nr, middle, lower, map }
  }
  async function checkBlizzard(base) {
    const before = captures
    async function cover(level, shed) {
      const tiers = new Array(18).fill(level)
      if (shed) tiers[2] = 0
      view.cover(tiers, [0, 0, 0, 0, 0])
      await new Promise(requestAnimationFrame)
      await new Promise(requestAnimationFrame)
      return sample()
    }
    const half = await cover(0.5)
    const full = await cover(1)
    const tapped = await cover(1, true)
    const reset = await cover(0)
    if (captures !== before) throw Error('Snow triggered another attachment pass')
    if (!(base.middle < half.middle && half.middle < full.middle))
      throw Error('Blizzard left no visible snow')
    if (!(tapped.middle < full.middle && tapped.lower === full.lower))
      throw Error('Shaking a branch disturbed the wrong tier')
    if (reset.middle !== base.middle || reset.lower !== base.lower)
      throw Error('Weather changed packed snow')
  }
  const reports = []
  try {
    for (const tree of trees) {
      const day = await render(tree, true, 0.62)
      const night = await render(tree, false, 0.62)
      const bare = await render(tree, true, 0)
      await checkBlizzard(bare)
      const blue = await render(tree, false, 0.62, 'ice')
      const red = await render(tree, false, 0.62, 'berry')
      const packed = await render(tree, false, 1)
      await checkBlizzard(packed)
      if (!(blue.cool > night.cool && blue.cool > red.cool))
        throw Error('Bulb colour missing from needles')
      const depth = day.map.pixels
      for (let i = 3; i < depth.length; i += 4) {
        if (
          depth[i] !== night.map.pixels[i] ||
          depth[i] !== bare.map.pixels[i] ||
          depth[i] !== blue.map.pixels[i] ||
          depth[i] !== packed.map.pixels[i] ||
          depth[i] !== red.map.pixels[i]
        )
          throw Error('Lighting displaced an attachment at ' + (i >> 2))
      }
      reports.push([day, night, bare].map(({ left, right, cool }) => ({ left, right, cool })))
    }
  } finally {
    view.dispose()
  }
  return reports
}

// Vite retains one older module graph for players who still have a tab open.
const previous = new Set(
  (
    await readFile('dist/.weloveyolki-previous', 'utf8').catch((error) => {
      if (error.code === 'ENOENT') return ''
      throw error
    })
  ).split('\n'),
)
const module = (await readdir('dist/assets')).find(
  (file) => /^view-[\w-]+\.js$/.test(file) && !previous.has('assets/' + file),
)
assert(module, 'Build the game first')
const trees = [
  growth({ seed: 17283, species: 'pine', height: 110, crown: 'classic', color: 'green' }),
  growth({ seed: 18241, species: 'fir', height: 880, crown: 'classic', color: 'green' }),
  growth({
    seed: 1359,
    species: 'spruce',
    height: 1820,
    crown: 'pagoda',
    color: 'violet',
    secondary: 'orange',
    tips: 'frost',
  }),
]
const browser = await launchGraphics()
try {
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  await page.route('**/*', (route) => {
    const { origin, pathname } = new URL(route.request().url())
    if (origin === 'http://localhost') {
      if (pathname === '/')
        return route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><div class="plant"><div class="winter-fir"><canvas style="height:440px"></canvas></div></div>',
        })
      if (/^\/(assets|tree)\/[\w.-]+$/.test(pathname)) return route.fulfill({ path: 'dist' + pathname })
    }
    return route.abort()
  })
  await page.goto('http://localhost/')
  const reports = await page.evaluate(measure, { module: '/assets/' + module, trees })
  for (const [i, [day, night, bare]] of reports.entries()) {
    const label = trees[i].species
    assert(day.right > day.left + 5, label + ' has no sunlit rim')
    assert(night.right > night.left, label + ' has no moonlit rim')
    assert(night.cool > day.cool + 5, label + ' has no cool moonlight')
    assert(day.right > night.right && day.right > bare.right, label + ' snow has lost its highlights')
  }
  console.log(
    'Needle lighting passed: sun, moon, blizzard, local shedding, graft, lamps and stable hook depths',
  )
} finally {
  await browser.close()
}
