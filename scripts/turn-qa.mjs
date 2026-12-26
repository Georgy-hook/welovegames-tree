// Run against dist. Only the two browser contexts and an in-memory server are used.
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { shapes } from '../shared/baubles.mjs'
import { growth } from '../src/tree/growth.js'
import { arrange } from '../src/tree/layout.js'
import { launchGraphics } from './graphics-browser.mjs'

const game = createGameServer({ dbPath: ':memory:', twitch: () => false, extras: [] })
const { store } = game
const browser = await launchGraphics({ args: ['--mute-audio'] })
const clients = []
const errors = []
const render = { timeout: 12500 }

function player(forms) {
  const account = store.login().result
  const { id } = account
  store.reward(id, 1500)
  const items = forms.map((shape, i) => {
    const key = 'toy' + (i + 1)
    const item =
      store.me(id).items.find((it) => it.key === key) || store.act(id, { type: 'buy', key }).result
    const me = store.me(id)
    const { x, y } = arrange(me.items, me.height, item, growth(me)).suggest()
    store.act(id, { type: 'place', id: item.id, x, y, shape })
    return { id: item.id, key, shape }
  })
  store.act(id, { type: 'share', id: items[0].id })
  const copy = store.world().items.find((it) => it.authorId === id)
  return { ...account, items, copy }
}

async function connect(origin, account, touch = false) {
  const page = await browser.newPage({
    viewport: touch ? { width: 390, height: 844 } : { width: 1366, height: 768 },
    isMobile: touch,
    hasTouch: touch,
    reducedMotion: 'reduce',
  })
  const input = await page.context().newCDPSession(page)
  const c = { page, account, log: [], images: [], input, touch }
  clients.push(c)
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('websocket', (ws) => {
    // Login and reload independently flush presence to every tab (500 ms).
    // Don't count this expected roster update as traffic caused by a turn.
    c.watching = null
    c.presence = delay(600)
    // Observe the actual Socket.IO packets, including requests with a numeric ACK id.
    for (const direction of ['framesent', 'framereceived'])
      ws.on(direction, ({ payload }) => {
        const event = typeof payload === 'string' && /^42\d*(\[.*\])$/.exec(payload)
        if (!event) return
        const [name, ...args] = JSON.parse(event[1])
        if (name.startsWith('turn:')) {
          if (name === 'turn:watch') c.watching = args[0]
          c.log.push([name, ...args])
        } else if (['act', 'state', 'world', 'worldDelta', 'syncWorld', 'updates'].includes(name))
          c.log.push([name])
      })
  })
  page.on('request', (req) => {
    const { pathname } = new URL(req.url())
    if (req.resourceType() === 'image') c.images.push(pathname)
    if (
      /^\/tree\/baubles(?:-small|-detail)?\.glb$/.test(pathname) ||
      /^\/(art\/(toy\d|hooks\/|baubles\/|snow\.|bell\.|moon\.)|tree\/star\.|api\/paint\/)/.test(pathname)
    )
      c.log.push(['image', pathname])
  })
  await page
    .context()
    .addCookies([{ name: 'wlgtree', value: account.token, url: origin, httpOnly: true }])
  await page.route('**/*', (r) =>
    new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
  )
  await page.addInitScript((id) => {
    localStorage.setItem('guide-' + id, '1')
    localStorage.setItem('lang', 'ru')
    localStorage.setItem('paradeMode', 'off')
  }, account.id)
  return c
}

const hanging = (c, item) => c.page.locator('.view .hanging[data-ornament="' + item.id + '"]')
const saved = (tree, item) => new Map(store.turnAngles(tree)).get(item.id) ?? 0
async function angle(c, item) {
  const raw = await hanging(c, item).getAttribute('data-turn')
  if (raw === null) return 0
  expect(raw).toMatch(/^(0|[1-9]\d?|[12]\d\d|3[0-5]\d)$/)
  return Number(raw)
}

async function ready(c, tree, items) {
  await expect(c.page.locator('.view')).toHaveAttribute('data-view', tree === c.account.id ? 'my' : tree)
  await expect.poll(() => c.watching).toBe(tree)
  for (const item of items) {
    const button = hanging(c, item)
    await expect(button).toHaveAttribute('data-solid', item.shape, render)
    await expect(button).toHaveAttribute('data-projected', render)
    await expect.poll(() => angle(c, item)).toBe(saved(tree, item))
  }
  await c.presence
}

// Inspect only the interaction. Changing views or opening a new model can
// legitimately request artwork and a fresh subscription.
function monitor({ images = true } = {}) {
  const start = clients.map((c) => c.log.length)
  return async (author, item, degree) => {
    // Allow two server batch intervals to catch duplicate sends and late echoes.
    await delay(120)
    for (const [i, c] of clients.entries()) {
      const expected = []
      if (author && c.watching === author.watching) {
        if (c === author) expected.push(['turn:set', author.watching, item.id, degree])
        const row =
          author.watching === 'world'
            ? store.worldView().items.findIndex(({ id }) => id === item.id) * 360 + degree
            : [item.id, degree]
        if (clients.some((peer) => peer !== author && peer.watching === author.watching))
          expected.push(['turn:delta', author.watching, [row]])
      }
      const observed = c.log.slice(start[i]).filter(([name]) => images || name !== 'image')
      expect(observed, 'Unexpected traffic on tree ' + c.watching).toEqual(expected)
    }
  }
}

async function committed(c, item, degree, traffic) {
  await expect.poll(() => saved(c.watching, item)).toBe(degree)
  for (const peer of clients)
    if (peer.watching === c.watching) await expect.poll(() => angle(peer, item)).toBe(degree)
  await traffic(c, item, degree)
}

async function swipe(c, target, during, { hold = false, cancel = false } = {}) {
  const { page, touch } = c
  await target.scrollIntoViewIfNeeded()
  await expect(target).toBeInViewport({ ratio: 0.9 })
  const box = await target.boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  const send = (type, dx) =>
    c.input.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: dx === undefined ? [] : [{ x: x + dx, y }],
    })
  if (touch) await send('touchStart', 0)
  else {
    await page.mouse.move(x, y)
    await page.mouse.down()
  }
  try {
    if (hold) await expect(page.locator('.view .plant')).toHaveAttribute('data-holding', '')
    for (const dx of [19, 29, 47, 61]) {
      if (touch) await send('touchMove', dx)
      else await page.mouse.move(x + dx, y)
    }
    await during()
    if (cancel && !touch) await page.keyboard.press('Escape')
  } finally {
    if (touch) await send(cancel ? 'touchCancel' : 'touchEnd')
    else await page.mouse.up()
  }
}

async function turn(c, item, mode = 'save') {
  const before = saved(c.watching, item)
  const traffic = monitor()
  let degree
  await swipe(
    c,
    hanging(c, item),
    async () => {
      await expect.poll(() => angle(c, item)).not.toBe(before)
      await traffic()
      degree = await angle(c, item)
      expect(saved(c.watching, item)).toBe(before)
      for (const peer of clients)
        if (peer !== c && peer.watching === c.watching) expect(await angle(peer, item)).toBe(before)
    },
    { cancel: mode === 'cancel' },
  )
  if (mode === 'save') await committed(c, item, degree, traffic)
  else {
    await traffic()
    expect(saved(c.watching, item)).toBe(before)
    if (mode === 'cancel') await expect.poll(() => angle(c, item)).toBe(before)
  }
  await expect(c.page.locator('.game[data-modal], .view[data-dragging]')).toHaveCount(0)
  return degree
}

// Start listening in capture, before holdDrag handles pointerup. This keeps
// the initial hover out of the swing check and samples only the turned button.
function watchRelease(button) {
  const read = () => Number(button.dataset.turn ?? 0)
  const result = { steps: [], swing: 0 }
  const changes = new MutationObserver(() => {
    const degree = read()
    if (degree !== (result.steps.at(-1) ?? result.held)) result.steps.push(degree)
  })
  const swing = ({ detail: { id, motion, angles, cause } }) => {
    if (id === button.dataset.ornament && motion && cause?.kind === 'turn' && !cause.chain)
      result.swing = Math.max(result.swing, ...angles.map(Math.abs))
  }
  window.addEventListener(
    'pointerup',
    (event) => {
      result.pointer = event.pointerType
      result.held = read()
      changes.observe(button, { attributes: true, attributeFilter: ['data-turn'] })
      button.addEventListener('fir-swing', swing)
    },
    { capture: true, once: true },
  )
  return () => {
    changes.disconnect()
    button.removeEventListener('fir-swing', swing)
    return result
  }
}

async function flick(c, item, sign, mode) {
  const { page, input, touch, watching } = c
  const button = hanging(c, item)
  await expect(button).toBeInViewport({ ratio: 0.9 })
  const box = await button.boundingBox()
  const left = Math.round(box.x + box.width / 2)
  const y = Math.round(box.y + box.height / 2)
  const initial = saved(watching, item)
  const probe = await button.evaluateHandle(watchRelease)
  const traffic = monitor()
  const sent = c.log.length
  const images = clients.map(({ images }) => images.length)
  // Input time, unlike command round trips and the GPU's frame rate, is
  // identical for both devices. Only the time of release changes on a pause.
  const start = Date.now()
  const send = (step, distance, ms) => {
    const timestamp = (start + ms) / 1000
    const x = left + sign * distance
    if (touch)
      return input.send('Input.dispatchTouchEvent', {
        type: ['touchStart', 'touchMove', 'touchEnd'][step],
        touchPoints: step === 2 ? [] : [{ x, y }],
        timestamp,
      })
    return input.send('Input.dispatchMouseEvent', {
      type: ['mousePressed', 'mouseMoved', 'mouseReleased'][step],
      button: 'left',
      buttons: step === 2 ? 0 : 1,
      clickCount: 1,
      x,
      y,
      timestamp,
    })
  }
  await send(0, 0, 0)
  const dt = mode === 'gentle' ? 40 : 10
  await send(1, 16, dt)
  await send(1, 32, 2 * dt)
  await send(1, 48, 3 * dt)
  // Let the last coalesced move reach the DOM before taking the release angle.
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
  if (mode === 'pause') await delay(140)
  expect(c.log.slice(sent)).toEqual([])
  expect(saved(watching, item)).toBe(initial)
  await send(2, 48, 3 * dt + (mode === 'pause' ? 140 : 4))
  // The target is sent on release, not after the last animation frame.
  await expect.poll(() => c.log[sent]?.[0], { intervals: [15, 30, 60], timeout: 500 }).toBe('turn:set')
  const final = c.log[sent][3]
  await committed(c, item, final, traffic)
  const { held, steps, swing, pointer } = await probe.evaluate((read) => read())
  await probe.dispose()
  expect(pointer).toBe(touch ? 'touch' : 'mouse')
  for (const [i, peer] of clients.entries()) expect(peer.images.slice(images[i])).toEqual([])
  const travel = (from, to) => (sign * (to - from) + 360) % 360
  expect(travel(initial, held)).toBeGreaterThan(0)
  expect(travel(initial, held)).toBeLessThan(180)
  if (mode === 'fast' || mode === 'gentle') {
    const arc = travel(held, final)
    expect(arc).toBeGreaterThan(0)
    expect(arc).toBeLessThanOrEqual(150)
    // Crossing zero is normal. A single jump to the final angle is not a glide.
    const offsets = steps.map((value) => travel(held, value))
    expect(offsets.length).toBeGreaterThan(1)
    expect(offsets).toEqual([...offsets].sort((a, b) => a - b))
    expect(offsets.at(-1)).toBe(arc)
    expect(swing).toBeGreaterThan(0.001)
    expect(swing).toBeLessThanOrEqual(0.14)
    return arc
  }
  expect(final).toBe(held)
  expect(steps).toEqual([])
  expect(swing).toBe(0)
  return 0
}

async function preview(c, selector, item) {
  const room = c.page.locator(selector + ' .paint-room')
  const model = room.locator('[data-paint-preview][data-render="3d"]')
  const canvas = model.locator(':scope > canvas')
  await expect(canvas).toBeVisible(render)
  await expect(model).toHaveAttribute('data-yaw', /^-?\d+$/)
  const before = await angle(c, item)
  const yaw = await model.getAttribute('data-yaw')
  expect(Number(yaw)).toBe(before)
  const traffic = monitor()
  await swipe(c, canvas, async () => {
    await expect(model).not.toHaveAttribute('data-yaw', yaw)
  })
  await canvas.press('Home')
  await expect(model).toHaveAttribute('data-yaw', '0')
  await traffic()
  expect(await angle(c, item)).toBe(before)
  expect(saved(c.watching, item)).toBe(before)
  await c.page.locator(selector + ' .close').click()
}

try {
  game.server.listen(0, '127.0.0.1')
  await once(game.server, 'listening')
  const origin = 'http://127.0.0.1:' + game.server.address().port
  const a = await connect(origin, player(shapes))
  const b = await connect(origin, player(['heart']), true)
  const { id, items, copy } = a.account
  const [stock] = items
  const world = [copy, b.account.copy]
  const home = (c) => ready(c, c.account.id, c.account.items)
  const switchTree = async (c, shared) => {
    await c.page
      .locator('.tree-tabs button')
      .nth(shared ? 1 : 0)
      .click()
    await (shared ? ready(c, 'world', world) : home(c))
  }

  await a.page.goto(origin)
  await home(a)
  await b.page.goto(origin + '/?tree=' + id)
  await ready(b, id, items)
  for (const item of items) await turn(a, item)
  const original = saved(id, stock)
  await turn(a, stock, 'cancel')
  await turn(b, stock, 'local')
  await b.page.reload()
  await ready(b, id, items)
  await a.page.reload()
  await home(a)
  expect(await angle(a, stock)).toBe(original)

  // A long press must still lift the ornament, even on a horizontal move.
  // The placement preview can mount its own image while leaving the hook.
  const lift = monitor({ images: false })
  await swipe(
    a,
    hanging(a, stock),
    async () => {
      await expect(a.page.locator('.view')).toHaveAttribute('data-dragging')
    },
    { hold: true, cancel: true },
  )
  await expect(a.page.locator('.view')).not.toHaveAttribute('data-dragging')
  await lift()
  expect(await angle(a, stock)).toBe(original)
  await a.page.locator('.shortcut.bag').click()
  await a.page.locator('.modal-bag [data-item="' + stock.id + '"]').click()
  await preview(a, '.modal-bag', stock)

  // One observer stays on a different tree and must not receive the write.
  await b.page.locator('.actions .emerald').click()
  await home(b)
  await turn(b, b.account.items[0])
  await switchTree(a, true)
  await switchTree(b, true)
  const nav = monitor()
  await hanging(a, copy).press('ArrowRight')
  await expect(hanging(a, b.account.copy)).toBeFocused()
  await a.page.keyboard.press('ArrowLeft')
  await expect(hanging(a, copy)).toBeFocused()
  await nav()
  const step = monitor()
  await hanging(a, copy).press('Shift+ArrowRight')
  await committed(a, copy, 15, step)
  const reset = monitor()
  await hanging(a, copy).press('Shift+Home')
  await committed(a, copy, 0, reset)
  const shared = await turn(a, copy)
  await hanging(a, copy).click()
  await preview(a, '.modal-ornament', copy)
  await turn(b, copy, 'local')
  await switchTree(b, false)
  await switchTree(b, true)
  expect(await angle(b, copy)).toBe(shared)
  await turn(b, b.account.copy)
  await switchTree(a, false)
  expect(await angle(a, stock)).toBe(original)
  await switchTree(a, true)
  expect(await angle(a, copy)).toBe(shared)
  // Both clients stay on the same branches. Each owns one copy and
  // observes the other's authoritative angle over the live connection.
  for (const c of clients) {
    await c.page.bringToFront()
    const sign = c.touch ? -1 : 1
    const toy = c.account.copy
    await flick(c, toy, -sign, 'reduced')
    await c.page.emulateMedia({ reducedMotion: 'no-preference' })
    await expect(c.page.locator('html')).toHaveAttribute('data-motion', 'on')
    await ready(c, 'world', world)
    const gentle = await flick(c, toy, sign, 'gentle')
    const fast = await flick(c, toy, sign, 'fast')
    const paused = await flick(c, toy, -sign, 'pause')
    expect(fast).toBeGreaterThan(gentle)
    console.log(c.touch ? 'Touch' : 'Mouse', 'extra degrees for 48px', { gentle, fast, paused })
  }
  expect(errors).toEqual([])
  console.log(
    'Turns passed: all shapes, mouse, touch, glide, swing, pause, reduced motion, keyboard, inspection, live copies, reload and isolation',
  )
} finally {
  await browser.close()
  await game.close()
}
