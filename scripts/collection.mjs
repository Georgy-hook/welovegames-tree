// Real browser against a separate in-memory database. Never credits a live account.
import { expect } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import { createGameServer } from '../server/app.mjs'
import { twitchCatalog } from '../server/twitch.mjs'
import assert from 'node:assert/strict'
const extras = await twitchCatalog()
assert(extras.length > 0, 'Enable Twitch emotes for this test.')
const app = createGameServer({ dbPath: ':memory:', extras, twitch: () => false })
const capture = process.argv.includes('--capture')
await new Promise((r) => app.server.listen(0, '127.0.0.1', r))
const url = 'http://127.0.0.1:' + app.server.address().port
const browser = await launchGraphics()
const issues = []
try {
  const p = await browser.newPage({ viewport: { width: 1366, height: 840 } })
  p.setDefaultTimeout(5800)
  p.on('pageerror', (e) => issues.push(e.message))
  const get = (selector) => p.locator(selector)
  const click = (selector) => get(selector).first().click()
  const hit = (name) => p.getByRole('button', { name, exact: true }).click()
  const close = () => p.keyboard.press('Escape')
  const shot = async (name, selector = '.shade .dialog') => {
    await p.waitForTimeout(360)
    const el = get(selector)
    await expect(el).toBeVisible()
    const excess = await el.evaluate((x) => x.scrollWidth - x.clientWidth)
    assert(excess < 3, name + ' overflows ' + excess + 'px')
    if (capture) await el.screenshot({ path: 'work/v2/' + name + '.png' })
  }
  const session = await (await p.request.post(url + '/api/session')).json()
  const me = session.me.id
  // Decode the actual response once. The lab uses this texture as a CSS
  // background on every bough, so there is no <img> to wait on per branch.
  const [pine] = await Promise.all([p.waitForResponse(/\/assets\/pine-[\w-]+\.webp$/), p.goto(url)])
  assert(pine.ok())
  const loaded = await p.evaluate(
    async (data) => {
      const img = new Image()
      img.src = 'data:image/webp;base64,' + data
      await img.decode()
      return img.complete && img.naturalWidth > 0 && img.naturalHeight > 0
    },
    (await pine.body()).toString('base64'),
  )
  assert(loaded)
  await p.waitForSelector('.avatar')
  await get('.offline').waitFor({ state: 'hidden' })
  await click('.square')
  await hit('Обмен генами')
  await expect(get('.lab-colors button')).toHaveCount(4)
  await hit('Голубой')
  await expect(get('.lab-colors button[aria-pressed=true]')).toHaveAttribute('aria-label', 'Голубой')
  await shot('solo')
  await close()
  await click('.replace-star')
  await expect(get('.replace-star')).toHaveAttribute('aria-expanded', 'true')
  await p.keyboard.press('ArrowLeft')
  await expect(get('.replace-star img')).toHaveAttribute('src', '/art/top-crown.webp')
  await expect(get('.topper-info')).toContainText('1050')
  await close()
  await expect(get('.replace-star img')).toHaveAttribute('src', '/hud/top-gold.webp')
  await expect(get('.replace-star')).toBeFocused()
  await click('.replace-star')
  await click('[data-topper-step="prev"]')
  await click('[data-topper-action="shop"]')
  await expect(get('[data-topper="crown"]')).toHaveAttribute('aria-pressed', 'true')
  await expect(get('.wardrobe .btn')).toContainText('Не хватает')
  await click('.wardrobe .btn')
  await expect(get('.wg-choice')).toHaveCount(6)
  await close()
  assert.equal(app.store.me(me).coins, 150)
  app.store.reward(me, 1800)
  const entry = extras.find((e) => e.animated)
  for (const key of [entry.key, entry.key, 'toy1', 'toy2', 'toy5', 'toy6'])
    app.store.act(me, { type: 'buy', key })
  for (const [i, name] of ['Снежинка', 'Лис', 'Мандарин', 'Чайник', 'Туман'].entries()) {
    const { id } = app.store.login().result
    app.store.act(id, { type: 'profile', name })
    for (let n = 0; n < i % 4; n++) app.store.act(id, { type: 'feed' })
  }
  await p.goto(url)
  await p.waitForSelector('.avatar')
  await get('.offline').waitFor({ state: 'hidden' })
  await click('.square')
  await shot('menu')
  await hit('Обмен генами')
  await get('.lab-window').waitFor()
  const recipient = await get('.lab-recipient .look-name').innerText()
  await hit('Продать')
  await get('.lab-cost .field').fill('37')
  await click('.lab-compose .btn')
  await expect(get('.lab-recipient .look-name')).toHaveText(recipient)
  await expect(get('.lab-cost .field')).toHaveValue('37')
  await expect(get('.lab-charge')).toBeVisible()
  await click('.lab-compose .btn')
  await hit('Отозвать предложение')
  await expect(get('.lab-charge')).toBeVisible()
  assert.equal(app.store.me(me).syringes, 1)
  await close()
  await click('.square')
  await hit('Обмен генами')
  await shot('lab')
  if (capture) await p.screenshot({ path: 'work/v2/greenhouse.png' })
  await close()
  await click('.shortcut.social')
  await shot('rank')
  await close()
  await click('.chat-button')
  await click('.chat-emotes')
  await click('.emote-grid button')
  await hit('Отправить')
  await expect(get('.chat-msg bdi > :is(img,.emote-code)')).toHaveCount(1)
  await shot('dock', '.chat-dock')
  await click('.chat-dock .close')
  await click('.market')
  await shot('shop')
  await hit('Игрушки')
  await expect(get('.product-card').first()).toContainText('wlg')
  await get('.filters select').first().selectOption('gif')
  await expect(get('.product-card').first()).toContainText('GIF')
  await get('input[type=search]').fill('wlgParty')
  await expect(get('.product-card').first()).toContainText('wlgParty')
  await shot('filter')
  await close()
  await expect(get('input[type=search]')).toHaveValue('')
  await expect(get('input[type=search]')).toBeFocused()
  await close()
  await click('.actions .azure')
  await expect(get('.copies').first()).toBeVisible()
  await shot('bag')
  await get('.filters select').first().selectOption('copies')
  await click('.product-card')
  await hit('Повесить на ёлку')
  await click('.place')
  await p.waitForTimeout(3000)
  await click('.replace-star')
  const balance = app.store.me(me).coins
  await click('[data-topper-step="next"]')
  await expect(get('.replace-star img')).toHaveAttribute('src', '/art/top-ice.webp')
  await click('[data-topper-action="shop"]')
  await expect(get('[data-topper="ice"]')).toHaveAttribute('aria-pressed', 'true')
  await shot('toppers')
  assert.equal(app.store.me(me).coins, balance)
  assert.equal(app.store.me(me).topper, 'gold')
  await click('.wardrobe .btn')
  await expect(get('.replace-star img')).toHaveAttribute('src', '/art/top-ice.webp')
  assert.equal(app.store.me(me).coins, balance - 320)
  // Equipping closes the overlay with history.back(). A simultaneous reload
  // can be cancelled by that same-document navigation in Chromium.
  await p.waitForFunction(() => !document.querySelector('.shade .dialog') && !history.state?.wlgOverlay)
  await p.reload()
  await expect(get('.replace-star img')).toHaveAttribute('src', '/art/top-ice.webp')
  await click('.replace-star')
  await click('[data-topper-step="prev"]')
  await click('[data-topper-action="equip"]')
  await expect(get('.topper-picker')).toHaveCount(0)
  assert.equal(app.store.me(me).topper, 'gold')
  await expect(get('.replace-star img')).toHaveAttribute('src', '/hud/top-gold.webp')
  assert.equal(app.store.me(me).coins, balance - 320)
  await click('.shortcut.games')
  await expect(get('.wg-choice')).toHaveCount(6)
  await shot('games')
  for (const kind of ['snake', 'match', 'memory', 'lights', 'catch', 'snow']) {
    await click('.wg-choice[data-kind="' + kind + '"]')
    await expect(get(kind === 'snow' ? '.wg-search' : '.wg-' + kind)).toBeVisible()
    await shot(kind === 'memory' ? 'pairs' : kind)
    if (capture && kind === 'snake') await p.screenshot({ path: 'work/v2/rink.png' })
    await close()
    await expect(get('.wg-choice[data-kind="' + kind + '"]')).toBeFocused()
  }
  await close()
  await p.setViewportSize({ width: 320, height: 568 })
  await click('.actions .azure')
  await shot('bag-mobile')
  await hit('Верхушки')
  await shot('tops-mobile')
  await close()
  await click('.square')
  await hit('Обмен генами')
  for (const phase of ['before', 'after']) {
    const tree = get('[data-preview="' + phase + '"]')
    await expect(tree).toBeInViewport({ ratio: 0.99 })
    await expect
      .poll(() =>
        tree.evaluate((n, texture) => {
          const { width, height } = n.getBoundingClientRect()
          const branches = [...n.querySelectorAll('.winter-shoot')]
          return (
            width > 45 &&
            height > 60 &&
            branches.length > 100 &&
            branches.every((branch) => {
              const { backgroundImage } = getComputedStyle(branch)
              return (
                branch.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
                branch.offsetWidth > 0 &&
                branch.offsetHeight > 0 &&
                backgroundImage === 'url("' + texture + '")'
              )
            })
          )
        }, pine.url()),
      )
      .toBe(true)
  }
  await shot('lab-mobile')
  await expect(get('.lab-compose .btn')).toBeInViewport({ ratio: 0.93 })
  await close()
  assert.deepEqual(issues, [])
  console.log('Collection, emotes, shop, search, lab, 6 games and persistent topper changes passed')
} finally {
  await browser.close()
  await app.close()
}
