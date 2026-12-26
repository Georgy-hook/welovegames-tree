// Run against dist. Set WLG_FIR_QA=1 to keep two review frames of the anchor editor on the field.
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { DEFAULT_TINSEL, tinsels } from '../shared/tinsels.mjs'
import { growth } from '../src/tree/growth.js'
import { arrange } from '../src/tree/layout.js'
import { growthScale } from '../src/tree/stages.js'
import { launchGraphics } from './graphics-browser.mjs'
import { pinchTree } from './camera-gestures.mjs'

const browser = await launchGraphics({ args: ['--mute-audio'] })
const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
const { store } = app
const { id, token } = store.login().result
const owner = () => store.me(id)
const errors = []
const captures = process.env.WLG_FIR_QA === '1'

async function visit(url, cookie, mobile = false, path = '', reducedMotion = 'reduce') {
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1152, height: 720 },
    hasTouch: mobile,
    isMobile: mobile,
    reducedMotion,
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
  await expect(page.locator('.modal-bag,.modal-ornament,.tinsel-editor')).toHaveCount(0)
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
const editing = '.game[data-threading] .tinsel-editor'
const anchorButton = '.view .plant button.tinsel-anchor[data-slot]'
const hookButton = '.view .plant button.tinsel-hook[data-x][data-y]'

async function editor(page) {
  await page.locator('.growth').click()
  await page.locator('.modal-tree .tinsel-open').click()
  await expect(page.locator(editing)).toBeVisible()
  await expect(page.locator('.shade')).toHaveCount(0)
  await page.waitForFunction(() => !!history.state?.wlgOverlay)
  return page.locator(editing)
}

async function backToField(page) {
  await expect(page.locator('[data-threading],.tinsel-editor,.shade')).toHaveCount(0)
  await page.waitForFunction(() => !history.state?.wlgOverlay)
  await expect(page.locator('.growth')).toBeVisible()
}

async function checkWidths(page, panel) {
  const size = page.viewportSize()
  for (const [width, height] of [
    [280, 550],
    [320, 568],
    [568, 320],
    [size.width, size.height],
  ]) {
    await page.setViewportSize({ width, height })
    await expect
      .poll(
        () =>
          panel.evaluate((el) => {
            const box = el.getBoundingClientRect()
            return Math.max(el.scrollWidth - el.clientWidth, -box.left, box.right - innerWidth)
          }),
        { message: 'Editor width ' + width },
      )
      .toBeLessThan(3)
  }
}

async function chooseAnchor(page, touch) {
  const anchor = page.locator(anchorButton).first()
  await expect(anchor).toBeInViewport()
  const slot = Number(await anchor.getAttribute('data-slot'))
  if (touch) await anchor.tap()
  else {
    const rect = await anchor.boundingBox()
    const x = rect.x + rect.width / 2,
      y = rect.y + rect.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 10, y, { steps: 2 })
  }
  const hook = page.locator(hookButton).first()
  await expect(hook).toBeInViewport()
  if (captures) await page.screenshot({ path: 'work/trees/' + (touch ? 'mobile' : 'desktop') + '.png' })
  const pin = await hook.evaluate(({ dataset }) => ({ x: Number(dataset.x), y: Number(dataset.y) }))
  if (touch) await hook.tap()
  else {
    const rect = await hook.boundingBox()
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2, { steps: 5 })
    await page.mouse.up()
  }
  await expect(page.locator(anchorButton + '[data-slot="' + slot + '"]')).toHaveAttribute('data-fixed')
  return { slot, ...pin }
}

async function styleOnTree(page, key) {
  const canvas = page.locator(rope)
  await expect(canvas).toHaveAttribute('data-tinsel-key', key)
}

async function seeGuest(url, key) {
  const guest = await visit(url, store.login().result.token, true, '/?tree=' + id)
  await expect(guest.locator('.view')).toHaveAttribute('data-view', id)
  await expect(guest.locator('.view .winter-star')).toHaveAttribute('data-solid', 'gold')
  if (key) await styleOnTree(guest, key)
  else await expect(guest.locator('.view canvas[data-tinsel]')).toHaveCount(0)
  await expect(guest.locator('.view button.hanging[aria-keyshortcuts~="F2"]')).toHaveCount(0)
  await guest.locator('.growth').tap()
  await expect(guest.locator('.modal-tree')).toBeVisible()
  await expect(guest.locator('.tinsel-open')).toHaveCount(0)
  await guest.close()
}

const choice = (key) => '[data-tinsel-choice="' + key + '"]'
const shelf = '.shelves button[data-shelf="tinsel"]'
async function openBag(page, key) {
  await page.locator('.shortcut.bag').tap()
  const bag = page.locator('.modal-bag')
  await bag.locator(shelf).tap()
  await bag.locator(choice(key)).tap()
  return bag
}

async function equip(page, bag, key, pattern) {
  const snapshot = owner()
  const card = bag.locator(choice(key))
  if ((await card.getAttribute('aria-pressed')) !== 'true') await card.tap()
  await expect(card).toHaveAttribute('aria-pressed', 'true')
  // Browsing the wardrobe should neither charge the player nor equip an item.
  expect(owner().tinselKey).toBe(snapshot.tinselKey)
  expect(owner().tinselHidden).toBe(snapshot.tinselHidden)
  await bag.locator('[data-tinsel-equip="' + key + '"]').tap()
  await expect(card).toHaveAttribute('data-equipped')
  expect(owner()).toMatchObject({ tinselKey: key, tinselHidden: false, coins: snapshot.coins })
  expect(owner().tinsel).toEqual(pattern)
}

async function shop(page, pattern, style) {
  const { key, price } = style
  const snapshot = owner()
  expect(snapshot.coins).toBeGreaterThanOrEqual(price)
  await page.locator('.market').tap()
  const market = page.locator('.modal-shop')
  await market.locator(shelf).tap()
  const card = market.locator(choice(key))
  await card.tap()
  await expect(card).toHaveAttribute('aria-pressed', 'true')
  await expect(card).not.toHaveAttribute('data-owned')
  // Preview an unowned style on the real pattern. The source canvas and
  // its confirmed hooks must remain unchanged, including on comparison.
  await market.locator('[data-trim-try="' + key + '"]').tap()
  const draft = page.locator('.fir-portrait canvas[data-tinsel]')
  await expect(draft).toHaveAttribute('data-tinsel-key', key)
  await expect(draft).toHaveAttribute('data-tinsel', String(pattern.turns))
  await expect(page.locator('.view canvas[data-tinsel]')).toHaveAttribute(
    'data-tinsel-key',
    snapshot.tinselKey,
  )
  await page.locator('[data-trim-compare]').tap()
  await expect(draft).toHaveAttribute('data-tinsel-key', snapshot.tinselKey)
  await page.locator('[data-trim-back]').tap()
  await expect(card).toHaveAttribute('aria-pressed', 'true')
  expect(owner().coins).toBe(snapshot.coins)
  expect(owner().tinsel).toEqual(pattern)
  const buy = market.locator('[data-tinsel-buy="' + key + '"]')
  await buy.tap()
  const goToBag = market.locator('[data-tinsel-bag="' + key + '"]')
  await expect(goToBag).toBeVisible()
  expect(owner().coins).toBe(snapshot.coins - price)
  expect(owner().tinsels.filter((k) => k === key)).toHaveLength(1)
  expect(owner().tinselKey).toBe(snapshot.tinselKey)
  expect(owner().tinsel).toEqual(pattern)
  await expect(buy).toHaveCount(0)
  await goToBag.tap()
  const bag = page.locator('.modal-bag')
  await expect(bag.locator(choice(key))).toHaveAttribute('aria-pressed', 'true')
  await equip(page, bag, key, pattern)
  await bag.locator('.close').click()
  await backToField(page)
  await styleOnTree(page, key)
}

async function hideAndRestore(page, key, pattern) {
  const panel = await editor(page)
  await panel.locator('.tinsel-remove').tap()
  await backToField(page)
  expect(owner().tinselHidden).toBe(true)
  expect(owner().tinsel).toEqual(pattern)
  await expect(page.locator('.view canvas[data-tinsel]')).toHaveCount(0)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await stage(page, 880, 5)
  await expect(page.locator('.view canvas[data-tinsel]')).toHaveCount(0)
  const bag = await openBag(page, key)
  await equip(page, bag, key, pattern)
  await bag.locator('.close').click()
  await backToField(page)
  await styleOnTree(page, key)
}

// Check every frame, since a delayed light catches up once the camera settles.
async function lightZoom(page) {
  const view = page.locator('.view')
  const canvas = view.locator('.winter-fir canvas')
  await expect(view.locator('.winter-bulb:not([data-covered])').first()).toBeVisible()
  const monitor = await canvas.evaluateHandle((tree) => {
    const bulbs = tree.parentElement.querySelectorAll('.winter-bulb')
    const widths = new Set()
    let error = 0
    let frame
    function measure() {
      const box = tree.getBoundingClientRect()
      widths.add(Math.round(box.width))
      for (const bulb of bulbs) {
        if (bulb.hasAttribute('data-covered')) continue
        const r = bulb.getBoundingClientRect()
        const dx = r.left + r.width / 2 - box.left - (box.width * bulb.dataset.x) / 100
        const dy = r.top + r.height / 2 - box.top - (box.height * bulb.dataset.y) / 100
        error = Math.max(error, Math.hypot(dx, dy))
      }
      frame = requestAnimationFrame(measure)
    }
    measure()
    return () => {
      cancelAnimationFrame(frame)
      return { error, sizes: widths.size }
    }
  })
  await pinchTree(page)
  await pinchTree(page, false)
  await page.setViewportSize({ width: 1152, height: 720 })
  await view.locator('.plant').hover()
  for (const delta of [-240, -240, 120, -240]) await page.mouse.wheel(0, delta)
  await expect(view).toHaveAttribute('data-detail')
  await expect(view).not.toHaveAttribute('data-camera')
  await view.press('0')
  await expect(view).not.toHaveAttribute('data-detail')
  await page.setViewportSize({ width: 390, height: 844 })
  const { error, sizes } = await monitor.evaluate((stop) => stop())
  await monitor.dispose()
  expect(sizes).toBeGreaterThan(3)
  expect(error, 'Maximum light displacement in CSS pixels').toBeLessThan(0.5)
  console.log('Bulb alignment during zoom, distinct widths and maximum error in CSS px', sizes, error)
}

// Exercise the real GPU strand with motion enabled, separate from the reduced-motion flows.
async function movingStrand(url) {
  const { id, token } = store.login().result
  store.reward(id, 5000)
  store.act(id, { type: 'buyTinsel', key: 'peppermint' })
  store.act(id, { type: 'buyTinsel', key: 'pearl' })
  const style = { turns: 4, phase: 122, sag: 58 }
  store.act(id, { type: 'tinsel', key: 'peppermint', ...style })
  const page = await visit(url, token, true, '', 'no-preference')
  const q = (s) => page.locator(s)
  const one = (s) => q(s).first()
  const click = async (s) => one(s).click({ timeout: 3000 })

  const meter = one('.growth')
  await expect(q('.camera,.tree-pan,.tinsel-quick')).toHaveCount(0)
  const gl = one('.view canvas')
  await expect(gl).toHaveAttribute('data-tinsel-key', 'peppermint')
  await lightZoom(page)
  const sizes = [
    [280, 550],
    [320, 568],
    [360, 780],
    [390, 844],
    [480, 520],
    [415, 278],
    [568, 320],
    [844, 390],
    [650, 450],
    [980, 490],
    [1024, 600],
    [1366, 768],
    [1600, 900],
  ]
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(100)
    const fit = await meter.evaluate((el) => {
      const buttons = [el, ...document.querySelectorAll('.actions button')]
      return buttons.flatMap((node) => {
        const b = node.getBoundingClientRect()
        const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)
        return !b.width || !b.height || node.contains(hit) ? [] : [[node.className, hit?.className]]
      })
    })
    expect(fit, 'Overlap with the growth meter ' + width + '×' + height).toEqual([])
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await meter.tap()
  await one('.modal-tree .tinsel-open').tap()
  await q('.tinsel-editor').waitFor()
  const first = one(anchorButton)
  await expect(first).toBeVisible()
  await expect(gl).not.toHaveAttribute('data-tinsel-physics', '')
  const baseline = await gl.evaluate((c) => c.tinselPath.map((p) => [p.x, p.y, p.z]))
  const point = await first.boundingBox()
  const slot = Number(await first.getAttribute('data-slot'))
  const touch = await page.context().newCDPSession(page)
  const send = (type, ...touchPoints) => touch.send('Input.dispatchTouchEvent', { type, touchPoints })
  await send('touchStart', { x: point.x + point.width / 2, y: point.y + point.height / 2, id: 1 })
  await expect(one('.tinsel-hook')).toBeVisible()
  const goal = await one(hookButton).boundingBox()
  const target = await one('.tinsel-hook').evaluate((e) => e.dataset)
  await send('touchMove', { x: goal.x + goal.width / 2, y: goal.y + goal.height / 2, id: 1 })
  await expect(one('.tinsel-hook[data-match]')).toBeVisible()
  await expect
    .poll(() =>
      gl.evaluate(
        (c, { baseline, slot }) => {
          const p = c.tinselPath[slot]
          return Math.hypot(p.x - baseline[slot][0], p.y - baseline[slot][1])
        },
        { baseline, slot },
      ),
    )
    .toBeGreaterThan(5)
  await send('touchEnd')
  await expect(one('.tinsel-anchor[data-fixed]')).toBeVisible()
  await touch.detach()
  // A locked point must settle immediately, but the adjacent section keeps moving.
  const result = await gl.evaluate(async (c, slot) => {
    const readings = []
    const start = performance.now()
    do {
      const p = c.tinselPath[slot],
        neighbor = c.tinselPath[slot + 4]
      readings.push([
        p.x,
        p.y,
        p.z,
        neighbor.x,
        neighbor.y,
        neighbor.z,
        c.hasAttribute('data-tinsel-physics'),
      ])
      await new Promise((resolve) => setTimeout(resolve, 30))
    } while (performance.now() - start < 3200 && (readings.length < 5 || readings.at(-1)[6]))
    return [
      readings.filter((x) => x[6]).length,
      readings.at(-1)[6],
      new Set(readings.map((p) => p.slice(0, 2).join(','))).size,
      new Set(readings.map((p) => p.slice(3, 6).join(','))).size,
    ]
  }, slot)
  expect(result[0]).toBeGreaterThan(1)
  expect(result[1]).toBe(false)
  expect(result[2]).toBeLessThanOrEqual(2)
  expect(result[3]).toBeGreaterThan(3)
  const next = q('.thread-arrow').last()
  await next.tap()
  await expect(gl).toHaveAttribute('data-tinsel-key', 'pearl')
  await expect(one('.tinsel-anchor[data-fixed]')).toHaveAttribute('data-slot', String(slot))
  const pearl = () => gl.evaluate((c) => c.tinselPath.map(({ x, y, z, front }) => [x, y, z, front]))
  const previewPearls = await pearl()
  await click('.tinsel-save')
  await q('.tinsel-editor').waitFor({ state: 'hidden' })
  await expect(gl).not.toHaveAttribute('data-tinsel-physics', '')
  expect(await pearl()).toEqual(previewPearls)
  expect(store.me(id).tinsel.pins).toEqual([{ slot, x: Number(target.x), y: Number(target.y) }])
  await page.getByRole('button', { name: 'Общая', exact: true }).tap()
  await q('.view[data-view=world]').waitFor()
  await click('.shortcut.bag')
  await click('.modal-bag [data-shelf=tinsel]')
  await click('[data-tinsel-choice=pearl]')
  await click('[data-tinsel-edit=pearl]')
  await expect(gl).toHaveAttribute('data-tinsel-key', 'pearl')
  await expect(q('.view')).toHaveAttribute('data-view', 'my')
  await expect(one('.tinsel-anchor[data-fixed]')).toHaveAttribute('data-slot', String(slot))
  await click('.tinsel-cancel')
  await page.waitForFunction(() => !history.state?.wlgOverlay)
  await page.reload()
  await expect(gl).toHaveAttribute('data-tinsel-key', 'pearl')
  await expect(gl).toHaveAttribute('data-tinsel-fitted', String(store.me(id).height))
  await expect(gl).not.toHaveAttribute('data-tinsel-physics', '')
  expect(await pearl()).toEqual(previewPearls)
  await page.close()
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
  // Editing changes hit testing without changing the 3D mounts. A replaced
  // button would paint the flat fallback over the already rendered glass.
  async function checkGlass(inert) {
    const star = desktop.locator('.view .winter-star')
    const ball = desktop.locator('.view .hanging')
    await expect(star).toHaveAttribute('data-solid', 'gold')
    await expect(ball).toHaveAttribute('data-solid', 'round')
    await expect(star.locator('.topper-art')).toBeHidden()
    await expect(ball.locator('.bauble-glass')).toBeHidden()
    for (const target of [star, ball]) await expect(target).toHaveJSProperty('inert', inert)
  }
  const panel = await editor(desktop)
  await checkGlass(true)
  await expect(panel.locator('.tinsel-settings')).toBeHidden()
  await checkWidths(desktop, panel)
  await checkGlass(true)
  await panel.locator('.tinsel-pattern').click()
  await panel.locator('.tinsel-shuffle').click()
  const chosen = { turns: 3, sag: 45, phase: 110 }
  for (const [key, value] of Object.entries(chosen))
    await panel.locator('input[name="' + key + '"]').fill(String(value))
  await desktop.keyboard.press('Escape')
  await expect(panel.locator('.tinsel-settings')).toBeHidden()
  await panel.locator('.tinsel-save').click()
  await backToField(desktop)
  await checkGlass(false)
  await styleOnTree(desktop, DEFAULT_TINSEL)
  expect(owner().tinsel).toEqual(chosen)

  // A drag previews the edited strand on the tree. Browser Back must discard
  // the change and restore the HUD without leaving the current page.
  await editor(desktop)
  await chooseAnchor(desktop, false)
  expect(owner().tinsel).toEqual(chosen)
  await desktop.goBack()
  await backToField(desktop)
  await checkGlass(false)
  expect(owner().tinsel).toEqual(chosen)
  await styleOnTree(desktop, DEFAULT_TINSEL)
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
  const mobilePanel = phone.locator(editing)
  await expect(mobilePanel).toBeVisible()
  await mobilePanel.locator('.tinsel-pattern').tap()
  await expect(mobilePanel.locator('input[name=turns]')).toHaveValue('3')
  await checkWidths(phone, mobilePanel)
  await phone.keyboard.press('Escape')
  await expect(mobilePanel.locator('.tinsel-settings')).toBeHidden()
  await phone.keyboard.press('Escape')
  await backToField(phone)
  const saved = owner().tinsel
  await phone.reload({ waitUntil: 'domcontentloaded' })
  await styleOnTree(phone, DEFAULT_TINSEL)
  expect(owner().tinsel).toEqual(saved)

  // Branches are seed-dependent. Select a real point on this tree rather
  // than passing hand-written coordinates to the server.
  const pinPanel = await editor(phone)
  const pin = await chooseAnchor(phone, true)
  expect(owner().tinsel).toEqual(saved)
  await pinPanel.locator('.tinsel-save').tap()
  await backToField(phone)
  const pinned = { ...saved, pins: [pin] }
  expect(owner().tinsel).toEqual(pinned)
  await phone.reload({ waitUntil: 'domcontentloaded' })
  await styleOnTree(phone, DEFAULT_TINSEL)
  expect(owner().tinsel).toEqual(pinned)
  await pressRope(phone, 'hook')
  await expect.poll(() => owner().tinsel.pins).not.toEqual(pinned.pins)
  expect(owner().tinsel.phase).toBe(pinned.phase)
  await expect(phone.locator('.view .tinsel-guide')).toHaveCount(0)

  const pattern = owner().tinsel
  expect(pattern.pins.length).toBeGreaterThan(0)
  const initialCoins = owner().coins
  // Exercise all three physical materials. A new look must reuse the hooks
  // of the current player without affecting the shared copy.
  const ribbon = tinsels.find((s) => s.kind === 'ribbon')
  const beads = tinsels.find((s) => s.kind === 'beads')
  await shop(phone, pattern, ribbon)
  await shop(phone, pattern, beads)
  const bag = await openBag(phone, DEFAULT_TINSEL)
  await equip(phone, bag, DEFAULT_TINSEL, pattern)
  await equip(phone, bag, ribbon.key, pattern)
  await bag.locator('.close').tap()
  await backToField(phone)
  await styleOnTree(phone, ribbon.key)
  await seeGuest(url, ribbon.key)
  await hideAndRestore(phone, ribbon.key, pattern)
  const collection = await openBag(phone, ribbon.key)
  await collection.locator('[data-tinsel-hide]').tap()
  await expect.poll(() => owner().tinselHidden).toBe(true)
  await collection.locator('.close').tap()
  await backToField(phone)
  await expect(phone.locator('.view canvas[data-tinsel]')).toHaveCount(0)
  await seeGuest(url, null)
  expect(owner().tinsel).toEqual(pattern)
  expect(owner().coins).toBe(initialCoins - ribbon.price - beads.price)
  expect(store.world().items).toEqual([copy])
  await phone.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
      return kind === 'webgl2' ? null : original.call(this, kind, ...args)
    }
  })
  await phone.reload({ waitUntil: 'domcontentloaded' })
  const basic = await editor(phone)
  await expect(basic.locator('[role=status]')).toBeVisible()
  await expect(phone.locator(anchorButton)).toHaveCount(0)
  await expect(basic.locator('.tinsel-save')).toBeEnabled()
  await phone.close()
  await movingStrand(url)
  expect(errors).toEqual([])
  console.log(
    'Growth, gifts, hold, cancel, touch drag, strand inertia, anchor editor, shop, bag, guests, shared tree and fallback passed',
  )
} finally {
  await browser.close()
  await app.close()
}
