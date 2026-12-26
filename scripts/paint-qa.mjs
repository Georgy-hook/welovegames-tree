// Run after a build. The shop and the two accounts use only a local in-memory game.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import sharp from 'sharp'
import { createGameServer } from '../server/app.mjs'
import { BAG_CAPACITY } from '../shared/limits.mjs'
import { isPaint, paintUrl } from '../shared/paint.mjs'
import { launchGraphics } from './graphics-browser.mjs'

const game = createGameServer({ dbPath: ':memory:', twitch: () => false, extras: [] })
const browser = await launchGraphics({ args: ['--mute-audio'] })
const errors = []

// Drop only the first purchase acknowledgement. The real server still commits
// the debit, delivers the inventory and answers the receipt lookup on reload.
async function loseReceipt(page) {
  const seen = { purchases: [], receipts: [], dropped: false }
  await page.routeWebSocket(/socket\.io/, (client) => {
    const server = client.connectToServer()
    let ack
    client.onMessage((packet) => {
      const event = /^42(\d+)(\[.*\])$/.exec(packet)
      if (event) {
        const [type, action] = JSON.parse(event[2])
        if (type === 'act' && action.type === 'paint') {
          if (!seen.purchases.length) ack = '43' + event[1] + '['
          seen.purchases.push(action.requestId)
        } else if (type === 'paint:receipt') seen.receipts.push(action)
      }
      server.send(packet)
    })
    server.onMessage((packet) => {
      if (ack && packet.startsWith(ack)) {
        seen.dropped = true
        ack = null
      } else client.send(packet)
    })
  })
  return seen
}

// Read the transparent layer only. All edits come from real mouse or touch input.
async function fingerprint(canvas) {
  return canvas.evaluate(async (el) => {
    const data = el.getContext('2d').getImageData(0, 0, el.width, el.height).data
    const center = 4 * (Math.floor(el.height / 2) * el.width + Math.floor(el.width / 2))
    return {
      center: Array.from(data.subarray(center, center + 4)),
      hash: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data))),
    }
  })
}

async function stroke(page, canvas, mobile) {
  await canvas.scrollIntoViewIfNeeded()
  await expect(canvas).toBeInViewport({ ratio: 0.98 })
  const box = await canvas.boundingBox()
  const x = box.x + box.width * 0.3
  const y = box.y + box.height * 0.5
  const end = box.x + box.width * 0.7
  if (mobile) {
    const touch = await page.context().newCDPSession(page)
    try {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: end, y }] })
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } finally {
      await touch.detach()
    }
  } else {
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(end, y, { steps: 6 })
    await page.mouse.up()
  }
}

async function checkTree(page, item) {
  const toy = page.locator('.view [data-ornament="' + item.id + '"]')
  await expect(toy).toHaveAttribute('data-shape', 'heart')
  await expect(toy).toHaveAttribute('data-solid', 'heart', { timeout: 12500 })
  await expect(toy).toHaveAttribute('data-projected', { timeout: 12500 })
  const url = paintUrl(item.key)
  const face = toy.locator('img.bauble-face')
  await expect(face).toHaveAttribute('src', url)
  await expect.poll(() => face.evaluate((el) => [el.naturalWidth, el.naturalHeight])).toEqual([384, 384])
  const file = await page.request.get(new URL(url, page.url()).href)
  expect(file.status()).toBe(200)
  expect(file.headers()['content-type']).toMatch(/^image\/webp/)
  return file.body()
}

async function drawAndHang(origin, friend) {
  const mobile = !!friend
  const { id, token } = game.store.login().result
  const me = () => game.store.me(id)
  const initial = me()
  // Two purchases would fit on desktop. The phone earns exactly the missing coins.
  const budget = mobile ? 450 : initial.coins + 900
  const topUp = () => game.store.reward(id, budget - initial.coins)
  if (!mobile) topUp()
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 768 },
    hasTouch: mobile,
    isMobile: mobile,
    reducedMotion: 'reduce',
  })
  page.on('pageerror', (err) => errors.push(err.message))
  page.setDefaultTimeout(7500)
  await page.context().addCookies([{ name: 'wlgtree', value: token, url: origin, httpOnly: true }])
  await page
    .context()
    .route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    )
  await page.addInitScript((mobile) => {
    if (window !== top) return
    localStorage.setItem('lang', mobile ? 'en' : 'ru')
    localStorage.setItem('theme', mobile ? 'day' : 'night')
    localStorage.setItem('paradeMode', 'off')
  }, mobile)
  const q = (s) => page.locator(s)
  const use = (s) => (mobile ? q(s).tap() : q(s).click())
  const dialog = q('.modal-paint .dialog')
  const canvas = q('canvas[data-paint-canvas][data-paint-ready]')
  const buy = q('[data-paint-buy]')
  const heart = q('[data-paint-shape=heart]')
  const balance = (coins) =>
    expect(q('.purse')).toHaveAttribute(
      'aria-label',
      new RegExp('^' + (mobile ? 'Coins ' : 'Монеты ') + coins + '[.]'),
    )
  async function enter(shelf) {
    await use('.modal-shop [data-shelf=' + shelf + ']')
    const offer = q('.modal-shop [data-paint-open]')
    await expect(offer.locator('.coins')).toHaveText('450')
    const draft = mobile ? /Continue drawing/i : /Продолжить рисунок/i
    if (shelf === 'toys') await expect(offer).toHaveAccessibleName(draft)
    else await expect(offer).not.toHaveAccessibleName(draft)
    await use('.modal-shop [data-paint-open]')
    await expect(dialog).toHaveAccessibleName(mobile ? 'Art studio' : 'Мастерская')
    await expect(canvas).toBeVisible()
    await expect(canvas).toHaveAccessibleName(mobile ? 'Drawing canvas' : 'Холст для рисунка')
  }
  const seen = !mobile && (await loseReceipt(page))
  await page.goto(origin)
  await use('[data-duck-skip]')
  if (friend) {
    await page.goto(origin + '/?tree=' + friend.id)
    await expect(q('.view')).toHaveAttribute('data-view', friend.id)
    expect(
      (await checkTree(page, friend.item)).equals(friend.bytes),
      'Visitor received a different design',
    ).toBe(true)
    const guest = q('.view [data-ornament="' + friend.item.id + '"]')
    await guest.tap()
    await expect(q('.modal-ornament [data-paint-preview]')).toBeVisible()
    await use('.modal-ornament [data-paint-original]')
    await expect(q('.modal-ornament .paint-original')).toHaveAttribute('src', paintUrl(friend.item.key))
    const gap = await q('.modal-ornament .paint-original').evaluate((img) => {
      const room = img.closest('.paint-room')
      return (
        room.querySelector('button').getBoundingClientRect().top - img.getBoundingClientRect().bottom
      )
    })
    expect(gap, 'Button covers part of the unwrapped artwork').toBeGreaterThanOrEqual(1)
    await use('.modal-ornament .close')
    await use('.actions .emerald')
    await expect(q('.view')).toHaveAttribute('data-view', 'my')
    await expect(q('.view [data-ornament]')).toHaveCount(0)
  }
  const starting = mobile ? initial.coins : budget
  await balance(starting)
  await use('.market')
  await enter('supplies')
  if (mobile) await expect(q('[data-paint-earn]')).toBeVisible()
  else {
    await expect(buy).toBeDisabled()
    await expect(q('[data-paint-preview][data-render="3d"] canvas')).toBeVisible({ timeout: 12500 })
  }
  await page.evaluate(() => document.fonts.ready)
  const empty = await fingerprint(canvas)
  expect(empty.center[3]).toBe(0)
  await use('[data-paint-shape=heart]')
  await expect(heart).toHaveAttribute('aria-pressed', 'true')
  await expect(q('.paint-room')).toHaveAccessibleName(mobile ? 'Preview · Heart' : 'Примерка · Сердце')
  await use('[data-paint-eraser]')
  await expect(q('[data-paint-eraser]')).toHaveAttribute('aria-pressed', 'true')
  await use('[data-paint-eraser]')
  await expect(q('[data-paint-eraser]')).toHaveAttribute('aria-pressed', 'false')
  const swatch = q('.paint-palette').getByRole('button', { name: mobile ? 'Ice' : 'Вишня' })
  if (mobile) await swatch.tap()
  else await swatch.click()
  await expect(swatch).toHaveAttribute('aria-pressed', 'true')
  const color = await q('.paint-palette input[type=color]').inputValue()
  expect(await fingerprint(canvas)).toEqual(empty)
  await expect(q('[data-paint-undo]')).toBeDisabled()
  await use('[data-paint-zoom]')
  if (!mobile) await expect(q('[data-paint-confirm]')).toBeDisabled()
  await use('[data-paint-edit]')
  expect(me().coins).toBe(starting)
  await stroke(page, canvas, mobile)
  await expect(q('[data-paint-undo]')).toBeEnabled()
  const ink = await fingerprint(canvas)
  expect(ink.center, 'Stroke must cross the centre using the chosen colour').toEqual([
    ...Buffer.from(color.slice(1), 'hex'),
    255,
  ])
  await use('[data-paint-undo]')
  await expect.poll(() => fingerprint(canvas)).toEqual(empty)
  if (!mobile) await expect(buy).toBeDisabled()
  await use('[data-paint-redo]')
  await expect.poll(() => fingerprint(canvas)).toEqual(ink)
  await expect(q('[data-paint-redo]')).toBeDisabled()
  // A real eraser pass must affect the transparent layer. Verify shortcuts
  // on the desktop and undo a touch erase with a single press, too.
  await use('[data-paint-eraser]')
  await stroke(page, canvas, mobile)
  await expect.poll(async () => (await fingerprint(canvas)).center[3]).toBe(0)
  if (mobile) await use('[data-paint-undo]')
  else await page.keyboard.press('Control+z')
  await expect.poll(() => fingerprint(canvas)).toEqual(ink)
  await use('[data-paint-eraser]')
  await use('[data-paint-clear]')
  await expect.poll(() => fingerprint(canvas)).toEqual(empty)
  if (!mobile) await expect(buy).toBeDisabled()
  await use('[data-paint-undo]')
  await expect.poll(() => fingerprint(canvas)).toEqual(ink)

  for (const [width, height] of mobile
    ? [
        [320, 480],
        [320, 568],
        [568, 320],
        [390, 844],
      ]
    : [[1366, 768]]) {
    if (mobile) await page.setViewportSize({ width, height })
    await expect
      .poll(() => dialog.evaluate((el) => el.scrollWidth - el.clientWidth), {
        message: 'Dialog overflow at ' + width + '×' + height,
      })
      .toBeLessThanOrEqual(1)
    await expect
      .poll(() => dialog.evaluate((el) => el.scrollHeight - el.clientHeight), {
        message: 'Unexpected vertical scroll at ' + width + '×' + height,
      })
      .toBeLessThanOrEqual(1)
    await canvas.scrollIntoViewIfNeeded()
    await expect(canvas).toBeInViewport({ ratio: 0.98 })
    const box = await canvas.boundingBox()
    expect(Math.abs(box.width - box.height)).toBeLessThanOrEqual(1)
    await expect.poll(() => fingerprint(canvas)).toEqual(ink)
    const action = mobile ? q('[data-paint-earn]') : buy
    for (const button of [action, dialog.locator('.close')]) {
      await button.scrollIntoViewIfNeeded()
      await expect(button).toBeInViewport({ ratio: 0.98 })
      await button.click({ trial: true })
    }
  }
  if (mobile) {
    await use('[data-paint-earn]')
    await use('.modal-games .close')
    await expect(heart).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => fingerprint(canvas)).toEqual(ink)
    await use('.modal-paint .close')
  } else await page.keyboard.press('Escape')
  await expect(q('.modal-shop [data-shelf=supplies]')).toHaveAttribute('aria-pressed', 'true')
  expect(me().coins).toBe(starting)
  expect(me().items).toEqual(initial.items)
  if (mobile) {
    await use('.modal-shop .close')
    await expect(q('.modal-shop')).toHaveCount(0)
    topUp()
    await page.reload()
    await balance(budget)
    await use('.market')
  }

  await enter('toys')
  await expect(heart).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => fingerprint(canvas)).toEqual(ink)
  const face = q('[data-paint-preview] .bauble-heart .bauble-face')
  await expect
    .poll(() =>
      face.evaluate((img) => {
        const pad = document.querySelector('[data-paint-canvas]')
        return img.complete && img.naturalWidth === 384 && img.src === pad.toDataURL()
      }),
    )
    .toBe(true)
  if (!mobile) {
    for (const shape of ['round', 'facet', 'star', 'drop', 'violet', 'heart']) {
      await use('[data-paint-shape=' + shape + ']')
      await expect(q('[data-paint-preview] .bauble-' + shape + ' .bauble-face')).toBeAttached()
      await expect.poll(() => fingerprint(canvas)).toEqual(ink)
    }
  }
  if (mobile) await buy.tap()
  else await buy.press('Enter')
  await expect(q('[data-paint-confirm]')).toBeEnabled()
  if (mobile) await use('[data-paint-edit]')
  else await page.keyboard.press('Escape')
  await expect(q('[data-paint-confirm]')).toHaveCount(0)
  await expect.poll(() => fingerprint(canvas)).toEqual(ink)
  await use('[data-paint-buy]')
  const confirm = q('[data-paint-confirm]')
  await expect(confirm).toBeEnabled()
  await expect(confirm.locator('.coins')).toHaveText('450')
  const paid = budget - 450
  await expect(q('.paint-cost .coins')).toHaveText(String(paid))
  expect(me().coins).toBe(budget)
  expect(me().items).toEqual(initial.items)
  if (mobile) await confirm.tap()
  else {
    await confirm.dblclick()
    await expect.poll(() => seen.dropped).toBe(true)
    expect(me().coins).toBe(paid)
    await page.reload()
    await page.waitForFunction(() => !history.state?.wlgOverlay)
    await balance(paid)
    await use('.market')
    await use('.modal-shop [data-paint-open]')
  }
  await expect(q('[data-paint-hang]')).toBeVisible()
  await expect(q('[data-paint-bag]')).toBeVisible()
  if (seen) {
    expect(seen.purchases).toHaveLength(1)
    expect(seen.receipts).toEqual(seen.purchases)
  }
  const created = me().items.filter((item) => isPaint(item.key))
  expect(created).toHaveLength(1)
  const [item] = created
  expect(item).toMatchObject({ shape: 'heart', x: null })
  const checkPurchase = () => {
    const current = me()
    expect(current.coins).toBe(paid)
    expect(current.items).toHaveLength(initial.items.length + 1)
    expect(current.items.filter((i) => isPaint(i.key)).map((i) => i.id)).toEqual([item.id])
  }
  checkPurchase()
  await use('[data-paint-hang]')
  await expect(q('.view .hanging.preview')).toHaveAttribute('data-shape', 'heart')
  await expect(q('.view .hanging.preview .bauble-face')).toHaveAttribute('src', paintUrl(item.key))
  await use('.place')
  const bytes = await checkTree(page, item)
  if (friend) {
    expect(item.key).not.toBe(friend.item.key)
    expect(bytes.equals(friend.bytes), 'Different colours should yield different prints').toBe(false)
  }
  await balance(paid)
  const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  expect(info).toMatchObject({ width: 384, height: 384, channels: 4 })
  expect(data[3], 'Transparent corners must not pick up the studio backdrop').toBe(0)
  const offset = (192 * 384 + 192) * 4
  for (const [index, value] of ink.center.entries())
    expect(
      Math.abs(data[offset + index] - value),
      'The saved stroke changed colour',
    ).toBeLessThanOrEqual(12)
  await page.reload()
  expect((await checkTree(page, item)).equals(bytes), 'Design changed on reload').toBe(true)
  await balance(paid)
  expect(game.store.tree(id).items).toMatchObject([{ id: item.id, key: item.key, shape: 'heart' }])
  checkPurchase()
  await use('.shortcut.bag')
  const card = q('.modal-bag [data-item="' + item.id + '"][data-painted]')
  await expect(card).toBeVisible()
  await expect(card.locator('.bauble-heart .bauble-face')).toHaveAttribute('src', paintUrl(item.key))
  if (!mobile) {
    await card.click()
    await use('.item-detail [data-paint-original]')
    await expect(q('.item-detail .paint-original')).toHaveAttribute('src', paintUrl(item.key))
    await use('.item-detail [data-paint-original]')
    await q('.modal-bag .tree-action').last().getByRole('button').click()
    await expect.poll(() => me().items.find((i) => i.id === item.id)?.shared).toBe(true)
  }
  await use('.modal-bag .close')
  if (!mobile) {
    const copy = game.store.world().items.find((i) => i.key === item.key)
    expect(copy).toMatchObject({ shape: 'heart', authorId: id })
    const hanging = q('.view [data-ornament="' + copy.id + '"]')
    await q('.tree-tabs button').last().click()
    await expect(hanging).toHaveAttribute('data-projected', { timeout: 12500 })
    await hanging.press('Enter')
    await expect(q('.modal-ornament .bauble-face')).toHaveAttribute('src', paintUrl(copy.key))
    await use('[data-tree-art]')
    await expect(q('.modal-ornament .bauble-face')).toHaveCount(0)
    await use('.modal-ornament .close')
    await expect(hanging).not.toHaveAttribute('data-projected')
    await expect(hanging).toHaveAttribute('data-solid', 'heart')
    await use('.growth-read')
    await expect(q('.fir-portrait .bauble-face')).toHaveCount(0)
    await use('.modal-tree [data-tree-art]')
    await expect(q('.fir-portrait .bauble-face')).toHaveAttribute('src', paintUrl(copy.key))
    await use('.modal-tree .close')
    await expect(hanging).toHaveAttribute('data-projected', { timeout: 12500 })
    const fetches = []
    page.on('request', (req) => {
      if (req.url().includes('/api/paint/')) fetches.push(req.url())
    })
    await page.goto(origin + '/?stream=1')
    await expect(hanging).toHaveAttribute('data-solid', 'heart', { timeout: 12500 })
    await expect(hanging).not.toHaveAttribute('data-projected')
    expect(fetches).toEqual([])
    await page.goto(origin)
    await expect(q('.view')).toHaveAttribute('data-view', 'my')
    expect((await checkTree(page, item)).equals(bytes)).toBe(true)
  }
  await use('.market')
  await enter('supplies')
  await expect.poll(() => fingerprint(canvas)).toEqual(empty)
  if (mobile) await expect(q('[data-paint-earn]')).toBeVisible()
  else await expect(buy).toBeDisabled()
  checkPurchase()
  await page.close()
  return { id, item, bytes }
}

async function fullBag(origin) {
  const { id, token } = game.store.login().result
  game.store.reward(id, 50000)
  for (let i = game.store.me(id).items.length; i < BAG_CAPACITY; i++)
    game.store.act(id, { type: 'buy', key: 'toy4' })
  const start = game.store.me(id).coins
  const p = await browser.newPage({ viewport: { width: 375, height: 667 }, reducedMotion: 'reduce' })
  p.setDefaultTimeout(7500)
  p.on('pageerror', (err) => errors.push(err.message))
  await p.context().addCookies([{ url: origin, name: 'wlgtree', value: token, httpOnly: true }])
  await p.route('**/*', (r) => (new URL(r.request().url()).origin === origin ? r.continue() : r.abort()))
  await p.addInitScript((id) => {
    localStorage.setItem('guide-' + id, '1')
    localStorage.setItem('lang', 'ru')
    localStorage.setItem('paradeMode', 'off')
    Object.defineProperty(window, 'WebGL2RenderingContext', { value: undefined })
  }, id)
  await p.goto(origin)
  await p.locator('.market').click()
  await p.locator('[data-paint-open]').click()
  const canvas = p.locator('[data-paint-canvas][data-paint-ready]')
  await stroke(p, canvas, false)
  const proof = await fingerprint(canvas)
  await p.locator('[data-paint-shape=star]').click()
  await expect(
    p.locator('[data-paint-preview][data-render=art] .bauble-star .bauble-face'),
  ).toBeVisible()
  await expect(p.locator('[data-paint-buy]')).toHaveCount(0)
  await p.locator('[data-paint-room]').click()
  await expect(p.locator('.modal-bag .bag-hint')).toContainText('500 / 500')
  await p.locator('.modal-bag .close').click()
  await expect(p.locator('[data-paint-shape=star]')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => fingerprint(canvas)).toEqual(proof)
  await expect(p.locator('[data-paint-room]')).toBeEnabled()
  expect(game.store.me(id).coins).toBe(start)
  await p.close()
}

try {
  game.server.listen(0, '127.0.0.1')
  await once(game.server, 'listening')
  const origin = 'http://127.0.0.1:' + game.server.address().port
  const artist = await drawAndHang(origin)
  await drawAndHang(origin, artist)
  await fullBag(origin)
  expect(errors).toEqual([])
  console.log(
    'Paint passed: RU/EN mouse and touch, rotation, draft, undo/redo, funds, lost receipt, 3D placement, bag, reload, visitor, shared copy, stream visibility, 2D and full bag',
  )
} finally {
  await browser.close()
  await game.close()
}
