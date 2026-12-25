// Against dist. One reproducible tree, native pointer capture and the game's own wind listener.
import crypto from 'node:crypto'
import { once } from 'node:events'
import { syncBuiltinESMExports } from 'node:module'
import { mock } from 'node:test'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { launchGraphics } from './graphics-browser.mjs'
import { clips } from '../src/music/fxClips.js'
import { growth } from '../src/tree/growth.js'
import { arrange } from '../src/tree/layout.js'

const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false, percent: () => 99 })
const { store } = app
const browser = await launchGraphics({ args: ['--mute-audio'] })

// Same fir, spire and seed 1 for the measured hooks below. Do not patch the running server.
function player() {
  const pick = mock.method(crypto, 'randomInt', (min, max) => (max == null ? 0 : min))
  syncBuiltinESMExports()
  try {
    return store.login().result
  } finally {
    pick.mock.restore()
    syncBuiltinESMExports()
  }
}
const { id, token } = player()
const items = () => store.me(id).items
const [far, neighbour, held] = items().map((item) => item.id)
const act = (action) => store.act(id, action)
const place = (id, x, y) => act({ type: 'place', id, x, y, shape: 'round' })

async function visit(url, mobile, flat = false) {
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1152, height: 720 },
    hasTouch: mobile,
    isMobile: mobile,
    reducedMotion: 'no-preference',
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const placements = []
  page.on('websocket', (socket) =>
    socket.on('framesent', ({ payload }) => {
      // Socket.IO adds an acknowledgement id before the event array.
      if (typeof payload !== 'string' || !/^42\d*\["act",/.test(payload)) return
      const [, action] = JSON.parse(payload.slice(payload.indexOf('[')))
      if (action.type === 'place') placements.push(action)
    }),
  )
  page.setDefaultTimeout(7500)
  await page.context().addCookies([{ name: 'wlgtree', value: token, url, httpOnly: true }])
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === url ? r.continue() : r.abort()))
  // Keep the physical speakers muted but check the actual decoded clip,
  // playback and gain. Touch exercises the independent tree mute.
  await page.addInitScript(
    ({ mobile, offset }) => {
      localStorage.setItem('treeSounds', mobile ? 'off' : 'on')
      localStorage.setItem('paradeMode', 'off')
      const gains = new WeakMap()
      const { connect } = AudioNode.prototype
      const { start } = AudioBufferSourceNode.prototype
      window.glassNotes = []
      AudioNode.prototype.connect = function (node, ...args) {
        if (this instanceof AudioBufferSourceNode && node instanceof GainNode) gains.set(this, node)
        return connect.call(this, node, ...args)
      }
      AudioBufferSourceNode.prototype.start = function (...args) {
        const result = start.apply(this, args)
        if (
          args[1] === offset &&
          this.context.state === 'running' &&
          this.buffer?.numberOfChannels === 1
        )
          window.glassNotes.push(gains.get(this)?.gain.value)
        return result
      }
    },
    { mobile, offset: clips.glass[0] },
  )
  if (flat)
    await page.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        return type === 'webgl2' ? null : get.call(this, type, ...args)
      }
    })
  await page.goto(url)
  const plant = page.locator('.view[data-view=my] .plant')
  const notes = () => page.evaluate(() => window.glassNotes)
  const balls = plant.locator(
    flat ? 'button.hanging[data-shape=round]:not([data-solid])' : 'button.hanging[data-solid=round]',
  )
  await expect(balls).toHaveCount(3)
  const bank = page.waitForResponse((r) => r.url().endsWith('/sounds/winter.mp3') && r.ok())
  await page.keyboard.press('Shift')
  await (await bank).finished()
  const centre = async (id) => {
    const r = await plant.locator('button[data-ornament="' + id + '"]').boundingBox()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, size: r.width }
  }
  await plant.evaluate((root) => {
    const hits = [],
      swings = [],
      motions = []
    root.contacts = { hits, swings, motions }
    root.addEventListener('fir-clink', ({ detail: { a, b, kind, strength, x } }) =>
      hits.push({ a, b, kind, strength, x }),
    )
    root.addEventListener('fir-swing', ({ detail: { id, motion, angles } }) => {
      if (motion && angles.some((angle) => Math.abs(angle) > 0.001)) swings.push(id)
      motions.push(motion)
    })
  })
  const log = () => plant.evaluate(({ contacts: { hits, swings } }) => ({ hits, swings }))
  const check = async (kind) => {
    await expect.poll(async () => (await log()).hits.map((h) => h.kind)).toContain(kind)
    await expect.poll(async () => (await log()).swings).toContain(neighbour)
    const { hits, swings } = await log()
    expect(swings).not.toContain(far)
    for (const { a, b, strength, x } of hits) {
      expect([a, b].sort()).toEqual([held, neighbour].sort())
      expect(Number.isFinite(strength) && strength > 0).toBe(true)
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThanOrEqual(1)
    }
  }
  const saved = items()
  const settled = async () => {
    await expect(balls).toHaveCount(3)
    await expect(page.locator('.view .preview,.drag-float,.view[data-dragging]')).toHaveCount(0)
    await expect(plant).not.toHaveAttribute('data-holding')
    await expect(page.locator('.game[data-modal]')).toHaveCount(0)
    expect(errors).toEqual([])
  }
  const finish = async () => {
    await settled()
    expect(items()).toEqual(saved)
    await page.close()
  }
  return { page, plant, centre, check, log, notes, settled, finish, placements }
}

// Exercise the real capture path across the clipped tree and the HUD. A
// floating outline by itself is insufficient: both images must be visible.
async function outside(url, mobile) {
  const { page, plant, centre, settled, placements } = await visit(url, mobile)
  const touch = mobile && (await page.context().newCDPSession(page))
  const send = (type, ...touchPoints) => touch.send('Input.dispatchTouchEvent', { type, touchPoints })
  const move = (x, y) => (touch ? send('touchMove', { id: 1, x, y }) : page.mouse.move(x, y))
  const release = () => (touch ? send('touchEnd') : page.mouse.up())
  const source = plant.locator('button[data-ornament="' + held + '"]')
  const image = await source.locator('.bauble-face').getAttribute('src')
  const start = await centre(held)
  const grip = Math.floor(start.size * 0.32)
  const before = items()
  const begin = async () => {
    const x = start.x + grip,
      y = start.y
    if (touch) await send('touchStart', { x, y, id: 1 })
    else {
      await page.mouse.move(x, y)
      await page.mouse.down()
    }
    await expect(plant).toHaveAttribute('data-holding', '')
  }
  const layer = page.locator('.game > .drag-float[data-visible][data-cancel]')
  const floating = async (x, y) => {
    await move(x, y)
    await expect(layer).toHaveCSS('opacity', '1')
    await expect(layer).toHaveCSS('pointer-events', 'none')
    await expect(layer.locator('.bauble-face')).toHaveAttribute('src', image)
    await expect
      .poll(() =>
        layer.evaluate((node) => {
          const art = node.querySelectorAll('.bauble-glass,.bauble-face')
          return (
            art.length === 2 &&
            [...art].every(
              (img) =>
                img.complete &&
                img.naturalWidth &&
                img.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
            )
          )
        }),
      )
      .toBe(true)
    await expect
      .poll(() =>
        layer.evaluate(
          (node, { x, y, grip }) => {
            const r = node.getBoundingClientRect()
            const cx = r.x + r.width / 2,
              cy = r.y + r.height / 2
            const clamp = (n, side, max) => Math.max(side / 2 + 6, Math.min(max - side / 2 - 6, n))
            return Math.hypot(
              cx - clamp(x - grip, r.width, innerWidth),
              cy - clamp(y, r.height, innerHeight),
            )
          },
          { x, y, grip },
        ),
      )
      .toBeLessThan(2)
    // Temporarily include the non-interactive preview in paint-order hit
    // testing. Restore it before sending any further input.
    expect(
      await layer.evaluate((node) => {
        const r = node.getBoundingClientRect()
        node.style.pointerEvents = 'auto'
        try {
          return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === node
        } finally {
          node.style.removeProperty('pointer-events')
        }
      }),
    ).toBe(true)
  }
  await page.evaluate(() => {
    window.dragClicks = 0
    document.addEventListener('click', () => window.dragClicks++, true)
  })
  const menu = await page.locator('.top .identity > button').first().boundingBox()
  const gift = await plant.locator('button[data-present="1"]').boundingBox()
  const { width, height } = page.viewportSize()
  await begin()
  await floating(width - 1, height - 1)
  if (touch) await send('touchCancel')
  else {
    await page.keyboard.press('Escape')
    await release()
  }
  await settled()
  expect(items()).toEqual(before)
  for (const control of [menu, gift]) {
    await begin()
    await floating(control.x + control.width / 2, control.y + control.height / 2)
    await release()
    await settled()
    expect(items()).toEqual(before)
  }
  expect(placements).toEqual([])
  // Return from outside and rehang in the same gesture. Target a real
  // free hook with the original rim offset, including on the mobile path.
  await begin()
  await floating(1, 1)
  const tree = store.me(id)
  const item = before.find((i) => i.id === held)
  const goal = arrange(before, tree.height, item, growth(tree)).nearest({ x: 0.5, y: 0.33 })
  const field = await plant.boundingBox()
  await move(field.x + field.width * goal.x + grip, field.y + field.height * goal.y)
  await expect(
    plant.locator('.preview[data-offered]:not([data-floating])[data-solid="round"]'),
  ).toBeVisible()
  await expect(page.locator('.drag-float')).toHaveCSS('opacity', '0')
  await release()
  await settled()
  const saved = items().find((i) => i.id === held)
  expect(placements).toEqual([expect.objectContaining({ id: held, x: saved.x, y: saved.y })])
  expect(saved.shape).toBe('round')
  expect(Math.hypot(saved.x - goal.x, saved.y - goal.y)).toBeLessThan(0.02)
  const rest = (list) => list.filter((i) => i.id !== held)
  expect(rest(items())).toEqual(rest(before))
  expect(await page.evaluate(() => window.dragClicks)).toBe(0)
  if (touch) await touch.detach()
  await page.close()
  place(held, item.x, item.y)
}

async function drag(url, mobile, flat = false) {
  const { page, plant, centre, check, log, notes, finish } = await visit(url, mobile, flat)
  const from = await centre(held),
    to = await centre(neighbour)
  const touch = mobile && (await page.context().newCDPSession(page))
  const send = (type, ...touchPoints) => touch.send('Input.dispatchTouchEvent', { type, touchPoints })
  if (touch) await send('touchStart', { x: from.x, y: from.y, id: 1 })
  else {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
  }
  // Start and end clear. A single coalesced touch move must still hit the intervening glass.
  await expect(plant).toHaveAttribute('data-holding', '')
  await expect(plant.locator('.hanging.preview')).toBeVisible()
  expect((await log()).hits).toEqual([])
  expect(from.x).toBeLessThan(to.x - to.size)
  const x = to.x + to.size * 1.25
  if (touch) await send('touchMove', { x, y: to.y, id: 1 })
  else await page.mouse.move(x, to.y, { steps: 10 })
  await check('drag')
  if (mobile) expect(await notes()).toEqual([])
  else {
    await expect.poll(notes).toHaveLength(2)
    const [tap, hit] = await notes()
    expect(hit).toBeGreaterThan(0)
    expect(hit).toBeLessThan(tap)
  }
  if (touch) await send('touchCancel')
  else {
    await page.keyboard.press('Escape')
    await page.mouse.up()
  }
  await finish()
}

async function wind(url) {
  const { page, plant, centre, check, log, notes, finish } = await visit(url, false)
  const a = await centre(held),
    b = await centre(neighbour)
  const field = await plant.boundingBox()
  // The left glass shields its neighbour in the same wind band. The distant
  // control is on the lee side, out of reach of both direct gusts.
  const band = (p) => Math.floor(((p.y - field.y) / field.height - 0.14) * 10.5)
  expect(band(a)).toBe(band(b))
  expect(b.x - a.x).toBeGreaterThan(0)
  expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.46 * (a.size + b.size))
  expect((await centre(far)).x).toBeGreaterThan(field.x + field.width * 0.6)
  await page.evaluate(() => {
    const detail = {
      active: true,
      direction: 1,
      duration: 1100,
      startedAt: performance.now(),
      signal: new AbortController().signal,
    }
    window.dispatchEvent(new CustomEvent('weloveyolki:wind', { detail }))
  })
  await check('wind')
  // Cover both pressure fronts, then require all pendulums to stop. A
  // collision feeding an unlimited chain of new swings cannot pass this.
  await page.waitForTimeout(1150)
  await expect
    .poll(
      () =>
        plant.evaluate(({ contacts }) =>
          contacts.motions.every((m) => m.playState === 'finished' || m.playState === 'idle'),
        ),
      { timeout: 4000 },
    )
    .toBe(true)
  const quiet = await log()
  expect(quiet.swings).toContain(held)
  expect(quiet.hits.length).toBeLessThanOrEqual(6)
  await page.waitForTimeout(300)
  expect(await log()).toEqual(quiet)
  await check('wind')
  const chimes = await notes()
  expect(chimes).toHaveLength(1)
  expect(chimes[0]).toBeGreaterThan(0)
  expect(chimes[0]).toBeLessThan(0.09)
  await finish()
}

try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  store.reward(id, 5000)
  for (let h = store.me(id).height; h < 440; h += 10) {
    act({ type: 'buy', key: 'food' })
    act({ type: 'feed' })
  }
  place(far, 0.69, 0.761)
  place(neighbour, 0.48844, 0.57497)
  place(held, 0.312, 0.575)
  await drag(url, false)
  await drag(url, true)
  await drag(url, true, true)
  await outside(url, false)
  await outside(url, true)
  // Two real shoots separated by 0.886 glass diameters, including depth.
  place(held, 0.40144, 0.57251)
  await wind(url)
  console.log(
    'Glass contact passed: mouse, fast touch, 2D fallback, floating glass, HUD cancellation, rehang, wind, settling, Web Audio levels and tree mute',
  )
} finally {
  await browser.close()
  await app.close()
}
