// Run against dist with node scripts/winter-camera.mjs. Add --full to
// follow both playlists to the end and move the camera again mid-act.
// --compact alternates a small phone between orientations during each act.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { figureIds, gnomeColors, gnomeIds } from '../shared/figurines.mjs'
import { scenes } from '../src/parade/catalog.js'
import { pinchTree } from './camera-gestures.mjs'
import { launchGraphics } from './graphics-browser.mjs'

// Record screen geometry, not game state. Undo only the measured panorama
// transform to distinguish a camera move from a jump in the actor's route.
function watch({ id, actor, kind, full }) {
  const stage = document.querySelector('.parade')
  const cast = stage.querySelector('[data-act]')
  const sky = document.querySelector('.game > .village')
  const view = document.querySelector('.view')
  const valley = sky.querySelector('canvas.valley')
  const horn = document.querySelector('.gramophone-body')
  const lanterns = document.querySelectorAll('.clearing-post')
  const fixed = document.querySelectorAll(
    '.clearing-post .snow-rim,.gramophone-bank,.gramophone-snow .snow-rim',
  )
  const wind = actor === 'wind'
  const side = stage.dataset.side
  const figurines = Array.from(document.querySelectorAll('.figure-field [data-figure]'))
  const placed = new Map()
  const portrait = matchMedia('(max-aspect-ratio: 2/3)').matches
  const selector = kind === '3d' ? 'canvas[data-model=' + actor + ']' : 'img[data-actor=' + actor + ']'
  const marks = new Map()
  const problems = new Set()
  const result = { frames: 0, moving: 0, contacts: 0, marks: 0, drift: 0, jump: 0, visible: 0, side }
  const started = performance.now()
  let raf, previous, priorField, base
  function frame(time) {
    if (stage.dataset.scene !== id || stage.dataset.side !== side || !cast.isConnected) {
      if (full && !stage.dataset.scene) result.duration = time - started
      else problems.add('scene stopped or replaced')
      return
    }
    const field = sky.getBoundingClientRect()
    const box = stage.getBoundingClientRect()
    const scale = field.width / innerWidth
    const style = getComputedStyle(stage)
    const village = getComputedStyle(sky)
    const moved = priorField && ['width', 'x', 'y'].some((k) => Math.abs(priorField[k] - field[k]) > 0.1)
    priorField = field
    result.frames++
    if (moved) result.moving++
    if (['width', 'height', 'x', 'y'].some((k) => Math.abs(box[k] - field[k]) > 0.1))
      problems.add('stage detached from village')
    const live = valley.hasAttribute('data-ready')
    if (
      style.visibility !== 'visible' ||
      (live
        ? getComputedStyle(valley).opacity !== '1' || !valley.width || !valley.height
        : village.backgroundImage === 'none')
    )
      problems.add('hidden scene')
    if (live) {
      const cutout = sky.parentElement.style.getPropertyValue('--valley-cutout')
      if (
        cutout
          ? !style.maskImage.includes('blob:') || style.maskSize !== '100% 100%'
          : style.maskImage !== 'none'
      )
        problems.add('foreground geometry')
    } else if (
      portrait
        ? style.maskImage !== 'none'
        : !style.maskImage.includes('/parade/clearing.webp') ||
          style.maskSize !== village.backgroundSize ||
          style.maskPosition !== village.backgroundPosition
    )
      problems.add('bush mask')
    const center = (el) => {
      const r = el.getBoundingClientRect()
      return {
        x: (r.x + r.width / 2 - field.x) / scale,
        y: (r.y + r.height / 2 - field.y) / scale,
        w: r.width / scale,
      }
    }
    // The instrument is outside the stage DOM, but the actor's route
    // around its feet must stay fixed in village coordinates.
    const anchor = center(horn)
    base ??= anchor
    if (Math.hypot(anchor.x - base.x, anchor.y - base.y, anchor.w - base.w) > 1)
      problems.add('gramophone detached from village')
    for (const el of figurines) {
      const pin = center(el)
      if (!placed.has(el)) placed.set(el, pin)
      const first = placed.get(el)
      if (!el.isConnected || Math.hypot(pin.x - first.x, pin.y - first.y, pin.w - first.w) > 1.4)
        problems.add('porcelain moved on the snow')
    }
    const actorEl = stage.querySelector(selector)
    if (wind) {
      if (stage.dataset.wind !== side) problems.add('wind stopped')
      else result.visible++
    } else if (actorEl && !actorEl.hidden) {
      const p = center(actorEl)
      if (p.w > 0 && p.x >= 0 && p.x <= innerWidth) result.visible++
      if (previous && previous.el === actorEl) {
        const d = Math.hypot(p.x - previous.x, p.y - previous.y)
        // Allow a 30 Hz pose plus a dropped frame and a fast flight.
        // Compare centres, not the changing bounds of a rotating sprite.
        const dt = (time - previous.time) / 1000
        const excess = (d - innerWidth * (dt + 1 / 30) * 1.5) / Math.max(1, p.w)
        result.jump = Math.max(result.jump, excess)
        if (excess > 0.32) problems.add('actor jump ' + excess.toFixed(2))
      }
      previous = { ...p, time, el: actorEl }
    } else if (previous) problems.add('lost actor')
    const powder = sky.querySelector('.snow-bed:not([hidden]) canvas')
    if (live && powder) {
      const size = powder.getBoundingClientRect()
      if (Math.abs(size.width - field.width) > 0.5 || Math.abs(size.bottom - field.bottom) > 0.5)
        problems.add('detached powder layer')
      // Measure the rendered instances through their cropped projection
      // and the CSS camera. The unprojected hit stays at the same spot.
      for (const { seed, u, v } of sky.parentElement.snowBed.project()) {
        const x = (size.left + size.width * u - field.x) / scale
        const y = (size.top + size.height * v - field.y) / scale
        const last = marks.get(seed)
        if (last && last.frame === result.frames - 1) {
          const drift = Math.hypot(last.x - x, last.y - y)
          result.drift = Math.max(result.drift, drift)
          if (drift > 0.15) problems.add('3D footprint moved')
          if (moved) result.marks++
        }
        marks.set(seed, { x, y, frame: result.frames })
      }
    }
    const tracks = cast.querySelectorAll('.snow-rim:not([hidden]),.snow-print:not([hidden])')
    for (const patch of [...tracks, ...fixed]) {
      const p = center(patch)
      const css = getComputedStyle(patch)
      if (css.backgroundImage !== village.backgroundImage || css.maskImage === 'none')
        problems.add('snow texture')
      // The centre of each snow patch samples the same point of the map.
      function offset(value) {
        const terms = CSSNumericValue.parse(value).toSum('percent', 'px').values
        return Array.from(terms).find((term) => term.unit === 'px')?.value ?? 0
      }
      const error = Math.hypot(
        p.x + offset(css.backgroundPositionX) - innerWidth / 2,
        p.y + offset(css.backgroundPositionY) - innerHeight / 2,
      )
      result.drift = Math.max(result.drift, error)
      if (error > 1) problems.add('misregistered snow')
      if (patch.classList.contains('gramophone-bank')) continue
      if (patch.classList.contains('snow-print')) {
        // A pool slot can be reused for a fresh print. Only follow a
        // fading mark while it belongs to the same landing.
        const last = marks.get(patch)
        const alpha = Number(css.opacity)
        if (last && last.frame === result.frames - 1 && alpha <= last.alpha) {
          const drift = Math.hypot(p.x - last.x, p.y - last.y)
          if (drift > 1) problems.add('sliding footprint')
          if (moved) result.marks++
        }
        marks.set(patch, { ...p, alpha, frame: result.frames })
      } else {
        // All four feet use the same material. Match the contact emitted
        // with this rim, not the first foot in the cabinet.
        const support = patch.previousElementSibling?.matches(
          '.snow-contact[data-support="' + patch.dataset.support + '"]:not([hidden])',
        )
          ? patch.previousElementSibling
          : null
        if (!support) problems.add('missing contact')
        else {
          const at = center(support)
          if (
            Math.abs(at.x - p.x) > 1 ||
            Math.abs(at.y - p.y) > patch.getBoundingClientRect().height / scale + 1
          )
            problems.add('detached contact')
          if (at.y < innerHeight * 0.49 || at.y > innerHeight * 1.03) problems.add('outside snow band')
          if (patch.parentElement === cast && view.hasAttribute('data-detail')) result.contacts++
        }
      }
    }
    for (const lamp of lanterns) {
      const pin = center(lamp)
      if (!placed.has(lamp)) placed.set(lamp, pin)
      const first = placed.get(lamp)
      if (!lamp.isConnected || Math.hypot(pin.x - first.x, pin.y - first.y, pin.w - first.w) > 1)
        problems.add('lantern moved on the snow')
    }
    raf = requestAnimationFrame(frame)
  }
  raf = requestAnimationFrame(frame)
  window.winterProbe = {
    result,
    async finish() {
      // Include the ResizeObserver pass on the way back to overview.
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      cancelAnimationFrame(raf)
      return { ...result, problems: [...problems] }
    },
  }
}

async function exercise(page, touch, session) {
  const view = page.locator('.view')
  const box = await view.boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  if (touch) await pinchTree(page)
  else {
    await page.mouse.move(x, y)
    for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -240)
    await expect(view).toHaveAttribute('data-detail')
    await expect(view).not.toHaveAttribute('data-camera')
  }
  await view.press('PageUp')
  await expect(view).toHaveAttribute('data-page', '1')
  const tree = view.locator('.plant')
  const up = await tree.boundingBox()
  if (touch) {
    await view.press('ArrowRight')
    await expect.poll(async () => (await tree.boundingBox()).x).toBeLessThan(up.x - 3)
    const dispatch = (type, dx = 0, dy = 0) =>
      session.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx, y: y + dy, id: 1 }],
      })
    await dispatch('touchStart')
    await dispatch('touchMove', 30, -25)
    await dispatch('touchMove', 90, -68)
    await dispatch('touchEnd')
  } else {
    await page.mouse.down()
    await page.mouse.move(x, y - 72, { steps: 6 })
    await page.mouse.up()
  }
  await expect.poll(async () => (await tree.boundingBox()).y).toBeLessThan(up.y - 10)
  // A bounding box at the exact moment of reset could hide a dropped frame.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))
  await view.press('PageDown')
  await expect(view).toHaveAttribute('data-page', '0')
  await view.press('0')
  await expect(view).not.toHaveAttribute('data-detail')
  await expect
    .poll(() => page.locator('.village').boundingBox())
    .toEqual({ x: 0, y: 0, ...page.viewportSize() })
}

async function rotate(page, stage) {
  const { width, height } = page.viewportSize()
  const actor = await stage.locator('[data-act]').first().elementHandle()
  await page.setViewportSize({ width: height, height: width })
  await expect
    .poll(() => page.locator('.village').boundingBox())
    .toEqual({ x: 0, y: 0, width: height, height: width })
  // A remount would restart the clip. Wait for ResizeObserver, then
  // check the cast, camera and the actual hit targets after relayout.
  const result = await actor.evaluate(async (el) => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const box = document.querySelector('.parade').getBoundingClientRect()
    const buttons = [...document.querySelectorAll('.parade-remote button')]
    return {
      same: el.isConnected,
      aligned: Math.abs(box.width - innerWidth) < 1 && Math.abs(box.height - innerHeight) < 1,
      controls:
        buttons.length >= 2 &&
        buttons.every((button) => {
          const r = button.getBoundingClientRect()
          return (
            r.left >= 0 &&
            r.top >= 0 &&
            r.right <= innerWidth &&
            r.bottom <= innerHeight &&
            button.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
          )
        }),
    }
  })
  await actor.dispose()
  expect(result).toEqual({ same: true, aligned: true, controls: true })
}

const compact = process.argv.includes('--compact')
const full = process.argv.includes('--full')
const figurines = process.argv.includes('--figurines')
const collection = process.argv.includes('--collection')
const browser = await launchGraphics({ args: ['--mute-audio'] })
const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
const errors = []
try {
  if (figurines) {
    for (let i = 0; i < 55; i++) {
      const { id } = app.store.login().result
      for (let j = 0; j < 3; j++) app.store.act(id, { type: 'feed' })
    }
  }
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  for (const touch of compact ? [true] : [false, true]) {
    const viewport = compact
      ? { width: 320, height: 568 }
      : touch
        ? { width: 390, height: 844 }
        : { width: 1366, height: 768 }
    const page = await browser.newPage({
      viewport,
      isMobile: touch,
      hasTouch: touch,
      reducedMotion: 'no-preference',
    })
    const session = await page.context().newCDPSession(page)
    page.setDefaultTimeout(7500)
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', (r) =>
      new URL(r.request().url()).origin === url ? r.continue() : r.abort(),
    )
    await page.addInitScript(() => {
      localStorage.setItem('paradeMode', 'off')
      localStorage.setItem('motion', 'on')
    })
    if (collection) {
      // The tallest row on the personal clearing sits near the lane below the horn.
      const owner = app.store.login().result
      for (const id of figureIds) {
        const color = gnomeColors[gnomeIds.indexOf(id)]
        app.store.act(owner.id, { type: 'figurine', id, visible: true, ...(color && { color }) })
      }
      app.store.act(owner.id, { type: 'buy', key: 'food' })
      for (let i = 0; i < 4; i++) app.store.act(owner.id, { type: 'feed' })
      await page.context().addCookies([{ name: 'wlgtree', value: owner.token, url }])
    }
    await page.goto(url)
    await page.locator('.view .winter-fir[data-presents=solid]').waitFor()
    await page.waitForFunction(() => document.querySelector('.game')?.valleyVisible != null)
    if (collection) await expect(page.locator('.figure-field button')).toHaveCount(figureIds.length)
    if (figurines) {
      await page.locator('.tree-tabs button').nth(1).click()
      await expect(page.locator('.figure-field button')).toHaveCount(5)
      await expect(page.locator('.present-target')).toHaveCount(5)
    }
    await page.locator('.top .square').click()
    await page.locator('[data-parade]').click()
    await page.locator('button[data-scene=playlist]').click()
    const stage = page.locator('.parade')
    const results = []
    for (const scene of scenes) {
      try {
        await expect(stage).toHaveAttribute('data-scene', scene.id, { timeout: 16000 })
        await page.evaluate(watch, { ...scene, full })
        const start = Date.now()
        // Skip empty approach frames, especially on the keeper's longer walk.
        await page.waitForFunction(() => window.winterProbe.result.visible >= 14)
        await exercise(page, touch, session)
        await expect(stage).toHaveAttribute('data-scene', scene.id)
        if (full) {
          const beat = scene.actor === 'keeper' ? 0.62 : 0.45
          await page.waitForTimeout(Math.max(0, scene.duration * beat - (Date.now() - start)))
          await exercise(page, touch, session)
          await page.waitForFunction(() => window.winterProbe.result.duration > 0, null, {
            timeout: 42000,
          })
        }
        const result = await page.evaluate(() => window.winterProbe.finish())
        if (full && result.duration < scene.duration - 850) result.problems.push('early exit')
        results.push(result)
        if (result.moving < 2) result.problems.push('insufficient camera frames')
        if (result.problems.length) errors.push([viewport.width, scene.id, result.problems])
        if (full) console.log(viewport.width, scene.id, result.side, result.frames, result.problems)
        if (compact && !full) {
          await rotate(page, stage)
          await expect(stage).toHaveAttribute('data-scene', scene.id)
          await page.evaluate(watch, { ...scene, full })
          await exercise(page, touch, session)
          const rotated = await page.evaluate(() => window.winterProbe.finish())
          expect(rotated.side).toEqual(result.side)
          expect(rotated.moving).toBeGreaterThan(1)
          if (rotated.problems.length)
            errors.push([page.viewportSize().width, scene.id, rotated.problems])
          results.push(rotated)
        }
      } catch (error) {
        throw new Error(viewport.width + ' ' + scene.id + ' ' + error.message, { cause: error })
      }
      if (!full && scene !== scenes.at(-1)) await page.locator('[data-next-scene]').click()
    }
    if (!full) await page.locator('[data-stop-scenes]').click()
    await expect(stage).toBeHidden()
    const sum = (key) => results.reduce((n, r) => n + r[key], 0)
    const maximum = (key) => Math.max(...results.map((r) => r[key])).toFixed(3)
    console.log(
      viewport.width,
      results.length,
      compact && !full ? 'act/orientation checks,' : 'acts,',
      sum('frames'),
      'frames,',
      sum('moving'),
      'moving,',
      sum('contacts'),
      'zoomed supports,',
      sum('marks'),
      'print samples; max snow error',
      maximum('drift'),
      'px, excess step',
      maximum('jump'),
      'actor widths',
    )
    expect(new Set(results.map((r) => r.side)).size).toBe(2)
    expect(sum('contacts')).toBeGreaterThan(0)
    expect(sum('marks')).toBeGreaterThan(0)
    await session.detach()
    await page.close()
  }
  expect(errors).toEqual([])
} finally {
  await browser.close()
  await app.close()
}
