// Run against dist with node scripts/winter-company.mjs. Use an isolated
// tree and real controls. --fallback denies WebGL only on the visitor
// canvas. --both-sides repeats each cast from the opposite entrance.
// --growth follows a shared tree fed by another socket during each act.
// --rush goes from zero to five gifts while a gentle zoom is held.
// --mutation follows a second session of the same player on their own tree.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { scenes } from '../src/parade/catalog.js'
import { launchGraphics } from './graphics-browser.mjs'
import { growWorld } from './winter-growth.mjs'
import { pinchTree } from './camera-gestures.mjs'

const mutation = process.argv.includes('--mutation')
const rush = !mutation && process.argv.includes('--rush')
const growth = mutation || rush || process.argv.includes('--growth')
const fallback = process.argv.includes('--fallback')
const bothSides = process.argv.includes('--both-sides')
const shows = [
  { mobile: false, filter: 'keeper', cast: ['keeper-hello', 'santa-bells'] },
  { mobile: false, filter: '', cast: ['santa-bells', 'rabbit-hurdles', 'wind-gust'] },
  { mobile: true, filter: 'cat', cast: ['cat-chase', 'airmail-loop'] },
  { mobile: true, filter: 'elf', cast: ['elf-juggle', 'flamingo-glide', 'wind-gust'] },
]
const rushShow = { mobile: false, filter: 'fox', cast: ['fox-hide', 'santa-star', 'wind-gust'] }
if (growth && !mutation && !rush)
  shows.push({ mobile: true, filter: 'penguin', cast: ['penguin-bells', 'airmail-loop', 'wind-gust'] })

// Measure the two independent acts, not overlaps between props from the
// same act (a juggler's hands and his baubles are supposed to meet).
function observe({ cast, sky, ground, growth, mutation }) {
  const stage = document.querySelector('.parade')
  const view = document.querySelector('.view')
  const village = document.querySelector('.game > .village')
  const horn = document.querySelector('.gramophone-body')
  const plant = view.querySelector('.plant')
  const history = new Map()
  const actors = new Map([...stage.querySelectorAll('[data-act]')].map((el) => [el.dataset.act, el]))
  const model = stage.querySelector('canvas[data-model]')
  const guest = cast.find((s) => s.kind === '3d')
  const poses = new Set()
  const started = performance.now()
  const errors = new Set()
  const stats = {
    side: stage.dataset.side,
    frames: 0,
    together: 0,
    zoom: 0,
    contacts: 0,
    gap: Infinity,
    underpass: 0,
    keeperHeight: 0,
    horn: 0,
    gifts: 0,
    hornMs: 0,
    giftsMs: 0,
    peak: {},
    sizes: {},
    counts: [],
    growing: 0,
    finished: false,
  }
  // Sample only the source alpha, at a small fixed resolution. Keep the two
  // ends of each occupied row. Static frames are analysed once per source.
  const n = 96
  const probe = new OffscreenCanvas(n, n).getContext('2d', { willReadFrequently: true })
  const cache = new Map()
  let lastModel,
    sampled = -Infinity
  function contour(el, time) {
    const live = el === model
    if (live && time - sampled < 80) return lastModel
    if (!live && !(el.complete && el.naturalWidth)) return
    // Keeper and flamingo frames are trimmed, centred cells. Inspect
    // only the CSS object-position window, never the entire atlas.
    const cell = !live && el.style.objectPosition
    const key = !live && el.src + '#' + cell
    if (!live && guest && el.dataset.actor === guest.actor) poses.add(key)
    if (!live && cache.has(key)) return cache.get(key)
    probe.clearRect(0, 0, n, n)
    if (cell) {
      const [x, y] = cell.split(' ').map((value) => -parseFloat(value))
      const w = el.offsetWidth,
        h = el.offsetHeight
      if (
        getComputedStyle(el).objectFit !== 'none' ||
        !(
          x >= 0 &&
          y >= 0 &&
          x + w <= el.naturalWidth &&
          y + h <= el.naturalHeight &&
          x % w === 0 &&
          y % h === 0
        )
      ) {
        errors.add('invalid sheet cell ' + cell)
        return
      }
      probe.drawImage(el, x, y, w, h, 0, 0, n, n)
    } else probe.drawImage(el, 0, 0, n, n)
    const alpha = probe.getImageData(0, 0, n, n).data
    const edges = []
    for (let y = 0; y < n; y++) {
      let left = 0,
        right = n - 1
      const start = y * n * 4 + 3
      while (left < n && alpha[start + 4 * left] < 96) left++
      if (left === n) continue
      while (right > left && alpha[start + 4 * right] < 96) right--
      edges.push([left / n - 0.5, (right + 1) / n - 0.5, (y + 0.5) / n - 0.5])
    }
    if (!live) cache.set(key, edges)
    else if (edges.length) {
      sampled = time
      lastModel = edges
    }
    // A 30 Hz GL canvas may have been cleared between two 60 Hz samples.
    return live ? lastModel : edges
  }
  // The carrier is in unzoomed panorama pixels. A spinning sprite's
  // bounding box changes with every pose, but its local scale must not.
  function sampleMotion(actor, matrix, time) {
    const size = 210 * Math.hypot(matrix.a, matrix.b)
    const previous = history.get(actor)
    if (previous) {
      const dt = Math.max(0, time - previous.time)
      const delta = Math.abs(size - previous.size)
      // The two flyers change depth at 30 Hz. In the 60 Hz slalom the
      // skater also weaves between the front and back rows of bells.
      // Bound the change per step as well as total drift from entry.
      let excess = Math.abs(size - previous.initial)
      if (actor === 'airmail' || actor === 'flamingo') excess = delta - size * (dt + 34) * 0.00017
      if (actor === 'penguin') {
        excess = Math.max(excess - previous.initial * 0.085, delta - size * (dt + 17) * 0.00037)
      }
      stats.sizes[actor] = Math.max(stats.sizes[actor] ?? 0, excess)
      if (excess > 0.5) errors.add('scale jump ' + actor)
      const step = Math.hypot(matrix.e - previous.x, matrix.f - previous.y)
      if (step > size * 0.38 + innerWidth * (dt + 34) * 0.0015) errors.add('route jump ' + actor)
    }
    history.set(actor, { time, size, initial: previous?.initial ?? size, x: matrix.e, y: matrix.f })
  }
  function bounds(el, field, time) {
    const track = el === model ? el : el.parentElement
    if (el.hidden || Number(track.style.opacity) < 0.05) return
    const rows = contour(el, time)
    if (!rows?.length) return
    const rect = el.getBoundingClientRect()
    const cx = rect.x + rect.width / 2,
      cy = rect.y + rect.height / 2
    const matrix = new DOMMatrixReadOnly(getComputedStyle(track).transform)
    const actor = el.dataset.actor || el.dataset.model
    if (growth && (actor === ground.actor || actor === sky.actor)) sampleMotion(actor, matrix, time)
    const k = field.width / innerWidth
    const ratio =
      el === model
        ? 1
        : el.style.objectPosition
          ? el.offsetWidth / el.offsetHeight
          : el.naturalWidth / el.naturalHeight
    const width = Math.min(el.offsetWidth, el.offsetHeight * ratio) * k
    const height = width / ratio
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity
    for (const [a, b, y] of rows) {
      for (const x of [a, b]) {
        const px = cx + matrix.a * x * width + matrix.c * y * height
        const py = cy + matrix.b * x * width + matrix.d * y * height
        left = Math.min(left, px)
        right = Math.max(right, px)
        top = Math.min(top, py)
        bottom = Math.max(bottom, py)
      }
    }
    if (right > 0 && left < innerWidth && bottom > 0 && top < innerHeight)
      return { left, top, right, bottom, actor }
  }
  function boxes(scene, field, time) {
    const sources = [
      ...actors
        .get(scene.id)
        .querySelectorAll('.sprite-track > img:not([hidden]), .snowman:not([hidden]) > img:first-child'),
    ]
    if (scene.kind === '3d' && model) {
      if (model.dataset.model !== scene.actor) errors.add('lost live model')
      sources.push(model)
    }
    return sources.map((el) => bounds(el, field, time)).filter(Boolean)
  }
  function gap(a, b) {
    return Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom)
  }
  function overlap(a, b, clip) {
    return Math.max(
      0,
      Math.min(
        Math.min(a.right, b.right, clip.right) - Math.max(a.left, b.left, clip.left),
        Math.min(a.bottom, b.bottom, clip.bottom) - Math.max(a.top, b.top, clip.top),
      ),
    )
  }
  let previous = started
  function frame(time) {
    const elapsed = time - started
    const dt = Math.max(0, time - previous)
    previous = time
    for (const scene of cast) {
      if (!actors.get(scene.id)?.isConnected && elapsed < scene.duration - 550)
        errors.add('early exit ' + scene.id)
    }
    // When the flight ends first, the walker can still cross the horn
    // on the way out. Don't stop sampling at the end of the shorter act.
    if (!actors.get(sky.id)?.isConnected && !actors.get(ground.id)?.isConnected) {
      stats.finished = true
      return
    }
    if (stage.dataset.scene !== cast[0].id || stage.dataset.side !== stats.side) errors.add('restarted')
    const field = village.getBoundingClientRect()
    const layer = stage.getBoundingClientRect()
    if (['x', 'y', 'width', 'height'].some((k) => Math.abs(field[k] - layer[k]) > 0.1))
      errors.add('camera')
    if (stage.hasAttribute('data-front') || Number(getComputedStyle(stage).zIndex) >= 0)
      errors.add('in front of gifts')
    const air = actors.get(sky.id)?.isConnected ? boxes(sky, field, time) : [],
      snow = actors.get(ground.id)?.isConnected ? boxes(ground, field, time) : []
    stats.frames++
    stats.elapsed = elapsed
    if (air.some((b) => b.actor === sky.actor) && snow.some((b) => b.actor === ground.actor)) {
      stats.together++
      if (view.hasAttribute('data-detail')) stats.zoom++
    }
    for (const a of air) for (const b of snow) stats.gap = Math.min(stats.gap, gap(a, b))
    const cabinet = horn.getBoundingClientRect()
    const frameBox = view.getBoundingClientRect()
    // Report the worst obstruction, its timing and the object responsible.
    // Growth replaces the meshes and inserts new gift controls mid-act.
    const parcels = Array.from(view.querySelectorAll('button[data-present]'), (el) =>
      el.getBoundingClientRect(),
    )
    if (growth) {
      if (view.dataset.view !== (mutation ? 'my' : 'world')) errors.add('switched tree')
      if (
        plant.hasAttribute('data-growing') ||
        (mutation &&
          !view.hasAttribute('data-detail') &&
          plant.getAnimations().some((a) => a instanceof CSSTransition))
      )
        stats.growing++
      if (parcels.length !== stats.counts.at(-1)) stats.counts.push(parcels.length)
    }
    function record(key, amount, b, parcel) {
      if (amount <= stats[key]) return
      stats[key] = amount
      stats.peak[key] = [
        b.actor ?? 'prop',
        parcel,
        Math.round(elapsed) + 'ms',
        view.dataset.page ?? 'fit',
      ].join('/')
    }
    let brass = false,
      gift = false
    const behind = stage.hasAttribute('data-behind')
    if (behind && Number(getComputedStyle(stage).zIndex) >= Number(getComputedStyle(horn).zIndex))
      errors.add('back path drawn in front of horn')
    for (const b of [...snow, ...air]) {
      const amount = overlap(b, cabinet, { left: 0, top: 0, right: innerWidth, bottom: innerHeight })
      if (amount > 0 && behind && snow.includes(b)) {
        // Only a walker on the more distant path may pass behind the cabinet.
        // Its feet must be higher than the base, even at full zoom.
        const sole = cabinet.bottom - cabinet.height * 0.069
        if (b.bottom > sole + 1) errors.add('walked through cabinet base')
        stats.underpass++
      } else {
        record('horn', amount, b, 'horn')
        if (amount > 0) brass = true
      }
      if (b.actor === 'keeper' && !amount && !view.hasAttribute('data-detail')) {
        const height = Math.min(innerHeight, b.bottom) - Math.max(0, b.top)
        stats.keeperHeight = Math.max(stats.keeperHeight, (height * innerWidth) / field.width)
      }
      parcels.forEach((box, i) => {
        const depth = overlap(b, box, frameBox)
        record('gifts', depth, b, i)
        if (depth > 0) gift = true
      })
    }
    if (brass) stats.hornMs += dt
    if (gift) stats.giftsMs += dt
    if (actors.get(ground.id)?.isConnected)
      for (const rim of actors.get(ground.id).querySelectorAll('.snow-rim:not([hidden])')) {
        const foot = actors
          .get(ground.id)
          .querySelector('.snow-contact[data-support="' + rim.dataset.support + '"]:not([hidden])')
        if (!foot) {
          errors.add('unsupported snow')
          continue
        }
        const a = foot.getBoundingClientRect(),
          b = rim.getBoundingClientRect()
        if (
          Math.abs(a.x + a.width / 2 - b.x - b.width / 2) > 1 ||
          Math.abs(a.y + a.height / 2 - b.y - b.height / 2) > b.height + 1
        )
          errors.add('detached contact ' + rim.dataset.support)
        stats.contacts++
      }
    requestAnimationFrame(frame)
  }
  window.company = {
    stats,
    summary() {
      if (guest && !model && poses.size < 2) errors.add('frozen fallback')
      return { ...stats, errors: [...errors] }
    },
  }
  requestAnimationFrame(frame)
}

async function camera(page, mobile) {
  const view = page.locator('.view')
  const tree = view.locator('.plant')
  const box = await view.boundingBox()
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2
  // At maximum magnification the two guests can be on opposite sides
  // of the viewport. Exercise a gentle zoom while both are still visible.
  if (!mobile) await page.mouse.move(x, y)
  if (mobile) await pinchTree(page, true, [48, 50, 53])
  else await page.mouse.wheel(0, -45)
  await page.waitForFunction(() => window.company.stats.zoom >= 5, null, { timeout: 3500 })
  if (mobile) await pinchTree(page)
  else {
    if (!rush) for (let i = 0; i < 2; i++) await page.mouse.wheel(0, -240)
    await expect(view).toHaveAttribute('data-detail')
    await expect(view).not.toHaveAttribute('data-camera')
    if (rush) return
  }
  await view.press('PageDown')
  await expect(view).toHaveAttribute('data-page', '0')
  const before = await tree.boundingBox()
  if (mobile) {
    await view.press('ArrowRight')
    await expect.poll(async () => (await tree.boundingBox()).x).toBeLessThan(before.x - 5)
    await view.press('ArrowLeft')
  } else {
    await page.mouse.down()
    await page.mouse.move(x, y + 72, { steps: 8 })
    await page.mouse.up()
    await expect.poll(async () => (await tree.boundingBox()).y).toBeGreaterThan(before.y + 5)
  }
  await view.press('PageUp')
  await expect(view).toHaveAttribute('data-page', '1')
  await view.press('PageDown')
  // The shared field commits keyboard moves on the next animation frame.
  // Measure growth only after that final motion has actually landed.
  await expect(view).toHaveAttribute('data-page', '0')
}

const browser = await launchGraphics({ args: ['--mute-audio'] })
const problems = []
const runs = rush
  ? [[rushShow]]
  : growth
    ? shows.filter(({ filter }) => !mutation || filter === 'cat' || filter === '').map((show) => [show])
    : [false, true].map((mobile) => shows.filter((s) => s.mobile === mobile))
async function run(queue) {
  const { mobile } = queue[0]
  const clients = []
  const app = createGameServer({
    dbPath: ':memory:',
    extras: [],
    twitch: () => false,
    percent: growth ? () => 0 : undefined,
  })
  try {
    app.server.listen(0, '127.0.0.1')
    await once(app.server, 'listening')
    const url = 'http://127.0.0.1:' + app.server.address().port
    const { id, token } = app.store.login().result
    const world = growth
      ? await growWorld(app.store, url, clients, queue[0].filter, mutation ? { id, token } : undefined)
      : null
    if (!world) {
      app.store.reward(id, 10000)
      for (let height = 110; height < 880; height += 10) {
        app.store.act(id, { type: 'buy', key: 'food' })
        app.store.act(id, { type: 'feed' })
      }
    }
    const viewport = mobile ? { width: 390, height: 844 } : { width: 1366, height: 768 }
    const page = await browser.newPage({
      viewport,
      isMobile: mobile,
      hasTouch: mobile,
      reducedMotion: 'no-preference',
    })
    page.on('pageerror', (e) => problems.push(e.message))
    await page.context().addCookies([{ url, name: 'wlgtree', value: token }])
    await page.route('**/*', (r) =>
      new URL(r.request().url()).origin === url ? r.continue() : r.abort(),
    )
    await page.addInitScript(() => {
      localStorage.setItem('paradeMode', 'off')
      localStorage.setItem('motion', 'on')
      window.gusts = []
      addEventListener('weloveyolki:wind', (e) => window.gusts.push(e.detail.active))
    })
    await page.goto(url)
    const q = (s) => page.locator(s)
    const stage = q('.parade')
    await q('.view .winter-fir[data-presents=solid]').waitFor()
    if (world) {
      if (!mutation) await q('.tree-tabs button').last().click()
      await world.check(page, world.start)
    } else await expect(q('.view button[data-present]')).toHaveCount(5)
    await expect(q('.gramophone-body')).toBeVisible()
    if (fallback)
      await stage.locator('canvas').evaluate((el) => {
        el.getContext = () => null
      })
    for (const show of queue) {
      const cast = show.cast.map((key) => scenes.find((s) => s.id === key))
      const [lead, guest, wind] = cast
      const [sky, ground] = lead.actor === 'santa' ? [lead, guest] : [guest, lead]
      // The director changes sides after at most three consecutive
      // entrances. Skip repeats through the UI without freezing randomness.
      for (let attempt = 0; ; attempt++) {
        await page.evaluate(() => (window.gusts.length = 0))
        await q('.top .square').click()
        await q('[data-parade]').click()
        await q('.scene-heading select').selectOption(show.filter)
        await q('button[data-scene=' + (wind ? 'trio' : 'duet') + ']').click()
        await expect(stage).toHaveAttribute('data-scene', lead.id, { timeout: 16000 })
        const side = await stage.getAttribute('data-side')
        expect(['left', 'right']).toContain(side)
        if (side !== show.skipSide) {
          if (bothSides && !show.skipSide) {
            const repeat = { ...show, skipSide: side }
            if (world) runs.push([repeat])
            else queue.push(repeat)
          }
          break
        }
        expect(attempt, 'director did not switch entrances').toBeLessThan(3)
        await page.keyboard.press('Escape')
        await expect(stage).toBeHidden()
      }
      await expect(stage).toHaveAttribute('data-companion', show.cast.slice(1).join(' '))
      await expect(stage.locator('[data-act]')).toHaveCount(cast.length)
      if (wind) await expect(stage).toHaveAttribute('data-wind', /left|right/)
      const model = cast.find((s) => s.kind === '3d')
      if (model && fallback) {
        await expect(stage.locator('canvas')).not.toHaveAttribute('data-model')
        const sprite = stage.locator('img[data-actor=' + model.actor + ']')
        await expect(sprite).toHaveAttribute('src', /\/parade\/fallback\//)
        if (model.actor !== 'airmail') {
          await expect(sprite).toHaveCSS('object-fit', 'none')
          await expect.poll(() => sprite.evaluate((el) => el.style.objectPosition)).not.toBe('')
        }
      } else if (model) await expect(stage.locator('canvas')).toHaveAttribute('data-model', model.actor)
      await page.evaluate(observe, { cast, sky, ground, growth, mutation })
      await page.waitForFunction(() => window.company.stats.together >= 5, null, { timeout: 5500 })
      if (world) {
        await world.feed(world.overview)
        await world.check(page, world.overview)
        if (mutation) {
          await q('.view .plant').evaluate(async (el) => {
            await Promise.all(
              el
                .getAnimations()
                .filter((a) => a instanceof CSSTransition)
                .map((a) => a.finished.catch(() => {})),
            )
          })
        } else {
          await page.waitForFunction(() => window.company.stats.growing >= 2, null, { timeout: 2500 })
          await page.waitForFunction(
            () => !document.querySelector('.view .plant').hasAttribute('data-growing'),
          )
        }
      }
      await camera(page, mobile)
      if (world) {
        // A feed used to move the panorama even with the lens held
        // still. Test the screen position as well as actor-local motion.
        const village = q('.game > .village')
        const beforeFeed = await village.boundingBox()
        const beforeHorn = await q('.gramophone-body').boundingBox()
        const porcelain = q('.figure-field [data-figure]')
        const porcelainBounds = () =>
          porcelain.evaluateAll((nodes) =>
            nodes.map((n) => {
              const { x, y, width, height } = n.getBoundingClientRect()
              return [x, y, width, height]
            }),
          )
        const beforePorcelain = await porcelainBounds()
        if (!mutation) expect(beforePorcelain).toHaveLength(5)
        await world.feed(world.detail)
        await world.check(page, world.detail)
        if (!mutation) {
          await world.share()
          await expect(q('.view .hanging')).toHaveCount(1)
        }
        await expect(q('.view')).toHaveAttribute('data-detail')
        expect(await village.boundingBox()).toEqual(beforeFeed)
        expect(await q('.gramophone-body').boundingBox()).toEqual(beforeHorn)
        expect(await porcelainBounds()).toEqual(beforePorcelain)
        await expect(stage).toHaveAttribute('data-scene', lead.id)
      }
      // Keep the zoom through the crossing under the crown, then follow
      // both departures in overview. Only the wind may end sooner.
      await page.waitForFunction(
        (ms) => window.company.stats.elapsed >= ms || window.company.stats.finished,
        Math.min(sky.duration, ground.duration) * 0.58,
        { timeout: 8500 },
      )
      const plant = q('.view .plant')
      const previous = rush && (await plant.boundingBox()).height
      await q('.view').press('0')
      await expect(q('.view')).not.toHaveAttribute('data-detail')
      if (rush) {
        // The fit has grown past the close-up. Reset must reveal the new
        // height progressively, while both actors keep moving.
        const intermediate = await plant.evaluate(
          (el) => el.hasAttribute('data-growing') && el.getBoundingClientRect().height,
        )
        expect(intermediate).toBeGreaterThanOrEqual(previous - 1)
        await expect(plant).not.toHaveAttribute('data-growing')
        expect((await plant.boundingBox()).height).toBeGreaterThan(intermediate + 10)
      }
      await page.waitForFunction(() => window.company.stats.finished, null, {
        timeout: ground.actor === 'keeper' ? 35000 : 16000,
      })
      const r = await page.evaluate(() => window.company.summary())
      if (world) {
        const gained = r.counts.at(-1) - r.counts[0]
        if (gained !== (world.rush ? 5 : 1) || r.counts.some((n, i) => i > 0 && n <= r.counts[i - 1]))
          r.errors.push('gift transition')
        if (Object.keys(r.sizes).length !== 2) r.errors.push('missing actor size')
        console.log(
          mutation ? 'Personal' : rush ? 'World rush' : 'World',
          world.start,
          world.overview,
          world.detail,
          'cm, gifts',
          r.counts,
          'growth frames',
          r.growing,
          'max scale excess px',
          Math.max(...Object.values(r.sizes)).toFixed(3),
        )
      }
      console.log(
        viewport.width,
        show.cast.join('+'),
        r.side,
        model ? (fallback ? 'fallback' : 'WebGL') : '2D',
        r.frames,
        'frames,',
        r.together,
        'together,',
        r.zoom,
        'zoomed,',
        r.contacts,
        'contacts, gap',
        r.gap.toFixed(1),
        'px, horn',
        r.horn.toFixed(1),
        'px /',
        Math.round(r.hornMs),
        'ms, gift',
        r.gifts.toFixed(1),
        'px /',
        Math.round(r.giftsMs),
        'ms',
        r.underpass,
        'frames behind cabinet,',
        r.keeperHeight.toFixed(1),
        'px keeper,',
        r.peak,
      )
      // Allow one CSS pixel for alpha sampling and subpixel rounding.
      if (
        !Number.isFinite(r.gap) ||
        r.gap <= 0 ||
        r.gifts > 1 ||
        r.horn > 1 ||
        (ground.actor === 'keeper' && r.keeperHeight < 150) ||
        !r.contacts ||
        r.zoom < 4 ||
        r.errors.length
      )
        problems.push([show.cast, r])
      expect(await page.evaluate(() => window.gusts)).toEqual(wind ? [true, false] : [])
      await page.keyboard.press('Escape')
      await expect(stage).toBeHidden()
      await expect(stage.locator('[data-act]')).toHaveCount(0)
    }
    await page.close()
  } finally {
    for (const client of clients) client.disconnect()
    await app.close()
  }
}
try {
  for (const queue of runs) await run(queue)
  expect(problems).toEqual([])
} finally {
  await browser.close()
}
