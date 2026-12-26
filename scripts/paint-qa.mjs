// Run after a build. The shop and all accounts use only a local in-memory game.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import sharp from 'sharp'
import { createGameServer } from '../server/app.mjs'
import { BAG_CAPACITY } from '../shared/limits.mjs'
import { isPaint, isSurface, paintUrl } from '../shared/paint.mjs'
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

async function stroke(page, canvas, mobile, { from = 0.3, to = 0.7, at = 0.5 } = {}) {
  await canvas.scrollIntoViewIfNeeded()
  await expect(canvas).toBeInViewport({ ratio: 0.98 })
  const box = await canvas.boundingBox()
  const x = box.x + box.width * from
  const y = box.y + box.height * at
  const end = box.x + box.width * to
  if (mobile) {
    const touch = await page.context().newCDPSession(page)
    try {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      for (let i = 1; i <= 5; i++)
        await touch.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: x + ((end - x) * i) / 5, y }],
        })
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
  await expect(toy).toHaveAttribute('data-shape', item.shape)
  await expect(toy).toHaveAttribute('data-solid', item.shape, { timeout: 12500 })
  await expect(toy).toHaveAttribute('data-projected', { timeout: 12500 })
  const surface = isSurface(item.key)
  await expect(toy.locator('.bauble[data-surface]')).toHaveCount(surface ? 1 : 0)
  const url = paintUrl(item.key)
  const face = toy.locator('img.bauble-face')
  await expect(face).toHaveAttribute('src', url)
  await expect
    .poll(() => face.evaluate((el) => [el.naturalWidth, el.naturalHeight]))
    .toEqual([surface ? 768 : 384, 384])
  const file = await page.request.get(new URL(url, page.url()).href)
  expect(file.status()).toBe(200)
  expect(file.headers()['content-type']).toMatch(/^image\/webp/)
  return file.body()
}

async function playerPage(origin, token, mobile) {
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
  return page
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
  const page = await playerPage(origin, token, mobile)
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
    const paper = q('[data-paint-mode=paper]')
    await expect(paper).toBeVisible()
    if ((await paper.getAttribute('aria-pressed')) !== 'true') await use('[data-paint-mode=paper]')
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
  expect(isSurface(item.key)).toBe(false)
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

// Check the unpacked artwork, including the two ends of the same stroke
// across the back seam. A line through the UV interior would cover the sides.
async function surfacePixels(texture) {
  const png = await texture.evaluate((el) => el.toDataURL())
  const { data, info } = await sharp(Buffer.from(png.split(',')[1], 'base64'))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  expect(info).toMatchObject({ width: 768, height: 384, channels: 4 })
  const column = (x) => {
    const colors = new Set()
    for (let i = 4 * x; i < data.length; i += 4 * info.width)
      if (data[i + 3] === 255) colors.add(data.toString('hex', i, i + 3))
    return [...colors]
  }
  expect(column(384), 'Front stroke').toEqual(['f73955'])
  for (const x of [0, 767]) expect(column(x), 'Back seam at ' + x).toEqual(['19cbde'])
  for (const x of [192, 576]) expect(column(x), 'Unexpected line across the side at ' + x).toEqual([])
  return data
}

async function turnPreview(page, touch) {
  const preview = page.locator('[data-paint-preview][data-render="3d"]:visible')
  const canvas = preview.locator(':scope > canvas')
  await expect(canvas).toBeVisible({ timeout: 12500 })
  await expect(preview).toHaveAttribute('data-yaw', /^-?\d+$/)
  const angle = await preview.getAttribute('data-yaw')
  await stroke(page, canvas, touch, { from: 0.31, to: 0.69, at: 0.56 })
  await expect(preview).toHaveAttribute('data-yaw', /^-?\d+$/)
  await expect(preview).not.toHaveAttribute('data-yaw', angle)
}

async function drawOnGlass(origin) {
  const { id, token } = game.store.login().result
  game.store.reward(id, 900)
  const me = () => game.store.me(id)
  const initial = me()
  const page = await playerPage(origin, token, true)
  const q = (s) => page.locator(s)
  const use = (s) => q(s).tap()
  const open = async () => {
    await use('.market')
    await use('[data-paint-open]')
  }
  const glass = q('[data-paint-mode=glass]')
  const host = q('[data-surface-editor][data-render="3d"]')
  const canvas = host.locator(':scope > canvas:not([data-paint-texture])')
  const texture = q('canvas[data-paint-texture]')
  const paper = q('canvas[data-paint-canvas][data-paint-ready]')
  const buy = q('[data-paint-buy]')
  const layout = async (width, height) => {
    await page.setViewportSize({ width, height })
    await expect(canvas).toBeVisible({ timeout: 12500 })
    const dialog = q('.modal-paint .dialog')
    await expect
      .poll(
        () =>
          dialog.evaluate((el) =>
            Math.max(el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight),
          ),
        {
          message: 'Glass layout overflow at ' + width + '×' + height,
        },
      )
      .toBeLessThanOrEqual(1)
    await expect(canvas).toBeInViewport({ ratio: 0.98 })
    for (const button of [q('[data-paint-turn]'), q('[data-paint-eraser]'), dialog.locator('.close')])
      await button.tap({ trial: true })
  }
  await page.goto(origin)
  await use('[data-duck-skip]')
  await open()
  await expect(glass).toHaveAttribute('aria-pressed', 'true')
  await layout(1366, 768)
  await expect(q('[data-paint-shape=round]')).toHaveAttribute('aria-pressed', 'true')
  await expect(host).toHaveAttribute('data-yaw', '0')
  await expect(buy).toBeDisabled()
  await expect(q('[data-paint-undo]')).toBeDisabled()
  await q('.paint-palette').getByRole('button', { name: 'Cherry' }).click()
  const line = { from: 0.39, to: 0.61, at: 0.56 }
  await stroke(page, canvas, false, line)
  await expect(buy).toBeEnabled()
  const front = await fingerprint(texture)
  await canvas.press('ArrowRight')
  await expect(host).toHaveAttribute('data-yaw', /^(15|-15|345)$/)
  await canvas.press('ArrowLeft')
  await expect(host).toHaveAttribute('data-yaw', '0')
  await use('[data-paint-turn]')
  await stroke(page, canvas, false, { from: 0.1, to: 0.9, at: 0.56 })
  await expect
    .poll(async () => Math.abs(Math.abs(Number(await host.getAttribute('data-yaw'))) - 180))
    .toBeLessThanOrEqual(3)
  expect(await fingerprint(texture)).toEqual(front)
  await layout(320, 480)
  await layout(320, 568)
  await use('[data-paint-brush]')
  await q('.paint-palette').getByRole('button', { name: 'Ice' }).tap()
  await stroke(page, canvas, true, line)
  const both = await fingerprint(texture)
  expect(both).not.toEqual(front)
  const pixels = await surfacePixels(texture)
  await use('[data-paint-undo]')
  await expect.poll(() => fingerprint(texture)).toEqual(front)
  await use('[data-paint-redo]')
  await expect.poll(() => fingerprint(texture)).toEqual(both)
  await use('[data-paint-front]')
  await expect(host).toHaveAttribute('data-yaw', '0')
  await layout(568, 320)
  await layout(390, 844)
  expect(await fingerprint(texture)).toEqual(both)

  // Raycast the rotated side of every mesh. The back seam is kept intact
  // through shape changes, a mobile stroke, the eraser and each undo.
  for (const shape of ['heart', 'drop', 'star', 'facet', 'violet', 'round']) {
    await use('[data-paint-shape=' + shape + ']')
    await canvas.press('Shift+ArrowLeft')
    await canvas.press('ArrowDown')
    await expect(host).toHaveAttribute('data-yaw', '-90')
    await expect(host).toHaveAttribute('data-pitch', '15')
    await stroke(page, canvas, true, { from: 0.47, to: 0.53, at: 0.56 })
    await expect
      .poll(() => fingerprint(texture), { message: 'Missed the side of ' + shape })
      .not.toEqual(both)
    // Rotating down looks towards the top of the right-hand side. Test
    // the actual texels touched, not just a changed canvas fingerprint.
    const touched = await texture.evaluate((el) => {
      const ctx = el.getContext('2d')
      const data = ctx.getImageData(480, 0, 192, 384).data
      let min = 384,
        max = -1
      for (let i = 3; i < data.length; i += 4)
        if (data[i]) {
          const y = Math.floor(i / (4 * 192))
          min = Math.min(min, y)
          max = Math.max(max, y)
        }
      return { min, max }
    })
    expect(touched.max, shape + ' missed the right side').toBeGreaterThan(touched.min)
    await use('[data-paint-undo]')
    await expect.poll(() => fingerprint(texture)).toEqual(both)
    await canvas.press('Home')
    await expect(host).toHaveAttribute('data-yaw', '0')
    await expect(host).toHaveAttribute('data-pitch', '0')
  }
  await use('[data-paint-eraser]')
  await stroke(page, canvas, true, line)
  await expect.poll(() => fingerprint(texture)).not.toEqual(both)
  await canvas.press('Control+z')
  await expect.poll(() => fingerprint(texture)).toEqual(both)
  await use('[data-paint-brush]')

  // Keep independent page and glass drafts. Paying for one must leave the other alone.
  await use('[data-paint-mode=paper]')
  await expect(buy).toBeDisabled()
  await stroke(page, paper, true)
  await expect(buy).toBeEnabled()
  const pageDesign = await fingerprint(paper)
  await use('[data-paint-shape=star]')
  await glass.tap()
  await expect(q('[data-paint-shape=round]')).toHaveAttribute('aria-pressed', 'true')
  await expect(canvas).toBeVisible({ timeout: 12500 })
  await expect.poll(() => fingerprint(texture)).toEqual(both)
  await use('.modal-paint .close')
  await use('.modal-shop .close')
  await expect(q('.modal-shop')).toHaveCount(0)
  await page.reload()
  await open()
  await expect(glass).toHaveAttribute('aria-pressed', 'true')
  await expect(canvas).toBeVisible({ timeout: 12500 })
  await expect.poll(() => fingerprint(texture)).toEqual(both)
  await buy.tap()
  await turnPreview(page, true)
  expect(me().coins).toBe(initial.coins)
  expect(me().items).toEqual(initial.items)
  await use('[data-paint-confirm]')
  await expect(q('[data-paint-hang]')).toBeEnabled()
  const bought = me().items.filter((item) => isSurface(item.key))
  expect(bought).toHaveLength(1)
  const [item] = bought
  expect(item).toMatchObject({ shape: 'round', x: null })
  await use('[data-paint-hang]')
  await expect(q('.view .hanging.preview .bauble[data-surface] .bauble-face')).toHaveAttribute(
    'src',
    paintUrl(item.key),
  )
  await use('.place')
  const file = await checkTree(page, item)
  const saved = await sharp(file).ensureAlpha().raw().toBuffer()
  expect(saved.equals(pixels), 'The purchased wrap differs from the original texture').toBe(true)
  expect(me().coins).toBe(initial.coins - 450)
  expect(game.store.tree(id).items).toMatchObject([{ id: item.id, key: item.key, shape: 'round' }])
  await open()
  await use('[data-paint-mode=paper]')
  await expect(q('[data-paint-shape=star]')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => fingerprint(paper)).toEqual(pageDesign)
  await glass.tap()
  await expect(canvas).toBeVisible({ timeout: 12500 })
  await expect(buy).toBeDisabled()
  await page.close()

  const guest = await playerPage(origin, game.store.login().result.token, false)
  await guest.goto(origin + '/?tree=' + id)
  await expect(guest.locator('.view')).toHaveAttribute('data-view', id)
  expect(
    (await checkTree(guest, item)).equals(file),
    'The visitor received different glass artwork',
  ).toBe(true)
  await guest.locator('.view [data-ornament="' + item.id + '"]').click()
  await turnPreview(guest, false)
  const detail = guest.locator('.ornament-story [data-paint-preview]')
  await guest.locator('[data-view-front]').click()
  await expect(detail).toHaveAttribute('data-yaw', '0')
  await guest.locator('[data-view-back]').click()
  await expect(detail).toHaveAttribute('data-yaw', '180')
  await guest.locator('[data-paint-original]').click()
  await expect(guest.locator('.paint-wrap .paint-original')).toHaveAttribute('src', paintUrl(item.key))
  // A device without WebGL must see the front projection and be able
  // to unfold both sides without downloading a second version.
  await guest.addInitScript(() => {
    Object.defineProperty(window, 'WebGL2RenderingContext', { value: undefined })
  })
  await guest.reload()
  const hanging = guest.locator('.view [data-ornament="' + item.id + '"]')
  await expect(hanging.locator('canvas.bauble-surface')).toBeVisible({ timeout: 12500 })
  await hanging.click()
  await expect(detail.locator('canvas.bauble-surface')).toBeVisible({ timeout: 12500 })
  await expect(guest.locator('[data-view-back]')).toBeHidden()
  await guest.locator('[data-paint-original]').click()
  await expect(guest.locator('.paint-wrap .paint-original')).toHaveAttribute('src', paintUrl(item.key))
  await guest.close()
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
  await drawOnGlass(origin)
  if (!process.argv.includes('--glass')) {
    const artist = await drawAndHang(origin)
    await drawAndHang(origin, artist)
    await fullBag(origin)
  }
  expect(errors).toEqual([])
  console.log(
    process.argv.includes('--glass')
      ? 'Glass passed: front, back, seam, touch, rotation, drafts, purchase, placement, visitor'
      : 'Paint passed: glass, paper, RU/EN mouse and touch, rotation, draft, undo/redo, funds, lost receipt, 3D placement, bag, reload, visitor, shared copy, stream visibility, 2D and full bag',
  )
} finally {
  await browser.close()
  await game.close()
}
