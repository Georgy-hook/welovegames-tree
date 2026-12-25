// Against dist. One reproducible tree, native pointer capture and the game's own wind listener.
import crypto from 'node:crypto'
import { once } from 'node:events'
import { syncBuiltinESMExports } from 'node:module'
import { mock } from 'node:test'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { launchGraphics } from './graphics-browser.mjs'
import { clips } from '../src/music/fxClips.js'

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
  const finish = async () => {
    await expect(balls).toHaveCount(3)
    await expect(plant.locator('.preview')).toHaveCount(0)
    await expect(plant).not.toHaveAttribute('data-holding')
    await expect(page.locator('.modal-bag,.modal-ornament')).toHaveCount(0)
    expect(items()).toEqual(saved)
    expect(errors).toEqual([])
    await page.close()
  }
  return { page, plant, centre, check, log, notes, finish }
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
  // Two real shoots separated by 0.886 glass diameters, including depth.
  place(held, 0.40144, 0.57251)
  await wind(url)
  console.log(
    'Glass contact passed: mouse, fast touch, 2D fallback, cancellation, wind, settling, Web Audio levels and tree mute',
  )
} finally {
  await browser.close()
  await app.close()
}
