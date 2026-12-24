// Run against dist. Set WLG_FIR_QA=1 to keep just four cropped review frames.
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { growth } from '../src/tree/growth.js'
import { arrange } from '../src/tree/layout.js'
import { growthScale } from '../src/tree/stages.js'
import { launchGraphics } from './graphics-browser.mjs'

const browser = await launchGraphics({ args: ['--mute-audio'] })
const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
const { store } = app
const { id, token } = store.login().result
const owner = () => store.me(id)
const errors = []
const captures = process.env.WLG_FIR_QA === '1'

async function visit(url, cookie, mobile = false, path = '') {
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1152, height: 720 },
    hasTouch: mobile,
    isMobile: mobile,
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(7500)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.context().addCookies([{ name: 'wlgtree', value: cookie, url, httpOnly: true }])
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === url ? route.continue() : route.abort(),
  )
  await page.addInitScript(() => {
    localStorage.setItem('lang', 'ru')
    localStorage.setItem('giftSound', 'off')
    localStorage.setItem('paradeMode', 'off')
  })
  await page.goto(url + path)
  await page.locator('.view .plant').waitFor()
  await page.locator('.offline').waitFor({ state: 'hidden' })
  return page
}

async function frame(page, name, selector = '.view .plant') {
  if (!captures) return
  const rect = await page.locator(selector).boundingBox()
  const viewport = page.viewportSize()
  const x = Math.max(0, Math.floor(rect.x) - 16)
  const y = Math.max(0, Math.floor(rect.y) - 16)
  const width = Math.min(viewport.width, Math.ceil(rect.x + rect.width) + 16) - x
  const height = Math.min(viewport.height, Math.ceil(rect.y + rect.height) + 16) - y
  await page.screenshot({ path: 'work/trees/' + name + '.png', clip: { x, y, width, height } })
}

async function stage(page, height, gifts) {
  const view = page.locator('.view')
  await expect(view).toHaveAttribute('data-view', 'my')
  await expect(page.locator('.growth')).toContainText(height + ' см')
  await expect(view.locator('.winter-fir:not([data-waiting])')).toHaveAttribute('data-presents', 'solid')
  await expect(view.locator('.winter-star')).toHaveAttribute('data-solid', 'gold')
  await expect(view.locator('.plant button[data-present]')).toHaveCount(gifts)
  // Fit relative to the available field, including a narrow phone.
  await expect
    .poll(() =>
      view.evaluate((el) => {
        const fit = Math.min(el.clientHeight * 0.965, (el.clientWidth * 0.99) / 0.8)
        return el.querySelector('.plant').getBoundingClientRect().height / fit
      }),
    )
    .toBeCloseTo(growthScale(height), 2)
  expect(owner().height).toBe(height)
}

// Cross a threshold using the real button. Skip dozens of unrelated requests
// between thresholds by feeding the isolated player while the page is closed.
function growTo(height) {
  for (let h = owner().height; h < height; h += 10) {
    store.act(id, { type: 'buy', key: 'food' })
    store.act(id, { type: 'feed' })
  }
}
function mounted() {
  return owner().items.filter((item) => item.x != null)
}
async function drag(page, mode) {
  const [before] = mounted()
  const me = owner()
  const layout = arrange(me.items, me.height, before, growth(me, { lights: false }))
  const destination = layout.nearest({ x: 0.5, y: layout.start.y > 0.5 ? 0.32 : 0.72 })
  const view = page.locator('.view')
  const toy = view.locator('button.hanging[data-ornament="' + before.id + '"]')
  await expect(toy).toHaveAttribute('data-solid', 'round')
  const rect = await toy.boundingBox()
  const box = await view.locator('.plant').boundingBox()
  const x = rect.x + rect.width / 2,
    y = rect.y + rect.height / 2
  // The press may hit the rim rather than the centre of the physical hook.
  const dx = (destination.x - layout.start.x) * box.width
  const dy = (destination.y - layout.start.y) * box.height
  const touch = mode === 'touch' && (await page.context().newCDPSession(page))
  const send = (type, ...touchPoints) => touch.send('Input.dispatchTouchEvent', { type, touchPoints })
  if (touch) await send('touchStart', { x, y, id: 1 })
  else {
    await page.mouse.move(x, y)
    await page.mouse.down()
  }
  await expect(view.locator('.plant')).toHaveAttribute('data-holding', '')
  if (touch) await send('touchMove', { x: x + dx, y: y + dy, id: 1 })
  else await page.mouse.move(x + dx, y + dy, { steps: 4 })
  await expect(view.locator('.hanging.preview[data-offered]')).toBeVisible()
  expect(mounted()).toEqual([before])
  if (mode === 'cancel') await page.keyboard.press('Escape')
  if (touch) {
    await send('touchEnd')
    await touch.detach()
  } else await page.mouse.up()
  await expect(view.locator('.hanging.preview')).toHaveCount(0)
  await expect(toy).toHaveAttribute('data-solid', 'round')
  await expect(page.locator('.modal-bag,.modal-ornament,.modal-tinsel')).toHaveCount(0)
  if (mode === 'cancel') {
    expect(mounted()).toEqual([before])
    return
  }
  await expect
    .poll(() => {
      const [item] = mounted()
      return Math.hypot(item.x - destination.x, item.y - destination.y)
    })
    .toBeLessThan(0.055)
  expect(mounted()).toEqual([expect.objectContaining({ id: before.id, shape: 'round', shared: true })])
  expect(owner().items).toHaveLength(me.items.length)
}

// Pick a visible front loop from the rendered mesh. A fixed coordinate can
// land in empty space on a narrow crown, on a toy, or behind the trunk.
async function ropePoint(page) {
  return page.locator('.view .plant').evaluate((root) => {
    const field = root.getBoundingClientRect()
    const buttons = Array.from(root.querySelectorAll('button'), (b) => b.getBoundingClientRect())
    const points = root.querySelector('canvas').tinselPath
    for (const point of points) {
      if (point.z < 6 || Math.abs(point.x) < 5 || point.y < 29 || point.y > 70) continue
      const x = field.left + (0.5 + point.x / 80) * field.width
      const y = field.top + (1 - point.y / 100) * field.height
      if (document.elementFromPoint(x, y) !== root) continue
      if (buttons.some((r) => Math.hypot(x - r.x - r.width / 2, y - r.y - r.height / 2) < 26)) continue
      return { x, y, dx: point.x > 0 ? -31 : 31 }
    }
    throw new Error('No accessible segment on the front of the tinsel')
  })
}
async function pressRope(page, shift) {
  const { x, y, dx } = await ropePoint(page)
  const session = await page.context().newCDPSession(page)
  const send = (type, ...touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints })
  await send('touchStart', { x, y, id: 1 })
  await expect(page.locator('.view .plant')).toHaveAttribute('data-holding', '')
  if (shift === 'hook') {
    const hints = page.locator('.view .plant .tinsel-guide')
    await expect(hints.first()).toBeVisible()
    const where = await hints.evaluateAll(
      (list, { x, y }) =>
        list
          .map((h) => {
            const r = h.getBoundingClientRect()
            return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
          })
          .sort((a, b) => Math.hypot(b.x - x, b.y - y) - Math.hypot(a.x - x, a.y - y))[0],
      { x, y },
    )
    await send('touchMove', { ...where, id: 1 })
    await expect(page.locator('.view .tinsel-guide[data-match]')).toHaveCount(1)
  } else if (shift) await send('touchMove', { x: x + dx, y, id: 1 })
  await send('touchEnd')
  await session.detach()
}

const rope = '.view .winter-fir canvas[data-tinsel="3"]'
async function editor(page) {
  await page.locator('.growth').click()
  await page.locator('.modal-tree .tinsel-open').click()
  return page.locator('.modal-tinsel')
}

try {
  if (captures) await mkdir('work/trees', { recursive: true })
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  store.reward(id, 5000)
  store.act(id, { type: 'buy', key: 'food' })
  const start = await visit(url, token)
  expect(growthScale(110)).toBeCloseTo(0.34)
  await stage(start, 110, 0)
  expect(
    await start.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .some((entry) => new URL(entry.name).pathname === '/tree/presents.glb'),
    ),
  ).toBe(false)
  await frame(start, 'first')
  for (const h of [120, 130, 140, 150]) {
    await start.locator('.actions .emerald').click()
    await stage(start, h, h === 150 ? 1 : 0)
  }
  await start.close()
  growTo(870)
  store.act(id, { type: 'buy', key: 'food' })
  const toy = store.act(id, { type: 'buy', key: 'toy1' }).result
  store.act(id, { type: 'place', id: toy.id, x: 0.5, y: 0.5, shape: 'round' })
  store.act(id, { type: 'share', id: toy.id })
  const [copy] = store.world().items
  const desktop = await visit(url, token)
  await stage(desktop, 870, 4)
  await desktop.locator('.actions .emerald').click()
  await stage(desktop, 880, 5)
  await drag(desktop, 'cancel')
  await drag(desktop, 'mouse')
  expect(store.world().items).toEqual([copy])
  const panel = await editor(desktop)
  const initial = desktop.viewportSize()
  for (const [width, height] of [
    [280, 550],
    [320, 568],
    [568, 320],
    [1152, 720],
  ]) {
    await desktop.setViewportSize({ width, height })
    const dialog = panel.locator('.dialog')
    await expect
      .poll(
        () =>
          dialog.evaluate((el) =>
            Math.max(el.scrollWidth - el.clientWidth, el.getBoundingClientRect().right - innerWidth),
          ),
        { message: 'Editor width ' + width },
      )
      .toBeLessThan(3)
  }
  await desktop.setViewportSize(initial)
  await panel.locator('.tinsel-shuffle').click()
  const chosen = { turns: 3, sag: 45, phase: 110 }
  for (const [key, value] of Object.entries(chosen))
    await panel.locator('input[name="' + key + '"]').fill(String(value))
  await panel.locator('.tinsel-save').click()
  await expect(panel).toBeHidden()
  await expect(desktop.locator(rope)).toHaveCount(1)
  expect(owner().tinsel).toMatchObject(chosen)
  await frame(desktop, 'adult')
  await desktop.getByRole('button', { name: 'Общая', exact: true }).click()
  await expect(desktop.locator('.view')).toHaveAttribute('data-view', 'world')
  await expect(desktop.locator('.view canvas[data-tinsel]')).toHaveCount(0)
  const target = desktop.locator('.view button.hanging')
  await expect(target).toHaveAttribute('data-ornament', copy.id)
  await expect(target).toHaveAttribute('data-solid', 'round')
  const bounds = await target.boundingBox()
  await desktop.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
  await desktop.mouse.down()
  await desktop.mouse.move(bounds.x + bounds.width / 2, bounds.y - 36, { steps: 4 })
  await expect(desktop.locator('.view[data-dragging],.plant[data-holding]')).toHaveCount(0)
  await desktop.mouse.up()
  expect(store.world().items).toEqual([copy])
  await desktop.getByRole('button', { name: 'Моя ёлка', exact: true }).click()
  await expect(desktop.locator(rope)).toHaveCount(1)
  await desktop.close()

  const phone = await visit(url, token, true)
  await stage(phone, 880, 5)
  await expect(phone.locator(rope)).toHaveCount(1)
  await drag(phone, 'touch')
  await pressRope(phone, true)
  await expect.poll(() => owner().tinsel.phase).not.toBe(chosen.phase)
  expect(owner().tinsel.turns).toBe(3)
  await pressRope(phone, false)
  const mobilePanel = phone.locator('.modal-tinsel .dialog')
  await expect(mobilePanel).toBeVisible()
  expect(await mobilePanel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(3)
  await expect(mobilePanel.locator('input[name=turns]')).toHaveValue('3')
  await frame(phone, 'panel', '.modal-tinsel .dialog')
  await phone.keyboard.press('Escape')
  await expect(mobilePanel).toBeHidden()
  const saved = owner().tinsel
  await phone.waitForFunction(() => !history.state?.wlgOverlay)
  await phone.reload({ waitUntil: 'domcontentloaded' })
  await expect(phone.locator(rope)).toHaveCount(1)
  expect(owner().tinsel).toEqual(saved)
  // Free branches depend on the crown and seed. Tap an actual suggested hook
  // on the phone and verify that editing a draft does not publish it.
  const pinPanel = await editor(phone)
  await pinPanel.locator('.tinsel-pins').tap()
  const anchor = pinPanel.locator('button.tinsel-anchor[data-slot]').first()
  const slot = Number(await anchor.getAttribute('data-slot'))
  await anchor.tap()
  for (const [width, height] of [
    [280, 550],
    [320, 568],
    [568, 320],
    [390, 844],
  ]) {
    await phone.setViewportSize({ width, height })
    await expect
      .poll(() => mobilePanel.evaluate((el) => el.scrollWidth - el.clientWidth), {
        message: 'Pins width ' + width,
      })
      .toBeLessThan(3)
  }
  const hook = pinPanel.locator('button.tinsel-hook[data-x][data-y]').first()
  await expect(hook).toBeVisible()
  await frame(phone, 'pins', '.modal-tinsel .dialog')
  const pin = await hook.evaluate(({ dataset }) => ({ x: Number(dataset.x), y: Number(dataset.y) }))
  await hook.tap()
  expect(owner().tinsel).toEqual(saved)
  await pinPanel.locator('.tinsel-save').tap()
  await expect(pinPanel).toBeHidden()
  const pinned = { ...saved, pins: [{ slot, ...pin }] }
  expect(owner().tinsel).toEqual(pinned)
  await phone.waitForFunction(() => !history.state?.wlgOverlay)
  await phone.reload({ waitUntil: 'domcontentloaded' })
  await expect(phone.locator(rope)).toHaveCount(1)
  expect(owner().tinsel).toEqual(pinned)
  const guest = await visit(url, store.login().result.token, true, '/?tree=' + id)
  await expect(guest.locator('.view')).toHaveAttribute('data-view', id)
  await expect(guest.locator(rope)).toHaveCount(1)
  await expect(guest.locator('.view button.hanging')).toHaveCount(0)
  await guest.locator('.growth').tap()
  await expect(guest.locator('.modal-tree')).toBeVisible()
  await expect(guest.locator('.tinsel-open')).toHaveCount(0)
  await guest.close()
  await pressRope(phone, 'hook')
  await expect.poll(() => owner().tinsel.pins).not.toEqual(pinned.pins)
  expect(owner().tinsel.phase).toBe(pinned.phase)
  await expect(phone.locator('.view .tinsel-guide')).toHaveCount(0)
  await (await editor(phone)).locator('.tinsel-remove').tap()
  await expect(mobilePanel).toBeHidden()
  await expect.poll(() => owner().tinsel.turns).toBe(0)
  await expect(phone.locator('.view canvas[data-tinsel]')).toHaveCount(0)
  await phone.waitForFunction(() => !history.state?.wlgOverlay)
  await phone.reload({ waitUntil: 'domcontentloaded' })
  await stage(phone, 880, 5)
  await expect(phone.locator('.view canvas[data-tinsel]')).toHaveCount(0)
  expect(store.world().items).toEqual([copy])
  await phone.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
      return kind === 'webgl2' ? null : original.call(this, kind, ...args)
    }
  })
  await phone.reload({ waitUntil: 'domcontentloaded' })
  const basic = await editor(phone)
  await expect(basic.locator('.tinsel-preview [role=status]')).toBeVisible()
  await expect(basic.locator('.tinsel-pins')).toBeDisabled()
  await expect(basic.locator('.tinsel-anchor')).toHaveCount(0)
  await expect(basic.locator('.tinsel-save')).toBeEnabled()
  await phone.close()
  expect(errors).toEqual([])
  console.log(
    'Growth, gifts, hold, cancel, touch drag, tinsel anchors, persistence, visitors and shared tree passed',
  )
} finally {
  await browser.close()
  await app.close()
}
