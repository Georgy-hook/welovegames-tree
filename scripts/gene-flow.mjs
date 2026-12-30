// Run against dist: node scripts/gene-flow.mjs [--shots] [--software]
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { expect } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import { createGameServer } from '../server/app.mjs'
import { donorTraits } from '../shared/genes.mjs'

const shots = process.argv.includes('--shots')
const narrow = process.argv.includes('--narrow')
const errors = []
const browser = await launchGraphics({
  args: ['--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
})
const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false, geneAuction: true })
const { store } = app

function account(name, other) {
  // Swapping just the species lets both players try each other's later auction
  // lots even if the remaining randomly assigned traits are identical.
  for (let i = 0; i < 40; i++) {
    const { id, token } = store.login().result
    const me = () => store.me(id)
    if (other && me().species === other.me().species) continue
    store.act(id, { type: 'profile', name })
    store.act(id, { type: 'hourlyCoins' })
    store.act(id, { type: 'buy', key: 'syringe' })
    return { name, id, token, me }
  }
  throw Error('Could not find a second tree species')
}

async function player(url, profile, touch) {
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: touch
      ? narrow
        ? { width: 320, height: 568 }
        : { width: 390, height: 844 }
      : { width: 1366, height: 768 },
    hasTouch: touch,
    isMobile: touch,
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
  })
  page.on('pageerror', (err) => errors.push(profile.name + ' ' + err.message))
  page.setDefaultTimeout(10000)
  await page.context().addCookies([{ name: 'wlgtree', value: profile.token, url, httpOnly: true }])
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === url ? r.continue() : r.abort()))
  await page.addInitScript(
    ({ id, touch }) => {
      localStorage.setItem('lang', 'ru')
      localStorage.setItem('valley-time', touch ? 'manual:720' : 'manual:0')
      localStorage.setItem('guide-' + id, '1')
      localStorage.setItem('paradeMode', 'off')
    },
    { id: profile.id, touch },
  )
  let reads = 0
  page.on('websocket', (socket) =>
    socket.on('framesent', ({ payload }) => {
      if (typeof payload === 'string' && payload.includes('["gene:lots"')) reads++
    }),
  )
  const q = (selector) => page.locator(selector)
  const press = async (target) => {
    const item = typeof target === 'string' ? q(target) : target
    if (touch) await item.tap()
    else await item.click()
  }
  async function close() {
    await press('.shade .dialog > header .close')
    await expect(q('.shade .dialog')).toHaveCount(0)
  }
  async function check(name) {
    const dialog = q('.shade .dialog')
    await expect(dialog).toBeVisible()
    await expect
      .poll(() => dialog.evaluate((el) => el.scrollWidth - el.clientWidth), {
        message: profile.name + ' ' + name + ' overflow',
      })
      .toBeLessThanOrEqual(1)
    if (!shots || !name) return
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    await dialog.screenshot({ path: 'work/gene-qa/' + name + '.png', animations: 'disabled' })
  }
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await expect(q('.rail .bag')).toBeVisible({ timeout: 15000 })
  await press('.rail .bag')
  await press('[data-shelf=genes]')
  await expect(q('.bag-gene-count')).toHaveText('0')
  await press(q('.bag-inventory > .spread').getByRole('button', { name: 'За шприцем' }))
  await press('[data-buy=syringe]')
  await expect.poll(() => profile.me().syringes).toBe(2)
  await press('[data-back-to-genes]')
  await expect(q('[data-shelf=genes]')).toHaveAttribute('aria-pressed', 'true')
  await expect(q('.bag-gene-supply b')).toHaveText('2')
  await check()
  return { ...profile, q, press, check, close, touch, reads: () => reads }
}

async function help(user) {
  const { q, press, check } = user
  const tip = q('.dialog .gene-help-tip')
  await press('.dialog .gene-help > button')
  await expect(tip).toBeVisible()
  await expect(tip).toBeInViewport({ ratio: 0.98 })
  await check()
  await press('.dialog .gene-help > button')
  await expect(tip).toBeHidden()
}

async function send(sender, recipient) {
  const { q, press, me, check, close } = sender
  await press('.bag-gene-supply button')
  await expect(q('[data-gene-friends]')).toBeDisabled()
  await help(sender)
  await expect(q('.dialog')).not.toContainText('К рейтингу')
  await press('[data-gene-search]')
  await expect(q('.dialog')).not.toContainText('К рейтингу')
  const search = q('.lab-picker input[type=search]')
  await search.fill(sender.name)
  await expect(q('[data-gene-recipient]')).toHaveCount(0)
  await search.fill(recipient.name.toLowerCase())
  const row = '[data-gene-recipient="' + recipient.id + '"]'
  const toggle = q('[data-friend="' + recipient.id + '"]')
  await expect(q(row)).toContainText(recipient.name)
  await expect(q('[data-gene-recipient]')).toHaveCount(1)
  await press(toggle)
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  expect(me().friends).toEqual([recipient.id])
  if (!sender.touch) await check('desktop-search')
  await press('[data-gene-back]')
  await press('[data-gene-friends]')
  await expect(q('[data-gene-recipient]')).toHaveCount(1)
  await press(row)
  await expect(q('.lab-recipient')).toContainText(recipient.name)
  await press('[data-gene-send="' + recipient.id + '"]')
  await expect(q('.soc-feedback[data-action=sendGene]')).toContainText(recipient.name)
  await expect(q('[data-gene-send]')).toHaveCount(0)
  expect(me().syringes).toBe(1)
  await expect(recipient.q('.bag-gene-count')).toHaveText('1')
  const { geneVials: vials, grafts } = recipient.me()
  expect(grafts).toBe(0)
  expect(vials).toHaveLength(1)
  expect(vials[0]).toMatchObject({ from: sender.id, name: sender.name, ...donorTraits(me()) })
  await close()
  await press('.rail .bag')
  await press('[data-shelf=genes]')
}

async function preview(user) {
  const { q, press } = user
  const tree = q('[data-gene-preview]')
  await expect(tree).toHaveAttribute('data-gene-preview', 'after')
  await tree.scrollIntoViewIfNeeded()
  const before = q('[data-preview-before]')
  await press(before)
  await expect(before).toHaveAttribute('aria-pressed', 'true')
  await expect(tree).toHaveAttribute('data-gene-preview', 'before')
  await press(before)
  await expect(before).toHaveAttribute('aria-pressed', 'false')
  await expect(tree).toHaveAttribute('data-gene-preview', 'after')
  await expect(tree.locator('.fir-portrait .winter-fir:not([data-waiting])')).toBeVisible({
    timeout: 15000,
  })
}

async function graft(user) {
  const { q, press, me, check, close } = user
  const {
    geneVials: [vial],
    color,
    species,
  } = me()
  expect(vial.species).not.toBe(species)
  const card = q('[data-vial="' + vial.id + '"]')
  await expect(card).toContainText(vial.name)
  await press(card)
  await help(user)
  await press('[data-graft-trait=species]')
  await preview(user)
  if (!narrow) await expect(q('[data-vial-graft]')).toBeInViewport({ ratio: 0.99 })
  await check(user.touch ? 'mobile-preview' : null)
  await press('[data-vial-graft]')
  await expect(q('[data-vial-confirm]')).toBeEnabled()
  expect(me().geneVials).toEqual([vial])
  expect(me().grafts).toBe(0)
  await press('[data-vial-confirm]')
  const fresh = q('.genealogy [data-new-graft]')
  await expect(fresh).toContainText(vial.name)
  await expect(fresh).toHaveAttribute('data-graft-id', vial.id)
  await expect(fresh.locator('[data-gene-trait]')).toHaveCount(1)
  await expect(fresh.locator('[data-gene-trait=species]')).toBeVisible()
  expect(me()).toMatchObject({
    color,
    species: vial.species,
    grafts: 1,
    geneVials: [],
    geneHistory: [{ ...vial, trait: 'species' }],
  })
  await check(user.touch ? null : 'desktop-history')
  await close()
  await expect(q('.rail .bag .badge')).toHaveCount(0)
  await press('.growth [data-genetics-open="1"]')
  await expect(q('.genealogy [data-graft-id="' + vial.id + '"]')).toContainText(vial.name)
  await expect(q('.genealogy [data-new-graft]')).toHaveCount(0)
  await press('[data-gene-donor="' + vial.from + '"]')
  await expect(q('.view')).toHaveAttribute('data-view', vial.from)
  await expect(q('.growth [data-genetics-open]')).toHaveCount(0)
  await press('.actions .emerald')
  await expect(q('.view')).toHaveAttribute('data-view', 'my')
  await expect(q('.growth [data-genetics-open="1"]')).toBeVisible()
  expect(user.reads()).toBe(0)
}

async function market(user) {
  const { q, press } = user
  // A donor can change their tree between visits. Open exchange directly,
  // even when the rankings shortcut points to the recent visits list.
  await press('.square')
  await press(q('.menulist').getByRole('button', { name: 'Обмен генами' }))
  await expect(q('.gene-lab .soc-link')).toHaveCount(0)
  await press('[data-gene-tab=auction]')
  await expect(q('[data-auction-sell]')).toBeEnabled()
  await help(user)
  expect(user.reads()).toBe(1)
}

async function trade(seller, buyer, price, bid) {
  const { q, press, me } = buyer
  const sellerCoins = seller.me().coins
  const buyerCoins = me().coins
  const tree = donorTraits(me())
  await seller.press('[data-auction-sell]')
  const field = seller.q('.auction-price input')
  await field.fill('0')
  await expect(seller.q('[data-auction-list]')).toBeDisabled()
  await field.fill(String(price))
  await seller.press('[data-auction-list]')
  await expect(seller.q('[data-auction-confirm=auctionList]')).toBeEnabled()
  expect(store.auction()).toEqual([])
  expect(seller.me().syringes).toBe(1)
  await seller.press('[data-auction-confirm=auctionList]')
  await expect(seller.q('.auction-notice')).toHaveText('Лот выставлен')
  const [lot] = store.auction()
  expect(lot).toMatchObject({ price, from: seller.id, name: seller.name, ...donorTraits(seller.me()) })
  const card = '[data-auction-lot="' + lot.id + '"]'
  await expect(seller.q(card)).toHaveAttribute('data-mine', 'true')
  expect(seller.me().syringes).toBe(0)
  // Remote changes should flag the stale list, not fetch one per notification.
  await expect(q('.auction-update')).toBeEnabled()
  await expect(q(card)).toHaveCount(0)
  await press('.auction-update')
  await expect(q(card)).toContainText(seller.name)
  await press(card)
  await press('[data-graft-trait=species]')
  await preview(buyer)
  await expect(q('[data-gene-trait=species]')).toBeVisible()
  await buyer.check(buyer.touch ? 'mobile-auction' : null)
  expect(me().coins).toBe(buyerCoins)
  expect(me().geneVials).toEqual([])
  if (bid) {
    await q('.auction-bid input').fill(String(bid))
    await press('[data-auction-bid]')
    await press('[data-auction-confirm=auctionBid]')
    await expect(q('.auction-notice')).toHaveText('Ставка принята')
    expect(me().coins).toBe(buyerCoins - bid)
    await expect(q(card)).toHaveAttribute('data-mine', 'true')
    await press(card)
  }
  await press('[data-auction-buy]')
  await expect(q('[data-auction-confirm=auctionBuy] .auction-money')).toHaveText(String(price - bid))
  expect(me().geneVials).toEqual([])
  await press('[data-auction-confirm=auctionBuy]')
  await expect(q('.auction-notice')).toContainText('Шприц в рюкзаке')
  await expect(q('.auction-empty')).toBeVisible()
  expect(store.auction()).toEqual([])
  expect(seller.me().coins).toBe(sellerCoins + price)
  expect(me().coins).toBe(buyerCoins - price)
  expect(me().geneVials).toHaveLength(1)
  expect(me().geneVials[0]).toMatchObject({
    id: lot.id,
    from: seller.id,
    name: seller.name,
    ...donorTraits(lot),
  })
  expect(donorTraits(me())).toEqual(tree)
  expect(me().grafts).toBe(1)
}

try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  if (shots) await mkdir('work/gene-qa', { recursive: true })
  const a = account('ЛеснойМаяк')
  const b = account('СнежнаяПочта', a)
  const desktop = await player(url, a, false)
  const mobile = await player(url, b, true)
  await send(desktop, mobile)
  expect(mobile.me().friends).toEqual([])
  await send(mobile, desktop)
  await graft(desktop)
  await graft(mobile)
  await market(desktop)
  await market(mobile)
  await trade(desktop, mobile, 27, 9)
  await trade(mobile, desktop, 31, 0)
  // Each user opened the catalog once, refreshed a stale list once, then
  // received one fresh catalog for each action (sell, buy, optional bid).
  for (const user of [desktop, mobile]) {
    const [vial] = user.me().geneVials
    if (user.touch) await user.press('[data-gene-tab=genes]')
    else {
      await user.press('.auction-notice button')
      await expect(user.q('[data-shelf=genes]')).toHaveAttribute('aria-pressed', 'true')
    }
    await expect(user.q('[data-vial="' + vial.id + '"]')).toContainText(vial.name)
    await user.close()
    await expect(user.q('.rail .bag .badge')).toHaveText('1')
    expect(user.reads()).toBe(user.touch ? 5 : 4)
    await user.press('.rail .bag')
    await user.press('[data-shelf=genes]')
    await user.press('[data-vial-discard]')
    await user.press('.vial-actions .soft')
    expect(user.me().geneVials).toHaveLength(1)
    await user.press('[data-vial-discard]')
    await user.press('[data-vial-confirm=discardGene]')
    await expect(user.q('.vial-empty')).toBeVisible()
    expect(user.me().geneHistory).toHaveLength(1)
    await user.close()
  }
  await desktop.press('.square')
  await desktop.press(desktop.q('.menulist').getByRole('button', { name: 'Обмен генами' }))
  await desktop.press('[data-gene-tab=auction]')
  await desktop.press('[data-auction-sell]')
  await desktop.press('.gene-auction .btn')
  await desktop.press('[data-back-to-genes]')
  await expect(desktop.q('[data-gene-tab=auction]')).toHaveAttribute('aria-pressed', 'true')
  await desktop.close()
  expect(errors).toEqual([])
  console.log('RU desktop and touch passed: friends, live gifts, graft history, bids and buyouts')
} finally {
  await browser.close()
  await app.close()
}
