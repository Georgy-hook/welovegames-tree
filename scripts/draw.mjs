// In-memory players, real Socket.IO actions. Two views share the first player's session.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import { createGameServer } from '../server/app.mjs'
import { DRAW, HOURLY_COINS } from '../shared/draw.mjs'

const browser = await launchGraphics({
  args: ['--disable-webgl', '--mute-audio', '--autoplay-policy=user-gesture-required'],
})
const app = createGameServer({ dbPath: ':memory:', twitch: () => false })
const errors = []
const { id, token } = app.store.login().result
const player = () => app.store.me(id)
const before = player()
const requests = []
const { act } = app.store
app.store.act = (id, action, ...args) => {
  requests.push(action.type)
  return act(id, action, ...args)
}

app.server.listen(0, '127.0.0.1')
await once(app.server, 'listening')
const url = 'http://127.0.0.1:' + app.server.address().port

// Observe the decoded voices without replacing the browser's audio clock.
const cues = (page) => page.evaluate(() => window.cues)
const notes = (page) => page.evaluate(() => window.cues.filter((v) => !v.loop).map((v) => v.offset))
const seals = [1.25, 1.75, 2.25]
const ending = { coins: 2.75, gift: 4.5, jackpot: 6.25, miss: 8 }

async function tab(mobile, session = token, simulateTime = false) {
  const page = await browser.newPage({
    viewport: mobile ? { width: 320, height: 480 } : { width: 1366, height: 768 },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: mobile ? 'reduce' : 'no-preference',
  })
  page.setDefaultTimeout(7500)
  if (simulateTime) await page.clock.install({ time: new Date(Date.now() - 3_600_000) })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === url ? route.continue() : route.abort(),
  )
  await page.context().addCookies([{ name: 'wlgtree', value: session, url, httpOnly: true }])
  await page.addInitScript(() => {
    window.cues = []
    const { start } = AudioBufferSourceNode.prototype
    AudioBufferSourceNode.prototype.start = function (when, offset) {
      if (this.buffer.numberOfChannels === 1) return start.apply(this, arguments)
      const cue = { when, offset, loop: this.loop, ended: false }
      this.addEventListener('ended', () => (cue.ended = true))
      window.cues.push(cue)
      return start.apply(this, arguments)
    }
  })
  if (mobile)
    await page.addInitScript(() => {
      localStorage.setItem('lang', 'en')
      localStorage.setItem('valley-time', 'manual:720')
    })
  await page.goto(url)
  return page
}

async function badge(page, ready) {
  const marker = page.locator('.market .shop-reward-badge')
  if (!ready) return expect(marker).toHaveCount(0)
  await expect(marker).toHaveAttribute('data-ready', ready)
  await expect(marker).toHaveText(ready === 'both' ? '2' : '1')
  await expect(marker).toBeInViewport({ ratio: 0.95 })
}

async function open(page, ready = 'both') {
  await expect(page.locator('.avatar')).toBeVisible()
  await expect(page.locator('.offline')).toHaveCount(0)
  const market = page.locator('.market')
  const mobile = page.viewportSize().width < 700
  await expect(market).toHaveAccessibleName(mobile ? 'Shop' : 'Магазин')
  await badge(page, ready)
  if (ready) {
    const marker = market.locator('.shop-reward-badge')
    await expect(market).toHaveAccessibleDescription(mobile ? /50 coins.*lottery/ : /50 монет.*билет/)
    if (mobile) await expect(marker).toHaveCSS('animation-name', 'none')
    else await expect(marker).toHaveCSS('animation-name', /shop-reminder/)
  }
  if (mobile) await market.tap()
  else await market.press('Enter')
  const shop = page.locator('.modal-shop .dialog')
  await expect(shop).toBeVisible()
  await expect(shop).not.toContainText(/Что в коробке|What.s in the box|\d\s*%/i)
  return {
    shop,
    claim: shop.locator('[data-hourly-coins]'),
    draw: shop.locator('[data-open-draw]'),
    ticket: shop.locator('[data-draw-ticket]'),
    back: shop.locator('[data-draw-back]'),
    result: shop.locator('[data-draw-result]'),
  }
}

async function countdown(button) {
  await expect(button).toBeDisabled()
  await expect(button).toContainText(/(?:59|60):[0-5]\d/)
}
async function fits(shop) {
  await expect.poll(() => shop.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
}

// The shop can animate the payout. Retry until both counters agree in the
// same render, excluding coin icons and numbers on other shop controls.
async function balances(page, amount) {
  const value = String(amount)
  await expect(page.locator('.purse .coins, .draw-panel > .spread .coins')).toHaveText([value, value])
}

// Real pointer events, including capture and cancellation. Re-read the cell after
// every pause or rotation. The gesture is relative to the visible scratch surface.
async function stroke(page, cell, touch, onFirstMove, beforeRelease) {
  await cell.scrollIntoViewIfNeeded()
  await expect(cell).toBeInViewport({ ratio: 0.98 })
  const box = await cell.boundingBox()
  const send = async (type, u, v) => {
    const x = box.x + box.width * u
    const y = box.y + box.height * v
    if (touch) {
      await touch.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y }],
      })
    } else if (type === 'touchStart') {
      await page.mouse.move(x, y)
      await page.mouse.down()
    } else if (type === 'touchMove') await page.mouse.move(x, y, { steps: 3 })
    else await page.mouse.up()
  }
  await send('touchStart', 0.15, 0.2)
  try {
    await send('touchMove', 0.55, 0.2)
    if (onFirstMove) await onFirstMove()
    else {
      for (const [x, y] of [
        [0.85, 0.2],
        [0.85, 0.5],
        [0.15, 0.5],
        [0.15, 0.8],
        [0.85, 0.8],
      ]) {
        await send('touchMove', x, y)
      }
      await beforeRelease?.()
    }
  } finally {
    await send(touch && onFirstMove ? 'touchCancel' : 'touchEnd')
  }
}

async function checkPrizes(shop, english) {
  const panel = shop.locator('.draw-panel')
  const prizes = panel.locator('.draw-prizes')
  await expect(prizes.locator('li')).toHaveText(
    english
      ? ['100 coins', 'Rare or better ornament', '500 coins']
      : ['100 монет', 'Редкая игрушка или лучше', '500 монет'],
  )
  await expect(prizes).toContainText(
    english ? 'Some tickets have no prize' : 'Билет может быть без приза',
  )
  const odds = /%|шанс|вероятност|chance|odds|probability/i
  await expect(panel).not.toContainText(odds)
  expect(await panel.ariaSnapshot()).not.toMatch(odds)
}

async function checkScratch(mobile, revealByKey = false) {
  const guest = app.store.login().result
  const initialCoins = app.store.me(guest.id).coins
  // Model a returning player. The previous receipt must stay below the
  // ticket during the first stroke, even after the new draw is committed.
  const read = app.store.me
  if (revealByKey) {
    const lastDraw = { at: Date.now() - 3_601_000, kind: 'coins', coins: 100 }
    app.store.me = (id, ...args) => {
      const view = read(id, ...args)
      return id === guest.id && !view.lastDraw ? { ...view, lastDraw } : view
    }
  }
  const page = await tab(mobile, guest.token)
  const touch = mobile ? await page.context().newCDPSession(page) : null
  const start = requests.length
  const { draw, shop, ticket, result, back } = await open(page)
  const card = shop.locator('[data-scratch-card]')
  const cells = card.locator('[data-scratch-cell]')
  const cleared = card.locator('[data-scratch-cell][data-cleared=true]')
  const concealed = async (count) => {
    await expect(cleared).toHaveCount(count)
    await balances(page, initialCoins)
    await expect(result).toBeHidden()
    await expect(shop.locator('.draw-prizes [aria-current=true]')).toHaveCount(0)
    await expect(ticket).toBeEnabled()
  }
  if (mobile) await draw.tap()
  else await draw.press('Enter')
  await expect(card).toHaveAttribute('data-enabled', 'true')
  await expect(cells).toHaveCount(3)
  app.store.me = read
  if (revealByKey) await expect(shop.locator('.draw-history')).toContainText('+100')
  await fits(shop)
  await card.scrollIntoViewIfNeeded()
  const first = cells.nth(1)
  // The card owns pointer events. Its decorative windows intentionally
  // ignore hits, and the coin's transform origin marks the contact point.
  const coin = card.locator('[data-scratch-coin]')
  await coin.locator('img').evaluate((img) => img.decode())
  async function contact(u, v) {
    await expect(coin).toBeVisible()
    const pointer = await coin.boundingBox()
    const box = await first.boundingBox()
    expect(
      Math.hypot(pointer.x - box.x - box.width * u, pointer.y - box.y - box.height * v),
    ).toBeLessThan(box.width / 10)
  }
  if (mobile) {
    await card.tap()
    await expect(coin).toBeHidden()
  } else {
    await card.hover()
    await contact(0.5, 0.5)
    await card.click({ button: 'right' })
    await card.click()
    // A real drag through the printed margin must not consume the ticket.
    const box = await card.boundingBox()
    await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.06)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.06, { steps: 6 })
    await page.mouse.up()
  }
  await concealed(0)
  expect(requests.slice(start)).toEqual([])
  expect(await cues(page)).toEqual([])
  expect(app.store.me(guest.id).lastDraw).toBeNull()

  // Another open shop sees the committed draw without waiting for local scratching.
  const second = mobile ? await tab(false, guest.token) : null
  const mirror = second && (await open(second))
  if (mirror) await mirror.draw.press('Enter')

  // The first deliberate stroke commits the draw, even if the pointer is
  // interrupted. Do not spend a second ticket to reveal that stored result.
  const coating = () =>
    first
      .locator('canvas')
      .evaluate(
        (canvas) =>
          canvas.getContext('2d').getImageData(canvas.width * 0.55, canvas.height * 0.2, 1, 1).data[3],
      )
  expect(await coating()).toBeGreaterThan(0)
  await stroke(page, first, touch, async () => {
    await expect.poll(() => requests.slice(start)).toEqual(['lottery'])
    await contact(0.55, 0.2)
  })
  expect(await coating()).toBe(0)
  const { lastDraw: saved, coins: finalCoins } = app.store.me(guest.id)
  const symbols = (scope) =>
    scope.locator('.scratch-icon').evaluateAll((nodes) => nodes.map((n) => n.src))
  await expect(card.locator('.scratch-icon')).toHaveCount(3)
  const printed = await symbols(card)
  expect(finalCoins).toBe(initialCoins + saved.coins)
  await badge(page, 'coins')
  if (mirror) {
    await expect(mirror.result).toHaveAttribute('data-kind', saved.kind)
    await countdown(mirror.ticket)
    await balances(second, finalCoins)
    expect(await cues(second)).toEqual([])
    await second.close()
  }
  await concealed(0)
  await expect.poll(async () => (await cues(page)).some((v) => v.loop && v.ended)).toBe(true)
  expect(await notes(page)).toEqual([])
  if (revealByKey) {
    await expect(shop.locator('.draw-history')).toContainText('+100')
    // Reveal now must complete the chord without repeating the first note.
    await stroke(page, first, touch)
    await concealed(1)
    expect(await notes(page)).toEqual(seals.slice(0, 1))
    await ticket.press('Enter')
  } else {
    if (!mobile) {
      const previous = await cues(page)
      await stroke(page, first, touch, () => {})
      expect(await cues(page)).toHaveLength(previous.length)
    }
    await stroke(page, first, touch)
    await expect(first).toHaveAttribute('data-cleared', 'true')
    await concealed(1)
    expect(await notes(page)).toEqual(seals.slice(0, 1))
    if (mobile) {
      await page.setViewportSize({ width: 568, height: 320 })
      await fits(shop)
      await expect(first).toHaveAttribute('data-cleared', 'true')
    }
    await stroke(page, cells.last(), touch)
    await concealed(2)
    expect(await notes(page)).toEqual(seals.slice(0, 2))
    if (mobile) await page.setViewportSize({ width: 320, height: 480 })
    await stroke(page, cells.first(), touch, null, async () => {
      await concealed(3)
      expect(await notes(page)).toEqual(seals)
      await expect(ticket).toHaveAccessibleName(mobile ? 'Show result' : 'Показать результат')
      if (!mobile) {
        // Hold the final seal longer than the automatic reveal interval.
        await page.waitForTimeout(2800)
        await concealed(3)
      }
    })
    if (mobile) {
      const hide = (hidden) =>
        page.evaluate((hidden) => {
          Object.defineProperty(document, 'hidden', { value: hidden, configurable: true })
          document.dispatchEvent(new Event('visibilitychange'))
        }, hidden)
      await hide(true)
      await page.waitForTimeout(2800)
      await concealed(3)
      await hide(false)
    }
    const released = await page.evaluate(() => performance.now())
    await expect(result).toBeVisible()
    expect((await page.evaluate(() => performance.now())) - released).toBeGreaterThan(2300)
  }
  await expect(result).toBeVisible()
  expect(await symbols(result)).toEqual(printed)
  await expect(result.locator('canvas')).toHaveCount(0)
  if (mobile) await expect(result).not.toHaveAttribute('data-reveal', 'true')
  await expect(shop.locator('.draw-history')).toHaveCount(0)
  await expect(result).toHaveAttribute('data-kind', saved.kind)
  const sequence = [...seals, ending[saved.kind]]
  await expect.poll(() => notes(page)).toEqual(sequence)
  await expect(result.locator('h3')).toBeVisible()
  await balances(page, finalCoins)
  await expect(result.locator('h3')).toBeInViewport()
  await countdown(ticket)
  const inspect = result.locator('.ticket-view')
  await expect(inspect).not.toHaveAttribute('inert')
  await expect(inspect).toHaveAccessibleName(mobile ? 'Enlarge ticket' : 'Рассмотреть билет')
  const stub = result.locator('.draw-receipt')
  const small = await stub.boundingBox()
  if (mobile) await inspect.tap()
  else await inspect.press('Enter')
  await expect(inspect).toHaveAttribute('aria-expanded', 'true')
  await expect(stub).toBeInViewport({ ratio: 0.98 })
  expect((await stub.boundingBox()).width).toBeGreaterThan(small.width * 1.6)
  expect(await symbols(result)).toEqual(printed)
  if (mobile) await inspect.tap()
  else await page.keyboard.press('Escape')
  await expect(inspect).toHaveAttribute('aria-expanded', 'false')
  await expect(result.locator('h3')).toBeVisible()
  if (mobile) {
    // The first tap after a rapid scratch must go straight back to Supplies.
    await back.tap()
    await draw.tap()
  } else {
    await back.click()
    await draw.click()
  }
  await expect(result).toHaveAttribute('data-kind', saved.kind)
  expect(await symbols(result)).toEqual(printed)
  await expect(result).not.toHaveAttribute('data-reveal', 'true')
  expect(
    await result.evaluate((node) => node.getAnimations({ subtree: true }).map((a) => a.animationName)),
  ).not.toContain('draw-land')
  await balances(page, finalCoins)
  await countdown(ticket)
  expect(app.store.me(guest.id).lastDraw).toEqual(saved)
  expect(requests.slice(start)).toEqual(['lottery'])
  expect(await notes(page)).toEqual(sequence)
  await touch?.detach()
  await page.close()
}

// Substitute only the receipt in each isolated player's view. The gesture,
// server acknowledgement, decoder, cancellation and result UI are all real.
async function checkEndings() {
  const read = app.store.me
  for (const kind of ['coins', 'gift', 'jackpot', 'miss', 'full', 'muted']) {
    const guest = app.store.login().result
    const phone = kind === 'miss'
    const page = await tab(phone, guest.token)
    const { shop, draw, ticket, result } = await open(page)
    const sound = shop.locator('.gift-sound')
    const prize = kind === 'full' ? 'gift' : kind === 'muted' ? 'coins' : kind
    app.store.me = (id, ...args) => {
      const me = read(id, ...args)
      if (id !== guest.id || !me.lastDraw) return me
      const item = kind === 'gift' ? me.items[0] : undefined
      return {
        ...me,
        lastDraw: { at: me.lastDraw.at, kind: prize, item, coins: item ? 0 : DRAW[prize].coins },
      }
    }
    const downloads = []
    page.on('request', (req) => {
      if (req.url().endsWith('/sounds/lottery.mp3')) downloads.push(req.url())
    })
    if (kind === 'muted') await sound.click()
    await draw.click()
    await expect(shop.locator('[data-scratch-card]')).toHaveAttribute('data-enabled', 'true')
    await ticket.press('Enter')
    await expect(result).toHaveAttribute('data-kind', prize)
    if (kind === 'muted') {
      await sound.click()
      expect(downloads).toEqual([])
      expect(await cues(page)).toEqual([])
    } else {
      const outcome = ending[kind === 'full' ? 'coins' : kind]
      await expect.poll(() => notes(page)).toEqual(phone ? [outcome] : [...seals, outcome])
      expect(downloads).toHaveLength(1)
      if (!phone) {
        const [first, second, third, finale] = await cues(page)
        expect(second.when - first.when).toBeCloseTo(0.115, 2)
        expect(third.when - second.when).toBeCloseTo(0.115, 2)
        expect(finale.when - third.when).toBeGreaterThan(0.2)
        await sound.click()
        await expect.poll(async () => (await cues(page)).every((v) => v.ended)).toBe(true)
        await sound.click()
        expect(await notes(page)).toEqual([...seals, outcome])
      }
    }
    app.store.me = read
    await page.close()
  }
}

// Two server deadlines, no further actions or reloads. The browser clock is
// deliberately an hour behind and advances less than a socket heartbeat.
async function checkReminderTimers() {
  const guest = app.store.login().result
  const read = app.store.me
  const start = Date.now()
  app.store.me = (id, ...args) => {
    const view = read(id, ...args)
    if (id !== guest.id) return view
    return { ...view, coinsAt: start + 6000, lotteryAt: start + 16000 }
  }
  const page = await tab(false, guest.token, true)
  const market = page.locator('.market')
  await expect(market).toBeVisible()
  await expect(page.locator('.offline')).toHaveCount(0)
  await badge(page)
  await page.clock.fastForward(9500)
  await badge(page, 'coins')
  await expect(market).toHaveAccessibleDescription(/50 монет бесплатно/)
  await page.clock.fastForward(8500)
  await badge(page, 'both')
  await page.close()
  app.store.me = read
}

try {
  const [desktop, phone] = await Promise.all([tab(false), tab(true)])
  const [a, b] = await Promise.all([open(desktop), open(phone)])
  await expect(a.claim).toHaveAccessibleName(/50 монет/)
  await expect(b.claim).toHaveAccessibleName(/50 coins/)
  await expect(b.claim).toBeInViewport({ ratio: 0.95 })
  await expect(b.draw).toBeInViewport({ ratio: 0.95 })
  await fits(b.shop)

  await a.claim.dblclick()
  await countdown(a.claim)
  await countdown(b.claim)
  await Promise.all([badge(desktop, 'lottery'), badge(phone, 'lottery')])
  const claimed = player()
  expect(claimed.coins).toBe(before.coins + HOURLY_COINS)
  expect(claimed.lotteryAt).toBe(before.lotteryAt)
  expect(requests).toEqual(['hourlyCoins'])
  await expect(phone.locator('.purse .coins')).toHaveText(String(claimed.coins))

  await a.draw.press('Space')
  await b.draw.tap()
  await checkPrizes(a.shop, false)
  await checkPrizes(b.shop, true)
  await expect(a.ticket).toBeEnabled()
  await expect(b.ticket).toBeEnabled()
  await fits(b.shop)
  await phone.setViewportSize({ width: 568, height: 320 })
  await b.ticket.tap()
  await expect(a.result).toBeVisible()
  const after = player()
  const { kind, coins, item } = after.lastDraw
  expect(Object.keys(DRAW)).toContain(kind)
  expect(coins).toBe(item ? 0 : DRAW[kind].coins)
  expect(after.coins).toBe(claimed.coins + coins)
  expect(after.coinsAt).toBe(claimed.coinsAt)
  expect(after.giftAt).toBe(before.giftAt)
  expect(after.items.length).toBe(before.items.length + Number(kind === 'gift'))
  if (kind === 'gift') expect(after.items.at(-1)).toMatchObject(item)
  for (const view of [a, b]) {
    await expect(view.result).toHaveAttribute('data-kind', kind)
    await checkPrizes(view.shop, view === b)
    await expect(view.shop.locator('.draw-prizes [aria-current=true]')).toHaveCount(
      kind === 'miss' ? 0 : 1,
    )
    if (coins) await expect(view.result).toContainText('+' + coins)
    await countdown(view.ticket)
    await balances(view.shop.page(), after.coins)
  }
  await Promise.all([badge(desktop), badge(phone)])
  // The ticket can require scrolling on short screens. A visible result below
  // the sticky shop header still needs to be readable without scrolling back.
  await expect(b.result).toBeInViewport({ ratio: 0.6 })
  await expect
    .poll(() =>
      b.result.locator('h3').evaluate((text) => {
        const { x, y, width, height } = text.getBoundingClientRect()
        return text.contains(document.elementFromPoint(x + width / 2, y + height / 2))
      }),
    )
    .toBe(true)
  await b.back.tap()
  await countdown(b.claim)
  await phone.setViewportSize({ width: 320, height: 480 })
  await phone.reload()
  const replay = await open(phone, null)
  await countdown(replay.claim)
  await replay.draw.tap()
  await expect(replay.result).toHaveAttribute('data-kind', kind)
  await countdown(replay.ticket)
  await fits(replay.shop)
  await replay.back.tap()
  await countdown(replay.claim)
  await desktop.keyboard.press('Escape')
  await expect(a.draw).toBeFocused()
  await desktop.keyboard.press('Escape')
  await expect(desktop.locator('.market')).toBeFocused()
  expect(requests).toEqual(['hourlyCoins', 'lottery'])
  expect(player().lastDraw).toEqual(after.lastDraw)

  // Drawing first must leave only the coins reminder, even while the gift is still available.
  const other = await tab(true, app.store.login().result.token)
  const reverse = await open(other)
  await reverse.draw.tap()
  await reverse.ticket.tap()
  await countdown(reverse.ticket)
  await reverse.shop.locator('.close').tap()
  await expect(reverse.shop).toHaveCount(0)
  await badge(other, 'coins')
  await badge(desktop)
  await checkScratch(false)
  await checkScratch(true)
  await checkScratch(false, true)
  await checkEndings()
  await checkReminderTimers()
  expect(errors).toEqual([])
  console.log(
    'Shop rewards passed: reminders, two views, keyboard, scratching, hold, visibility, receipts, rotation, seal notes, all sound endings and mute',
  )
} finally {
  await browser.close()
  await app.close()
}
