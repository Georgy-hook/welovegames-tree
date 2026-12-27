// Run against dist. Compare the geometry actually consumed by the two WebGL
// canvases, not a reconstruction of the helix from identical account data.
import { once } from 'node:events'
import { checkCanopies } from './tinsel-fit.mjs'
import { expect } from '@playwright/test'
import { io } from 'socket.io-client'
import { launchGraphics } from './graphics-browser.mjs'
import { createGameServer } from '../server/app.mjs'
import { graftPreview } from '../shared/genes.mjs'
import { growth } from '../src/tree/growth.js'
import { branchHooks, strandAnchors, tinselPath, withPin } from '../src/tree/tinselPath.js'

const browser = await launchGraphics({ args: ['--mute-audio'] })
let mutate = false
const app = createGameServer({
  dbPath: ':memory:',
  extras: [],
  twitch: () => false,
  percent: () => (mutate ? 0 : 99),
})
const { store } = app
const owner = store.login().result
const state = () => store.me(owner.id)
const sockets = []
const errors = []
const canvas = '.view .winter-fir canvas'
const key = 'peppermint'
let url

// Choose legal positions, including one high and one low on the initial crown.
// The saved percentages should stay fixed even when the branch below moves.
function fixture() {
  const act = (action) => store.act(owner.id, action)
  store.reward(owner.id, 1000)
  for (let i = 0; i < 10; i++) {
    act({ type: 'buy', key: 'food' })
    act({ type: 'feed' })
  }
  act({ type: 'buyTinsel', key })
  const model = growth(state())
  let pattern = { turns: 3, phase: 110, sag: 45 }
  const handles = strandAnchors(tinselPath(model, pattern))
  for (const handle of [handles[0], handles.at(-1)]) {
    const [branch] = branchHooks(model, handle, handles)
    expect(branch, 'No available branch for ' + handle.slot).toBeDefined()
    pattern = withPin(pattern, handle.slot, branch)
  }
  act({ type: 'tinsel', key, ...pattern })
}

async function connection(account) {
  const client = io(url, {
    extraHeaders: { Cookie: 'wlgtree=' + account.token },
    transports: ['websocket'],
    forceNew: true,
    timeout: 5000,
    reconnection: false,
  })
  sockets.push(client)
  await Promise.race([
    once(client, 'connect'),
    once(client, 'connect_error').then(([e]) => {
      throw e
    }),
  ])
  return async (action) => {
    const result = await client.timeout(5000).emitWithAck('act', action)
    expect(result.ok, action.type + ' ' + (result.error ?? '')).toBe(true)
  }
}

async function graft(accept) {
  const tree = state()
  // Only the crown should change. Identical height, seed and species are
  // particularly good at exposing stale layouts and surfaces.
  let donor
  for (let i = 0; i < 25; i++) {
    const account = store.login().result
    if (store.me(account.id).crown !== tree.crown) {
      donor = account
      break
    }
  }
  expect(donor).toBeDefined()
  store.act(donor.id, { type: 'buy', key: 'syringe' })
  const send = await connection(donor)
  await send({ type: 'sendGene', to: owner.id })
  const [offer] = state().geneVials
  expect(state().grafts).toBe(0)
  await accept({
    type: 'graft',
    id: offer.id,
    trait: 'crown',
    preview: graftPreview(tree, offer, 'crown'),
  })
  expect(state()).toMatchObject({
    height: tree.height,
    species: tree.species,
    seed: tree.seed,
    crown: offer.crown,
    grafts: 1,
  })
}

async function view(visitor = false, late = false) {
  const account = visitor ? store.login().result : owner
  const page = await browser.newPage({
    viewport: late
      ? { width: 844, height: 390 }
      : visitor
        ? { width: 390, height: 844 }
        : { width: 1152, height: 720 },
    hasTouch: visitor,
    isMobile: visitor,
    reducedMotion: late ? 'no-preference' : 'reduce',
  })
  page.on('pageerror', (err) => errors.push(err.message))
  page.setDefaultTimeout(7500)
  await page.context().addCookies([{ name: 'wlgtree', value: account.token, url, httpOnly: true }])
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === url ? route.continue() : route.abort(),
  )
  await page.addInitScript(() => {
    localStorage.setItem('lang', 'ru')
    localStorage.setItem('giftSound', 'off')
    localStorage.setItem('paradeMode', 'off')
  })
  await page.goto(url + (visitor ? '/?tree=' + owner.id : ''), { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.view')).toHaveAttribute('data-view', visitor ? owner.id : 'my')
  await expect(page.locator('.offline')).toHaveCount(0)
  if (visitor) await expect(page.locator('.tinsel-quick')).toHaveCount(0)
  return page
}

// A data marker distinguishes the provisional helix during readback from
// the fitted one. Motion-enabled clients must finish relaxing their spans.
async function snapshot(page) {
  return page.evaluate((selector) => {
    const el = document.querySelector(selector)
    const field = el?.getBoundingClientRect()
    if (!field?.width || !field.height || !el.tinselPath || el.hasAttribute('data-tinsel-physics'))
      return null
    const pins = Array.from(document.querySelectorAll('.view .tinsel-anchor[data-fixed]'), (button) => {
      const slot = Number(button.dataset.slot)
      const r = button.getBoundingClientRect()
      const point = el.tinselPath[slot]
      const dx = r.x + r.width / 2 - field.x - (0.5 + point.x / 80) * field.width
      const dy = r.y + r.height / 2 - field.y - (1 - point.y / 100) * field.height
      return { slot, error: r.width && r.height ? Math.hypot(dx, dy) : Infinity }
    })
    return {
      height: Number(el.dataset.tinselFitted),
      key: el.dataset.tinselKey,
      path: el.tinselPath.map(({ x, y, z, front }) => [x, y, z, front]),
      pins,
    }
  }, canvas)
}

// In an 80 × 100 camera, 0.1 unit is less than a display pixel at these
// sizes. Compare depth too; XY alone misses a ribbon tangled behind needles.
function deviation(a, b) {
  if (a.length !== b.length) return Infinity
  let worst = 0
  for (const [i, [x, y, z, front]] of a.entries()) {
    if (front !== b[i][3]) return Infinity
    worst = Math.max(worst, Math.hypot(x - b[i][0], y - b[i][1], z - b[i][2]))
  }
  return worst
}

async function compare(label, pages, previous, editing = false) {
  const tree = state()
  const { pins, turns } = tree.tinsel
  const slots = pins.map((p) => p.slot)
  const expectedLength = tinselPath(growth(tree), tree.tinsel).length
  let path
  await expect
    .poll(
      async () => {
        const frames = await Promise.all(pages.map(snapshot))
        for (const [i, frame] of frames.entries()) {
          if (
            frame?.height !== tree.height ||
            frame.key !== tree.tinselKey ||
            frame.path.length !== expectedLength
          )
            return 'waiting for fitted canvas ' + i
          if (
            !frame.path.every(
              ([x, y, z, front]) => [x, y, z].every(Number.isFinite) && typeof front === 'boolean',
            )
          )
            return 'invalid 3D sample on canvas ' + i
          if (slots.some((slot) => !frame.path[slot][3])) return 'pin behind the crown on canvas ' + i
          if (previous && deviation(frame.path, previous) < 0.05) return 'stale canvas ' + i
          const delta = deviation(frame.path, frames[0].path)
          if (delta > 0.1) return 'canvas ' + i + ' differs by ' + delta
          const expected = editing && i === 0 ? slots : []
          if (
            frame.pins.length !== expected.length ||
            expected.some((slot) => !frame.pins.some((p) => p.slot === slot))
          )
            return 'wrong pinned anchors on canvas ' + i
          const error = Math.max(0, ...frame.pins.map((p) => p.error))
          if (!(error <= 1.5)) return 'anchor shifted ' + error + 'px on canvas ' + i
        }
        path = frames[0].path
        return 'matched'
      },
      {
        message: label + ' / ' + tree.height + 'cm, ' + tree.crown + ', ' + turns + ' turns',
        timeout: 10000,
        intervals: [50, 100, 200],
      },
    )
    .toBe('matched')
  return path
}

async function checkStage(label, home, visitor, previous) {
  const pair = [home, visitor]
  const height = state().height + ' см'
  for (const page of pair) await expect(page.locator('.growth')).toContainText(height)
  const path = await compare(label, pair, previous)
  await home.locator('.growth').click()
  await home.locator('.modal-tree .tinsel-open').click()
  await expect(home.locator('.tinsel-editor')).toBeVisible()
  await compare(label + ' editor', pair, previous, true)
  await home.keyboard.press('Escape')
  await expect(home.locator('.tinsel-editor')).toHaveCount(0)
  await home.waitForFunction(() => !history.state?.wlgOverlay)
  return path
}

// Changing one hook at a constant height, crown and material must invalidate
// an already open guest view. A draft belongs to the owner until Save.
async function rehang(home, visitor, previous) {
  const pattern = state().tinsel
  const { slot } = pattern.pins[0]
  await home.locator('.growth').click()
  await home.locator('.modal-tree .tinsel-open').click()
  const anchor = home.locator('.view .tinsel-anchor[data-fixed][data-slot="' + slot + '"]')
  const start = await anchor.boundingBox()
  await home.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
  await home.mouse.down()
  const { x, y } = pattern.pins[0]
  const hook = home.locator('.view .tinsel-hook:not([data-x="' + x + '"][data-y="' + y + '"])').last()
  await expect(hook).toBeVisible()
  const rect = await hook.boundingBox()
  await home.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2)
  await expect(home.locator('.tinsel-hook[data-match]')).toHaveCount(1)
  await expect
    .poll(async () => {
      const draft = await snapshot(home)
      return draft && deviation(draft.path, previous) > 1
    })
    .toBe(true)
  const shown = await snapshot(home)
  await home.mouse.up()
  await expect(home.locator('.view .tinsel-hook')).toHaveCount(0)
  expect(state().tinsel).toEqual(pattern)
  const released = await snapshot(home)
  expect(deviation(shown.path, released.path), 'the preview is the released drape').toBeLessThan(0.001)
  const guestDraft = await snapshot(visitor)
  expect(deviation(guestDraft.path, previous)).toBeLessThan(0.1)
  await home.locator('.tinsel-save').click()
  await expect(home.locator('.tinsel-editor')).toHaveCount(0)
  await home.waitForFunction(() => !history.state?.wlgOverlay)
  const pins = state().tinsel.pins
  expect(pins).toHaveLength(pattern.pins.length)
  expect(pins[0]).not.toEqual(pattern.pins[0])
  expect(pins[1]).toEqual(pattern.pins[1])
  const saved = await checkStage('one changed pin', home, visitor, previous)
  expect(deviation(shown.path, saved), 'no change of orientation after saving').toBeLessThan(0.001)
  return saved
}

try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  url = 'http://127.0.0.1:' + app.server.address().port
  fixture()
  const home = await view()
  const visitor = await view(true)
  const first = await checkStage('initial', home, visitor)
  const source = await rehang(home, visitor, first)
  const saved = state().tinsel

  const before = state()
  mutate = true
  await home.locator('.actions .emerald').click()
  await expect.poll(() => state().height).toBe(220)
  mutate = false
  expect(state().species).not.toBe(before.species)
  expect(state().color).not.toBe(before.color)
  const taller = await checkStage('mutation on feeding', home, visitor, source)
  const act = await connection(owner)
  // Hold a real readback for several frames during a same-height graft. Only
  // the complete old pose may be visible before the measured new one arrives.
  await home.locator(canvas).evaluate((el) => {
    const gl = el.getContext('webgl2')
    const wait = gl.clientWaitSync
    const before = JSON.stringify(el.tinselPath)
    const probe = (window.graftReadback = { waited: false, jumped: false })
    let start
    gl.clientWaitSync = function (...args) {
      start ??= performance.now()
      if (performance.now() - start < 64) {
        probe.waited = true
        if (!el.dataset.tinselFitted || JSON.stringify(el.tinselPath) !== before) probe.jumped = true
        return this.TIMEOUT_EXPIRED
      }
      delete this.clientWaitSync
      return wait.apply(this, args)
    }
  })
  await graft(act)
  const hybrid = await checkStage('new crown', home, visitor, taller)
  expect(await home.evaluate(() => window.graftReadback)).toEqual({ waited: true, jumped: false })
  expect(state().tinsel).toEqual(saved)

  // A fresh tab uses a different aspect ratio with animation enabled. Check
  // both a cold load of the graft and another live change after it settles.
  const late = await view(true, true)
  const trio = [home, visitor, late]
  const fresh = await compare('late visit', trio, taller)
  expect(deviation(fresh, hybrid)).toBeLessThan(0.1)
  await home.locator('.actions .emerald').click()
  await expect.poll(() => state().height).toBe(230)
  const grown = await compare('feeding after graft', trio, fresh)
  expect(state().tinsel).toEqual(saved)

  // Hold a real HTTP snapshot until the next broadcast. A slower phone
  // should finish its in-flight request and catch up to the latest owner.
  let unblock,
    started = false
  const pause = new Promise((resolve) => {
    unblock = resolve
  })
  const api = '**/api/tree/' + owner.id
  await visitor.route(
    api,
    async (route) => {
      const response = await route.fetch()
      started = true
      await pause
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  try {
    await act({ type: 'buy', key: 'food' })
    await act({ type: 'feed' })
    await expect.poll(() => started).toBe(true)
    for (let i = 0; i < 2; i++) {
      await act({ type: 'buy', key: 'food' })
      await act({ type: 'feed' })
    }
    await compare('successive feeds before release', [home, late], grown)
  } finally {
    unblock()
  }
  const bare = await compare('slow guest catches up', trio, grown)
  // Place the widest glass directly on a visible turn, then lift it off.
  // Never send fitted depths over the socket. Each camera solves its own.
  const [x, y] = bare
    .filter(([x, y, , front]) => front && Math.abs(x) < 9 && y > 26 && y < 62)
    .sort((a, b) => b[2] - a[2])[0]
  const { id } = state().items[0]
  const glass = '.view .hanging[data-ornament="' + id + '"][data-solid="heart"]'
  await act({ type: 'place', id, x: 0.5 + x / 80, y: 1 - y / 100, shape: 'heart' })
  await Promise.all(trio.map((page) => expect(page.locator(glass)).toHaveCount(1)))
  const dressed = await compare('glass contact at three viewports', trio, bare)
  await act({ type: 'remove', id })
  await Promise.all(trio.map((page) => expect(page.locator(glass)).toHaveCount(0)))
  const restored = await compare('glass removed', trio, dressed)
  expect(deviation(restored, bare)).toBeLessThan(0.1)
  expect(state().tinsel).toEqual(saved)
  await visitor.close()
  await late.close()
  await checkCanopies(browser, url, home)
  expect(errors).toEqual([])
  console.log(
    'Tinsel visits passed: mutation, graft, delayed and late visits, successive feeds, physical anchors, glass contact, removal and depth',
  )
} finally {
  for (const client of sockets) client.disconnect()
  await browser.close()
  await app.close()
}
