// node scripts/snow-review.mjs after a production build. Only real browser pixels are cropped and packed.
// Each entry in manifest.json corresponds to one tile in row-major order.
// Compare the sole, snow edge and shadow. This samples contact poses, not smoothness.
import { once } from 'node:events'
import { mkdir, writeFile } from 'node:fs/promises'
import { strict as assert } from 'node:assert'
import sharp from 'sharp'
import { createGameServer } from '../server/app.mjs'
import { branchPoint } from '../server/placement.mjs'
import { scenes } from '../src/parade/catalog.js'
import { launchGraphics } from './graphics-browser.mjs'

const dir = 'work/snow-review'
// Samples use fractions of the projected duration. The third field isolates dropped props.
const ground = [
  ['cat-paw', 0.52],
  ['cat-paw', 0.62],
  ['cat-chase', 0.24],
  ['cat-ambush', 0.64],
  ['rabbit-hurdles', 0.218],
  ['rabbit-leaf', 0.36],
  ['elf-juggle', 0.433],
  ['elf-mail', 0.399],
  ['elf-gifts', 0.52],
  ['penguin-bells', 0.26],
  ['penguin-race', 0.31],
  ['penguin-avalanche', 0.3],
  ['fox-star', 0.48],
  ['fox-hide', 0.38],
  ['fox-lantern', 0.275],
  ['keeper-window', 0.4],
  ['keeper-hello', 0.42],
  ['keeper-tea', 0.44],
  ['santa-gift', 0.82, 'box'],
  ['airmail-letter', 0.831, 'envelope'],
]
const flights = [
  ['georgy-toast', 0.39],
  ['georgy-look', 0.43],
  ['georgy-nod', 0.37],
  ['santa-gift', 0.3],
  ['santa-star', 0.29],
  ['santa-bells', 0.27],
  ['flamingo-glide', 0.27],
  ['flamingo-dive', 0.385],
  ['flamingo-santa', 0.335],
  ['airmail-letter', 0.31],
  ['airmail-loop', 0.33],
  ['wind-gust', 0.28],
]
assert.deepEqual(
  new Set([...ground, ...flights].map(([id]) => id)),
  new Set(scenes.map((s) => s.id)),
  'Add a sample for every new act',
)

function fixture(store) {
  const { id, token } = store.login().result
  store.reward(id, 2860)
  for (let i = 0; i < 32; i++) {
    if (i >= 3) store.act(id, { type: 'buy', key: 'food' })
    store.act(id, { type: 'feed' })
  }
  const originalMe = store.me
  store.me = (...args) => {
    const tree = { ...originalMe(...args), species: 'fir', seed: 7, crown: 'pagoda', color: 'green' }
    for (const item of tree.items) {
      if (item.x === null) continue
      const { x, y } = branchPoint(tree, item, { x: item.x < 0.5 ? 0.163 : 0.837, y: 0.77 })
      Object.assign(item, { x, y })
    }
    return tree
  }
  for (const x of [0.17, 0.83]) {
    const item = store.act(id, { type: 'buy', key: 'toy1' }).result
    store.act(id, { type: 'place', id: item.id, x, y: 0.77, shape: 'round' })
  }
  return { id, token }
}

async function sample({ scene, side, fraction, prop, recover }) {
  const layer = document.querySelector('.parade')
  const view = document.querySelector('.view')
  const { runScene } = await import(
    document.querySelector('#show-stage').content.querySelector('link').href
  )
  const game = document.querySelector('.game')
  const bed = game.snowBed
  const ctl = new AbortController()
  let total = scene.duration,
    task,
    next,
    ready = false
  // A single cast schedules its first draw immediately after reporting its duration.
  // Capture that callback only. Other rAF consumers continue using the browser's clock.
  const raf = window.requestAnimationFrame
  let timeout
  try {
    await new Promise((ok, fail) => {
      timeout = setTimeout(() => fail(Error('Stage failed to start ' + scene.id)), 15000)
      task = runScene(layer, view, scene, side, ctl.signal, undefined, performance.now(), {
        onReady() {
          ready = true
        },
        keepAlive(duration) {
          if (!ready) return
          total = duration
          window.requestAnimationFrame = (fn) => {
            window.requestAnimationFrame = raf
            next = fn
            ok()
            return 0
          }
        },
      })
      task.then(() => fail(Error('Missing first frame for ' + scene.id)), fail)
    })
  } finally {
    clearTimeout(timeout)
    window.requestAnimationFrame = raf
  }
  window.stopReview = async () => {
    ctl.abort()
    await task
  }
  let ms = total * fraction
  const zero = performance.now() - ms
  function paint(t) {
    window.requestAnimationFrame = (fn) => (fn === next ? 0 : raf.call(window, fn))
    try {
      next(zero + t)
    } finally {
      window.requestAnimationFrame = raf
    }
  }
  // In the deterministic sampler the full walk can be only one JS task.
  // Let the initial optional mesh arrive as it would during the approach.
  if (prop || (scene.kind === '2d' && !scene.id.startsWith('santa-') && scene.actor !== 'wind'))
    await bed.warm()
  paint(0)
  for (let t = Math.max(ms - 640, 120); t < ms - 35; t += 44) paint(t)
  paint(ms)
  const visible = (el) =>
    !el.hidden && el.getBoundingClientRect().width > 0 && Number(getComputedStyle(el).opacity) > 0.08
  const supports = () => [...layer.querySelectorAll('.snow-rim')].filter(visible)
  // Natural stride length depends on the bank width. Locate the next grounded pose.
  const target =
    prop ||
    { 'rabbit-hurdles': 'bunny', 'cat-ambush': 'kitten', 'cat-paw': fraction > 0.6 ? 'kitten' : null }[
      scene.id
    ]
  if (target) {
    const until = Math.min(total * 0.895, ms + 1400)
    while (ms < until && !supports().some((el) => el.dataset.support === target)) {
      ms += 24
      paint(ms)
    }
  }
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  if (recover) {
    const powder = game.querySelector('.snow-bed canvas')
    const lose = powder.getContext('webgl2').getExtension('WEBGL_lose_context')
    if (!lose) throw Error('Missing context loss simulation')
    async function change(name, method) {
      const event = new Promise((ok) => powder.addEventListener(name, ok, { once: true }))
      lose[method]()
      await event
      await new Promise((ok) => requestAnimationFrame(ok))
      ms += 36
      paint(ms)
    }
    await change('webglcontextlost', 'loseContext')
    if (
      !powder.parentElement.hidden ||
      ![...layer.querySelectorAll('.snow-print,.snow-spray')].some(visible)
    )
      throw Error('A lost pressure layer should yield to the same landing in 2D')
    await change('webglcontextrestored', 'restoreContext')
    if (
      powder.parentElement.hidden ||
      !bed.impressions ||
      layer.querySelector('.snow-print:not([hidden]),.snow-spray:not([hidden])')
    )
      throw Error('Failed to restore the contact layer')
  }
  const rims = supports()
  if (layer.dataset.scene !== scene.id) throw Error('Act terminated before capture: ' + scene.id)
  if (!document.querySelector('.game')?.valleyVisible)
    throw Error('Lost live valley while capturing ' + scene.id)
  const anchor = rims.find((el) => el.dataset.support === prop)
  const actors = [...layer.querySelectorAll('[data-actor],canvas[data-model]')].filter(visible)
  if (!prop && scene.actor !== 'wind' && !actors.length) throw Error('Missing actors in ' + scene.id)
  if (target && !rims.some((el) => el.dataset.support === target))
    throw Error('Missing touchdown for ' + target + ' in ' + scene.id)
  const boxes = actors.map((el) => (el.closest('.sprite-track') || el).getBoundingClientRect())
  if (!boxes.length) boxes.push(view.getBoundingClientRect())
  const left = Math.min(...boxes.map((b) => b.left)),
    right = Math.max(...boxes.map((b) => b.right))
  const top = Math.min(...boxes.map((b) => b.top)),
    bottom = Math.max(...boxes.map((b) => b.bottom))
  const box = anchor?.getBoundingClientRect() || { left, top, width: right - left, height: bottom - top }
  const cx = box.left + box.width * 0.5
  const cy = anchor ? box.top - 0.7 * box.width : box.top + box.height * 0.55
  const span = Math.max(
    100,
    box.width * (anchor ? 5.4 : actors.length > 1 ? 1.19 : 1.55),
    box.height * 1.9,
  )
  const width = Math.round(Math.min(innerWidth, innerHeight * 1.25, span))
  const height = Math.round(width * 0.8)
  const clip = {
    width,
    height,
    x: Math.round(Math.min(innerWidth - width, Math.max(0, cx - width / 2))),
    y: Math.round(Math.min(innerHeight - height, Math.max(0, cy - height / 2))),
  }
  return {
    id: scene.id,
    side: layer.dataset.side || side,
    fraction: +(ms / total).toFixed(4),
    prop,
    clip,
    model: layer.querySelector('canvas[data-model]')?.dataset.model,
    actors: actors.map((el) => el.dataset.model || el.dataset.actor),
    bed: !!bed?.impressions && !!game.querySelector('.snow-bed:not([hidden])'),
    relief: bed?.impressions,
    spray: bed?.grains,
    fallback: [...layer.querySelectorAll('.snow-print,.snow-spray')].some(visible),
    rims: rims.map((el) => el.dataset.support),
    cx: Math.round(cx),
    cy: Math.round(cy),
    width: Math.round(box.width),
  }
}

const started = performance.now()
const errors = []
const browser = await launchGraphics({
  args: ['--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
})
const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
try {
  await mkdir(dir, { recursive: true })
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  const { id, token } = fixture(app.store)
  const manifest = {}
  for (const [name, rows, minute, phone] of [
    ['ground', ground, 720, false],
    ['flights', flights, 0, false],
    ['night', ground, 0, false],
    ['phone', [...ground, ...flights], 720, true],
  ]) {
    const viewport = phone ? { width: 390, height: 844 } : { width: 1400, height: 840 }
    const page = await browser.newPage({
      viewport,
      isMobile: phone,
      hasTouch: phone,
      deviceScaleFactor: phone ? 2 : 1,
      reducedMotion: 'no-preference',
      serviceWorkers: 'block',
    })
    page.setDefaultTimeout(15000)
    page.on('pageerror', (err) => errors.push(name + ' ' + err.message))
    page.on('console', (msg) => {
      if (
        /shader error|invalid_operation|snow contacts use the fallback|webgl: .*error/i.test(msg.text())
      )
        errors.push(msg.text().slice(-600))
    })
    await page.context().addCookies([{ url, name: 'wlgtree', value: token }])
    await page.addInitScript(
      ({ id, minute }) => {
        localStorage.setItem('lang', 'ru')
        localStorage.setItem('guide-' + id, '1')
        localStorage.setItem('motion', 'on')
        localStorage.setItem('paradeMode', 'off')
        localStorage.setItem('valley-time', 'manual:' + minute)
        localStorage.setItem('valley-weather', 'snow')
      },
      { id, minute },
    )
    await page.route('**/*', (r) =>
      new URL(r.request().url()).origin === url ? r.continue() : r.abort(),
    )
    await page.goto(url)
    await page.locator('.view .winter-fir[data-presents=solid]').waitFor()
    await page
      .locator('canvas.valley[data-ready][data-weather="snow"][data-minute="' + minute + '"]')
      .waitFor()
    await page.waitForFunction(() => !!document.querySelector('.game')?.valleyVisible)
    await page.waitForTimeout(900)
    await page.mouse.move(viewport.width * 0.5, viewport.height * 0.5)
    await page.mouse.wheel(0, -50)
    await page.waitForTimeout(550)
    const [zoom, stageZoom] = await page.evaluate(() =>
      ['.village', '.parade'].map(
        (selector) => new DOMMatrix(getComputedStyle(document.querySelector(selector)).transform).a,
      ),
    )
    assert(zoom > 1.05, 'Expected a zoomed scene, got ' + zoom)
    assert(
      Math.abs(zoom - stageZoom) < 0.002,
      'Stage and background scales differ: ' + stageZoom + ' vs ' + zoom,
    )
    const tiles = []
    manifest[name] = { minute, viewport, zoom, frames: [] }
    for (const [index, [key, fraction, prop]] of rows.entries()) {
      const scene = scenes.find((s) => s.id === key)
      const side = (index + Number(minute === 0)) % 2 ? 'left' : 'right'
      const report = await page.evaluate(sample, {
        scene,
        fraction: phone && key === 'cat-chase' ? 0.76 : fraction,
        prop,
        side,
      })
      const label = name + ' ' + key + ' @ ' + report.fraction
      const support =
        prop ||
        {
          cat: key === 'cat-paw' && fraction === 0.52 ? null : key === 'cat-chase' ? 'ball' : 'kitten',
          rabbit: 'bunny',
          keeper: 'model',
          fox: 'hero',
          elf: 'hero',
          penguin: 'skater',
        }[scene.actor]
      if (support && !report.rims.some((key) => key === support || key.startsWith(support + '-')))
        errors.push(label + ' missing contact for ' + support)
      if (support && !report.bed) errors.push(label + ' missing 3D snow contacts')
      if (report.fallback || (report.bed && !report.relief)) errors.push(label + ' invalid projection')
      if (!prop && flights.includes(rows[index]) && report.bed) errors.push(label + ' spurious print')
      if (report.cx < 0 || report.cx >= viewport.width || report.cy < 0 || report.cy >= viewport.height)
        errors.push(label + ' centre outside viewport')
      if (!prop && scene.kind === '3d' && !report.model) console.warn(label, 'used sprite fallback')
      const pixels = await page.screenshot({ clip: report.clip, timeout: 7000 })
      await page.evaluate(async () => {
        await window.stopReview()
        if (document.querySelector('.game').snowBed.impressions)
          throw Error('Stranded snow after closing scene')
      })
      tiles.push(await sharp(pixels).resize(270, 216).png().toBuffer())
      manifest[name].frames.push(report)
    }
    if (name === 'ground') {
      const scene = scenes.find((s) => s.id === 'cat-ambush')
      await page.evaluate(sample, { scene, fraction: 0.64, side: 'left', recover: true })
      await page.evaluate(() => window.stopReview())
      assert.equal(await page.locator('.snow-bed').count(), 1)
      console.log('Snow context fallback and recovery OK')
    }
    if (name !== 'flights') {
      assert(
        manifest[name].frames.some((report) => report.spray >= 5),
        'Missing airborne snow grains',
      )
      assert(
        manifest[name].frames.some((report) => report.relief >= 6),
        'Missing furrows',
      )
    }
    await page.close()
    await sharp(tiles, { join: { across: 4, shim: 2 } })
      .png()
      .toFile(dir + '/' + name + '.png')
    await writeFile(dir + '/manifest.json', JSON.stringify(manifest, null, 2))
    console.log(name, tiles.length, 'frames', zoom.toFixed(2) + 'x')
  }
  console.log(
    'Reviewed',
    scenes.length,
    'acts in',
    ((performance.now() - started) / 1000).toFixed(1) + 's',
    dir,
  )
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await app.close()
}
