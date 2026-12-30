// Run after a build: node scripts/auction-alerts.mjs [--shots] [--en] [--software].
// Two browser clients plus a third, socket-only bidder. Never touch the live database.
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { expect } from '@playwright/test'
import { io } from 'socket.io-client'
import { createGameServer } from '../server/app.mjs'
import { AUCTION_DURATION, auctionPreview } from '../shared/geneAuction.mjs'
import { launchGraphics } from './graphics-browser.mjs'

const english = process.argv.includes('--en')
const browser = await launchGraphics({
  args: ['--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
})
let shift = 0
const app = createGameServer({
  dbPath: ':memory:',
  extras: [],
  twitch: () => false,
  geneAuction: true,
  now: () => Date.now() + shift,
})
const { store } = app
const errors = []
let url, rival
const row = (id) => '[data-alert-item="' + id + '"]'
const lotCard = (id) => '[data-auction-lot="' + id + '"]'
const toast = (kind) => '[data-auction-alert="' + kind + '"]'

function account(name, seller) {
  let { id, token } = store.login().result
  for (let n = 0; seller && seller.me().species === store.me(id).species; n++) {
    if (n >= 40) throw Error('Could not find a compatible tree')
    ;({ id, token } = store.login().result)
  }
  const me = () => store.me(id)
  const act = (payload) => store.act(id, { ...payload, requestId: randomUUID() })
  act({ type: 'profile', name })
  return { id, token, name, me, act, alerts: () => me().auctionAlerts ?? [] }
}
function list(seller, price) {
  const { result } = seller.act({ type: 'auctionList', price, preview: auctionPreview(seller.me()) })
  return store.auction().find((lot) => lot.id === result.id)
}
function offer(bidder, price) {
  const [lot] = store.auction()
  return {
    type: price ? 'auctionBid' : 'auctionBuy',
    id: lot.id,
    price: price ?? lot.price,
    previous: lot.bid,
    preview: auctionPreview(bidder.me(), lot),
  }
}
async function advance(seller, id) {
  // Let the real half-second server sweep publish balances and alerts.
  shift += AUCTION_DURATION + 1000
  await expect.poll(() => seller.alerts()[0]?.lotId).toBe(id)
  expect(store.auction()).toEqual([])
}
async function read(user, id) {
  await expect.poll(() => user.alerts().find((a) => a.id === id)?.read).toBe(true)
}
async function shot(page, name) {
  if (process.argv.includes('--shots'))
    await page.screenshot({ path: 'work/auction-qa/' + name + '.png', animations: 'disabled' })
}

async function client(profile, touch = false) {
  const page = await browser.newPage({
    locale: english ? 'en-US' : 'ru-RU',
    viewport: touch ? { width: 320, height: 568 } : { width: 1366, height: 768 },
    hasTouch: touch,
    isMobile: touch,
    serviceWorkers: 'block',
    reducedMotion: english ? 'no-preference' : 'reduce',
  })
  page.on('pageerror', (err) => errors.push(profile.name + ' ' + err.message))
  page.setDefaultTimeout(10000)
  await page.context().addCookies([{ name: 'wlgtree', value: profile.token, url, httpOnly: true }])
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === url ? r.continue() : r.abort()))
  await page.addInitScript(
    ({ id, touch, english }) => {
      localStorage.setItem('lang', english ? 'en' : 'ru')
      localStorage.setItem('valley-time', touch ? 'manual:720' : 'manual:0')
      localStorage.setItem('guide-' + id, '1')
      localStorage.setItem('paradeMode', 'off')
    },
    { id: profile.id, touch, english },
  )
  const q = (sel) => page.locator(sel)
  const press = async (target) => {
    const loc = typeof target === 'string' ? q(target) : target
    if (touch) await loc.tap()
    else await loc.click()
  }
  async function close() {
    await press('.shade .dialog > header .close')
    await expect(q('.shade .dialog')).toHaveCount(0)
  }
  async function fit() {
    await expect
      .poll(() => q('.shade .dialog').evaluate((el) => el.scrollWidth - el.clientWidth), {
        message: profile.name + ' horizontal overflow',
      })
      .toBeLessThanOrEqual(1)
  }
  async function check(kind) {
    const button = q(toast(kind))
    await expect(button).toBeInViewport({ ratio: 0.98 })
    await expect(q('[data-alert-dismiss]')).toBeInViewport({ ratio: 0.98 })
    for (const control of [button, q('[data-alert-dismiss]')]) {
      await expect
        .poll(
          () =>
            control.evaluate((el) => {
              const r = el.getBoundingClientRect()
              return (
                el.scrollWidth <= el.clientWidth + 1 &&
                el.scrollHeight <= el.clientHeight + 1 &&
                el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
              )
            }),
          { message: profile.name + ' clipped or blocked ' + kind },
        )
        .toBe(true)
    }
  }
  async function menu(target) {
    await press('.square')
    await press(target)
  }
  async function market() {
    await menu(q('.menulist').getByRole('button', { name: english ? 'Gene exchange' : 'Обмен генами' }))
    await press('[data-gene-tab=auction]')
    await expect(q('.gene-auction [data-auction-refresh]')).toHaveAttribute('aria-disabled', 'false')
  }
  async function history() {
    await menu('.menulist [data-alert-inbox]')
    const events = profile.alerts()
    await expect(q('[data-alert-item]')).toHaveCount(events.length)
    expect(
      await q('[data-alert-item]').evaluateAll((nodes) =>
        nodes.map((el) => [el.dataset.alertItem, el.dataset.alertKind]),
      ),
    ).toEqual(events.map((a) => [a.id, a.kind]))
    await fit()
  }
  async function bid(lot, amount) {
    await expect(q('.gene-auction')).toHaveAttribute('data-auction-selected', lot.id)
    await q('.auction-bid input').fill(String(amount))
    await press('[data-auction-bid]')
    await press('[data-auction-confirm=auctionBid]')
    await expect(q('.auction-notice')).toContainText(english ? 'Bid placed' : 'Ставка принята')
    await expect(q(lotCard(lot.id))).toHaveAttribute('data-mine', 'true')
    expect(store.auction()[0]).toMatchObject({ id: lot.id, bid: amount, leader: profile.id })
  }
  async function ready() {
    await expect(q('.rail .bag')).toBeVisible({ timeout: 15000 })
    await expect.poll(() => profile.me().online).toBe(true)
  }
  async function reload() {
    await page.reload({ waitUntil: 'domcontentloaded' })
    await ready()
  }
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await ready()
  return { ...profile, q, page, press, check, fit, close, history, market, bid, reload }
}

async function outbid(mobile, desktop, other, lot) {
  const compete = async (price) => {
    const res = await rival
      .timeout(5000)
      .emitWithAck('act', { ...offer(other, price), requestId: randomUUID() })
    expect(res).toMatchObject({ ok: true })
  }
  await mobile.market()
  await expect(mobile.q(lotCard(lot.id))).toHaveAttribute('data-mine', 'true')
  if (english) {
    await mobile.press(lotCard(lot.id))
    await mobile.press('[data-auction-buy]')
    await expect(mobile.q('[data-auction-confirm=auctionBuy]')).toBeEnabled()
  }
  await compete(9)
  const [first] = mobile.alerts()
  expect(first).toMatchObject({
    kind: 'auctionOutbid',
    amount: 7,
    closed: false,
    lotId: lot.id,
    read: false,
  })
  expect(mobile.me().coins).toBe(150)
  await mobile.check(first.kind)
  if (english) {
    await expect(mobile.q('[data-auction-confirm=auctionBuy]')).toHaveCount(0)
    await expect(mobile.q('.auction-summary')).not.toContainText('You lead')
  } else {
    await expect(mobile.q(lotCard(lot.id))).not.toHaveAttribute('data-mine', 'true')
    await expect(mobile.q(lotCard(lot.id))).not.toContainText('Вы лидируете')
  }
  await shot(mobile.page, 'outbid')
  await mobile.press(toast(first.kind))
  await expect(mobile.q('.gene-auction')).toHaveAttribute('data-auction-selected', lot.id)
  await expect(mobile.q('.auction-bid input')).toHaveValue('')
  await expect(mobile.q('[data-auction-bid]')).toBeDisabled()
  await read(mobile, first.id)
  await mobile.bid(lot, 11)
  await mobile.close()
  await compete()
  const [closed] = mobile.alerts(),
    [sold] = desktop.alerts()
  expect(closed).toMatchObject({
    lotId: lot.id,
    kind: 'auctionOutbid',
    amount: 11,
    closed: true,
    read: false,
  })
  expect(sold).toMatchObject({
    lotId: lot.id,
    kind: 'auctionSold',
    amount: lot.price,
    name: other.name,
    read: false,
  })
  expect(mobile.me().coins).toBe(150)
  await Promise.all([mobile.check(closed.kind), desktop.check(sold.kind)])
  await Promise.all([mobile.press(toast(closed.kind)), desktop.press(toast(sold.kind))])
  await expect(mobile.q('[data-auction-missing="' + lot.id + '"]')).toBeVisible()
  await expect(mobile.q('[data-auction-bid]')).toHaveCount(0)
  await expect(desktop.q('[data-shelf=genes]')).toHaveAttribute('aria-pressed', 'true')
  await read(mobile, closed.id)
  await expect(desktop.q('[data-auction-paid] .coins')).toHaveText(String(desktop.me().coins))
  await read(desktop, sold.id)
  await desktop.close()
  await mobile.close()
  return first
}

async function relist(desktop, mobile, old) {
  await desktop.market()
  await desktop.press('[data-auction-sell]')
  await desktop.q('.auction-price input').fill('59')
  await desktop.press('[data-auction-list]')
  await desktop.press('[data-auction-confirm=auctionList]')
  await expect(desktop.q('.auction-notice')).toContainText(english ? 'Lot listed' : 'Лот выставлен')
  const [next] = store.auction()
  expect(next.from).toBe(desktop.id)
  expect(next.id).not.toBe(old.lotId)
  // Reopen the originally live alert after a reload. Matching by donor
  // instead of lot UUID would allow a bid on this unrelated second vial.
  await mobile.reload()
  await mobile.history()
  await mobile.press(row(old.id))
  await expect(mobile.q('[data-auction-missing="' + old.lotId + '"]')).toBeVisible()
  await expect(mobile.q('[data-auction-selected]')).toHaveCount(0)
  await mobile.press(lotCard(next.id))
  await mobile.bid(next, 17)
  await mobile.close()
  await desktop.page.close()
  await expect.poll(() => desktop.me().online).toBe(false)
  return next
}

async function win(mobile, seller, lot) {
  const { q, press, me, check, close } = mobile
  const [other] = me().geneVials
  const balance = seller.me().coins
  await advance(seller, lot.id)
  expect(seller.me().coins).toBe(balance + 17)
  expect(seller.alerts()[0]).toMatchObject({
    kind: 'auctionSold',
    lotId: lot.id,
    name: mobile.name,
    amount: 17,
    read: false,
  })
  const [won] = mobile.alerts()
  expect(won).toMatchObject({
    kind: 'auctionWon',
    lotId: lot.id,
    name: seller.name,
    amount: 17,
    read: false,
  })
  expect(me().coins).toBe(133)
  expect(me().geneVials.map((v) => v.id)).toEqual([other.id, lot.id])
  await check(won.kind)
  await expect(q('.square .auction-badge')).toHaveText('1')
  await expect(q(toast(won.kind))).toContainText(seller.name)
  await shot(mobile.page, 'win-banner')
  await press(toast(won.kind))
  await read(mobile, won.id)
  const target = q('[data-vial="' + lot.id + '"][data-vial-target][aria-pressed=true]')
  await expect(target).toContainText(seller.name)
  await expect(target).toBeInViewport({ ratio: 0.95 })
  await expect(q('[data-vial][aria-pressed=true]')).toHaveCount(1)
  await mobile.fit()
  await shot(mobile.page, 'won')
  expect(me().grafts).toBe(0)
  expect(me().geneVials).toHaveLength(2)
  // A later click on the same alert must never select the decoy.
  if (english) {
    await press('[data-vial-graft]')
    await press('[data-vial-confirm=graft]')
    await expect(q('[data-graft-id="' + lot.id + '"]')).toBeVisible()
  } else {
    await press('[data-vial-discard]')
    await press('[data-vial-confirm=discardGene]')
  }
  await expect.poll(() => me().geneVials.length).toBe(1)
  expect(me().geneVials).toEqual([other])
  await close()
  await mobile.reload()
  await mobile.history()
  await press(row(won.id))
  await expect(q('[data-vial-missing="' + lot.id + '"]')).toBeVisible()
  await expect(q('[data-vial][aria-pressed=true], [data-vial-graft]')).toHaveCount(0)
  expect(me().grafts).toBe(english ? 1 : 0)
  if (english) {
    await press('[data-vial-history="' + lot.id + '"]')
    await expect(q('[data-graft-id="' + lot.id + '"]')).toContainText(seller.name)
  }
  await close()
}

async function offline(seller) {
  // The sale and both expired listings arrived without a connected client.
  // One dismiss must consume just the newest entry; the others stay in history.
  seller.act({ type: 'buy', key: 'syringe' })
  for (let i = 0; i < 2; i++) {
    const lot = list(seller, 60)
    await advance(seller, lot.id)
    expect(seller.me().syringes).toBe(1)
  }
  const pending = () =>
    seller
      .alerts()
      .filter((a) => !a.read)
      .map((a) => a.id)
  const ids = pending()
  expect(ids).toHaveLength(3)
  const desktop = await client(seller)
  await desktop.check('auctionReturned')
  await expect(desktop.q('.square .auction-badge')).toHaveText('3')
  await expect(desktop.q('.auction-banner-controls button').last()).toHaveText('+2')
  await desktop.press('[data-alert-dismiss]')
  await expect.poll(pending).toEqual(ids.slice(1))
  await expect(desktop.q('[data-auction-alert]')).toHaveCount(0)
  await desktop.reload()
  await desktop.check('auctionReturned')
  if (english) {
    // The automatic timeout never changes the unread state. Holding a
    // focused banner must keep both actions reachable beyond the timeout.
    const banner = desktop.q(toast('auctionReturned'))
    await banner.focus()
    await desktop.page.waitForTimeout(11300)
    await expect(banner).toBeVisible()
    await desktop.page.mouse.move(1, 1)
    await banner.blur()
    await expect(banner).toHaveCount(0, { timeout: 14000 })
    expect(pending()).toEqual(ids.slice(1))
    await expect(desktop.q('.square .auction-badge')).toHaveText('2')
    await desktop.reload()
    await desktop.check('auctionReturned')
    await desktop.press('.auction-banner-controls button:last-child')
    await expect(desktop.q('[data-alert-item][data-unread]')).toHaveCount(2)
    await desktop.fit()
    await desktop.press(row(ids[0]))
    await expect(desktop.q('[data-syringe-return]')).toBeVisible()
    await desktop.press('.dialog > header .auction-inbox-button')
  } else await desktop.history()
  await shot(desktop.page, 'history')
  await desktop.press('[data-alert-read-all]')
  await expect.poll(pending).toEqual([])
  await desktop.reload()
  await desktop.history()
  await desktop.close()
  await expect(desktop.q('[data-auction-alert]')).toHaveCount(0)
}

try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  url = 'http://127.0.0.1:' + app.server.address().port
  if (process.argv.includes('--shots')) await mkdir('work/auction-qa', { recursive: true })
  const seller = account(english ? 'WinterEvergreen1' : 'СевернаяСосна')
  const buyer = account('ЛедянаяКрона', seller)
  const other = account('ТретийУчастник', seller)
  // An unrelated syringe precedes the winning one in the buyer's bag.
  other.act({ type: 'buy', key: 'syringe' })
  other.act({ type: 'sendGene', to: buyer.id })
  seller.act({ type: 'hourlyCoins' })
  for (let i = 0; i < 2; i++) seller.act({ type: 'buy', key: 'syringe' })
  const first = list(seller, 41)
  buyer.act(offer(buyer, 7))
  rival = io(url, {
    extraHeaders: { Cookie: 'wlgtree=' + other.token },
    transports: ['websocket'],
    reconnection: false,
  })
  await Promise.race([
    once(rival, 'connect'),
    once(rival, 'connect_error').then(([error]) => {
      throw error
    }),
  ])
  const desktop = await client(seller)
  const mobile = await client(buyer, true)
  const old = await outbid(mobile, desktop, other, first)
  const next = await relist(desktop, mobile, old)
  await win(mobile, seller, next)
  await offline(seller)
  expect(errors).toEqual([])
  console.log(
    'Auction alerts passed: active and stale bids, exact won vial, sale, returns and read history',
  )
} finally {
  rival?.disconnect()
  await browser.close()
  await app.close()
}
