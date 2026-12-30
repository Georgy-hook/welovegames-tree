// Run after a build. A fresh browser and a new guest for each route. No fixtures
// in the user's profile or real Twitch requests. Optional --capture saves three local QA views.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { discoveryKeys, discoveryCount } from '../shared/discoveries.mjs'
import { launchGraphics } from './graphics-browser.mjs'

const game = createGameServer({
  dbPath: ':memory:',
  extras: [],
  twitch: () => false,
  percent: () => 99,
  mutagenRoll: () => 99,
})
const { store } = game
const faults = []
async function capture(page, name) {
  if (!process.argv.includes('--capture')) return
  await page.waitForTimeout(410)
  await page.screenshot({ path: 'work/duck/' + name + '.png' })
}
const targets = {
  feed: '.actions .emerald',
  decorate: '.actions .azure',
  shared: '.tree-tabs button:last-child',
}
const next = '[data-duck-next]'
const skip = '[data-duck-skip]'
const tip = '[data-duck-tip]'
const decorating = '[data-duck-bag],[data-duck-branch]'
const cheer = '[data-duck-tip=shared][data-duck-cheer]'
const browser = await launchGraphics({ args: ['--mute-audio'] })
let url

// Use the bounds and the hit targets. A transparent overlay can intercept
// touches without clipping text or overlapping another button visually.
async function step(page, key, target = targets[key]) {
  const panel = page.locator('[data-duck-tip=' + key + ']')
  await expect(panel).toBeVisible()
  await expect(page.locator('[data-duck-target]')).toHaveCount(1)
  await expect(page.locator(target)).toHaveAttribute('data-duck-target', key)
  await expect(panel.locator('p')).not.toBeEmpty()
  await page.evaluate(() => document.fonts.ready)
  const { width, height } = page.viewportSize()
  await expect
    .poll(
      () =>
        panel.evaluate((tip, selectors) => {
          const issues = []
          const bounds = tip.getBoundingClientRect()
          const hit = (el) => {
            const box = el.getBoundingClientRect()
            const x = box.x + box.width / 2,
              y = box.y + box.height / 2
            return el.contains(document.elementFromPoint(x, y))
          }
          const fits = (el, label) => {
            const box = el.getBoundingClientRect()
            if (
              box.left < -1 ||
              box.top < -1 ||
              box.right > innerWidth + 1 ||
              box.bottom > innerHeight + 1
            )
              issues.push(label + ' outside viewport')
            // The arrow intentionally extends beyond the tip towards its target.
            if (
              el !== tip &&
              el.clientWidth &&
              (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
            )
              issues.push(label + ' content clipped')
          }
          fits(tip, 'tip')
          fits(tip.querySelector('p'), 'text')
          const duck = tip.querySelector('img')
          if (!duck?.naturalWidth) issues.push('missing duck')
          const arrow = tip.querySelector('.duck-arrow')
          const aim = document.querySelector('[data-duck-target]')
          if (!arrow?.naturalWidth || !aim) issues.push('missing pointer')
          else {
            fits(arrow, 'arrow')
            const rect = arrow.getBoundingClientRect()
            const angle = (parseFloat(getComputedStyle(arrow).rotate) * Math.PI) / 180
            const distance = arrow.offsetWidth / 2
            const button = aim.getBoundingClientRect()
            const overlap = (a, b) =>
              Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
              Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
            if (overlap(bounds, rect) > 28) issues.push('pointer covered')
            for (const other of document.querySelectorAll(
              '.growth,.hourly,.rail .shortcut,.chat-button',
            )) {
              if (overlap(bounds, other.getBoundingClientRect()) > 15)
                issues.push('covered ' + other.className)
            }
            let pointsToTarget = false
            for (let d = distance - 2; d <= distance + 18; d++) {
              const x = rect.x + rect.width / 2 + Math.cos(angle) * d
              const y = rect.y + rect.height / 2 + Math.sin(angle) * d
              if (x >= button.left && x <= button.right && y >= button.top && y <= button.bottom)
                pointsToTarget = true
            }
            if (!pointsToTarget || arrow.offsetWidth < 10) issues.push('pointer misses target')
            const dock = document.querySelector('.chat-dock')?.getBoundingClientRect()
            if (
              dock &&
              Math.min(dock.right, bounds.right) > Math.max(dock.left, bounds.left) + 1 &&
              Math.min(dock.bottom, bounds.bottom) > Math.max(dock.top, bounds.top) + 1
            )
              issues.push('chat covered')
          }
          for (const selector of ['[data-duck-skip]', '[data-duck-next]']) {
            const button = tip.querySelector(selector)
            if (!button || !hit(button)) issues.push(selector + ' blocked')
            else fits(button, selector)
          }
          for (const selector of selectors) {
            const button = document.querySelector(selector)
            if (!button || !hit(button)) issues.push(selector + ' blocked')
            if (!button) continue
            const box = button.getBoundingClientRect()
            if (
              Math.min(box.right, bounds.right) - Math.max(box.left, bounds.left) > 1 &&
              Math.min(box.bottom, bounds.bottom) - Math.max(box.top, bounds.top) > 1
            )
              issues.push(selector + ' covered by tip')
          }
          return issues
        }, Object.values(targets)),
      { message: key + ' at ' + width + 'x' + height },
    )
    .toEqual([])
}

async function clear(page) {
  await expect(page.locator(tip + ',' + decorating + ',[data-duck-suggest]')).toHaveCount(0)
  await expect(page.locator('[data-duck-target]')).toHaveCount(0)
}

async function coach(page, phase) {
  const box = page.locator(phase === 'branch' ? '[data-duck-branch]' : '[data-duck-bag=' + phase + ']')
  await expect(box).toBeInViewport({ ratio: 0.97 })
  await expect(page.locator(decorating)).toHaveCount(1)
  await expect(page.locator(tip)).toHaveCount(0)
  const duck = box.locator('img').first()
  await expect(duck).toBeVisible()
  await expect.poll(() => duck.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0)
  await expect(box.locator(skip)).toBeInViewport({ ratio: 0.98 })
  await box.locator(skip).click({ trial: true })
  if (phase === 'branch') {
    await expect(page.locator('.duck-perch-arrow')).toBeVisible()
    await expect
      .poll(
        () =>
          box.evaluate((tip) => {
            const a = tip.getBoundingClientRect()
            return ['.hanging.preview', '.duck-perch-arrow', '.place-help'].filter((selector) => {
              const b = document.querySelector(selector).getBoundingClientRect()
              return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
            })
          }),
        { message: 'The guide covers the hook, arrow or controls' },
      )
      .toEqual([])
  }
}

async function modal(page, kind) {
  const dialog = page.locator('.modal-' + kind + ' .dialog')
  await expect(dialog).toBeVisible()
  await expect(page.locator(tip)).toBeHidden()
  await expect
    .poll(
      () =>
        dialog.evaluate((el) => {
          const button = el.querySelector('header .close')
          if (!button || el.scrollWidth > el.clientWidth + 1) return false
          const box = button.getBoundingClientRect()
          return button.contains(
            document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2),
          )
        }),
      { message: kind + ' close button or horizontal overflow' },
    )
    .toBe(true)
}

async function guest([width, height, lang, theme], route = '', expectedView = 'my') {
  const mobile = width < 700
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: lang === 'en' ? 'reduce' : 'no-preference',
  })
  const page = await context.newPage()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (error) => faults.push(error.message))
  await context.route('**/*', (r) =>
    new URL(r.request().url()).origin === url ? r.continue() : r.abort(),
  )
  await page.addInitScript(
    ({ lang, theme }) => {
      if (window !== top) return
      localStorage.setItem('lang', lang)
      localStorage.setItem('valley-time', theme === 'day' ? 'manual:720' : 'manual:0')
      localStorage.setItem('paradeMode', 'off')
      // Catch a one-frame welcome that disappears as a friend's tree loads.
      window.welcomeSeen = false
      const observer = new MutationObserver(() => {
        if (document.querySelector('[data-duck-tip],[data-duck-bag],[data-duck-branch],.modal-guide')) {
          window.welcomeSeen = true
          observer.disconnect()
        }
      })
      observer.observe(document, { subtree: true, childList: true })
    },
    { lang, theme },
  )
  await page.goto(url + route)
  const q = (s) => page.locator(s)
  const use = (locator) => (mobile ? locator.tap() : locator.click())
  const press = (s) => use(q(s))
  const escape = () => page.keyboard.press('Escape')
  const ready = async () => {
    await expect(q('.view')).toHaveAttribute('data-view', expectedView)
    await expect(q('.view .winter-fir[data-presents=solid]')).toBeVisible()
    await expect(q('.offline')).toBeHidden()
  }
  await ready()
  const cookie = (await page.context().cookies(url)).find((c) => c.name === 'wlgtree')
  const id = store.session(cookie.value)
  const me = () => store.me(id)
  expect(me().registered).toBe(false)
  const initial = me()
  function resources() {
    const { coins, food, height, items, contribution, discoveries } = me()
    return { coins, food, height, items, contribution, discoveries }
  }
  const untouched = resources()
  const finished = async () => {
    await clear(page)
    await expect.poll(() => page.evaluate((id) => localStorage.getItem('guide-' + id), id)).toBe('1')
  }
  const absent = async () => {
    await clear(page)
    await expect(q('.modal-guide')).toHaveCount(0)
    expect(await page.evaluate(() => window.welcomeSeen), 'unexpected welcome on ' + route).toBe(false)
  }
  const reload = async () => {
    await page.waitForFunction(() => !history.state?.wlgOverlay)
    await page.reload()
    await ready()
    await absent()
  }
  const replay = async () => {
    await press('.identity .square')
    await modal(page, 'menu')
    await use(page.getByText(lang === 'ru' ? 'Как играть' : 'How to play', { exact: true }))
    await modal(page, 'guide')
    await press('.modal-guide [data-duck-replay]')
    await step(page, 'feed')
  }
  const album = async (keys) => {
    await press('.identity .square')
    await press('.modal-menu [data-duck-album]')
    await modal(page, 'discoveries')
    const entries = q('.modal-discoveries [data-discovery]')
    await expect(entries).toHaveCount(discoveryKeys.length)
    for (const key of keys)
      await expect(q('.modal-discoveries [data-discovery=' + key + '][data-found]')).toHaveCount(1)
    await expect(q('.modal-discoveries [data-discovery][data-found]')).toHaveCount(keys.length)
    expect(discoveryCount(me())).toBe(keys.length)
    await press('.modal-discoveries .close')
    await expect(q('.modal-discoveries')).toHaveCount(0)
  }
  const pick = async (move = false) => {
    await press(targets.decorate)
    await modal(page, 'bag')
    await coach(page, 'pick')
    await press(move ? '[data-item]:has(.placed)' : '[data-item][data-duck-suggest]')
    await coach(page, 'hang')
    const name = move ? /^(Перевесить|Move)$/ : /^(Повесить на ёлку|Hang on tree)$/
    const action = page.getByRole('button', { name })
    await expect(action).toHaveAttribute('data-duck-suggest')
    return action
  }
  return {
    page,
    id,
    q,
    initial,
    me,
    use,
    press,
    escape,
    resources,
    untouched,
    finished,
    absent,
    reload,
    replay,
    album,
    pick,
  }
}

try {
  game.server.listen(0, '127.0.0.1')
  await once(game.server, 'listening')
  url = 'http://127.0.0.1:' + game.server.address().port

  // Reading the whole tour, replaying it or cancelling it must never spend food.
  {
    const { page, q, press, use, pick, escape, finished, reload, replay, resources, untouched, album } =
      await guest([320, 568, 'ru', 'night'])
    for (const key of Object.keys(targets)) {
      await step(page, key)
      if (key === 'feed') await capture(page, 'first')
      for (const [width, height] of [
        [568, 320],
        [460, 320],
        [420, 280],
        [360, 320],
      ]) {
        await page.setViewportSize({ width, height })
        await step(page, key)
      }
      await page.setViewportSize({ width: 320, height: 568 })
      await press(next)
    }
    await finished()
    expect(resources()).toEqual(untouched)
    await reload()
    await album([])
    await replay()
    await press(next)
    await step(page, 'decorate')
    await escape()
    await finished()
    await reload()
    expect(resources()).toEqual(untouched)

    // Dismiss only the coach. The selected toy and a later reshape must survive.
    await replay()
    const hang = await pick()
    await press(skip)
    await finished()
    await use(hang)
    await expect(q('.place')).toBeVisible()
    await finished()
    await press('.place')
    await expect(q('.view button.hanging')).toHaveCount(1)
    await finished()
    await reload()
    await replay()
    await press(next)
    await use(await pick(true))
    await coach(page, 'branch')
    await press('.shape-toggle')
    await press('.shape-picker [data-shape=star]')
    await coach(page, 'branch')
    await press(skip)
    await finished()
    await expect(q('.duck-perch-arrow')).toHaveCount(0)
    await press('.hang-yes')
    await expect(q('.view button.hanging[data-shape=star]')).toHaveCount(1)
    await expect(q('.view button.hanging')).toHaveCount(1)
    await finished()
    await reload()
    await page.context().close()
  }

  // On a touch device, opening the bag and cancelling a placement are not
  // discoveries. The shared tab is a tour step. Sending a copy earns credit.
  {
    const { page, q, press, use, pick, escape, me, initial, finished, reload, album } = await guest([
      390,
      844,
      'en',
      'day',
    ])
    await step(page, 'feed')
    await press(targets.feed)
    await step(page, 'decorate')
    expect(me().food).toBe(initial.food - 1)
    expect(me().height).toBe(initial.height + 10)
    await press(targets.decorate)
    await modal(page, 'bag')
    await coach(page, 'pick')
    await press('.modal-bag .close')
    await step(page, 'decorate')
    const place = async () => {
      await use(await pick())
      await expect(q('.place')).toBeVisible()
      await coach(page, 'branch')
    }
    await place()
    await escape()
    await step(page, 'decorate')
    await expect(q(decorating + ',' + cheer)).toHaveCount(0)
    expect(discoveryCount(me())).toBe(1)
    await place()
    await press('.place')
    await expect(q('.view button.hanging')).toHaveCount(1)
    const placed = me().items.find((item) => item.x != null)
    expect(placed).toBeDefined()
    await expect(q(cheer)).toHaveAttribute('data-duck-cheer', placed.id)
    await expect(q(cheer + ' .duck-medal')).toHaveAttribute('src', '/guide/cheer.webp')
    const praise = await q(cheer + ' p').innerText()
    await expect(q(cheer)).toHaveCount(0)
    await step(page, 'shared')
    await expect(q(tip + ' .duck-medal')).toHaveAttribute('src', '/guide/duck.webp')
    await expect(q(tip + ' p')).not.toHaveText(praise)
    await expect(q(tip + ' .duck-step')).toHaveText('3 / 3')
    await press(targets.shared)
    await expect(q('.view')).toHaveAttribute('data-view', 'world')
    await finished()
    await album(['feed', 'place'])
    await press(targets.decorate)
    await use(q('.modal-bag [data-item="' + placed.id + '"]'))
    await use(page.getByRole('button', { name: 'Copy to shared tree', exact: true }))
    await expect(q('.view .hanging')).toHaveCount(1)
    await escape()
    await expect(q('.modal-bag')).toHaveCount(0)
    await album(['feed', 'place', 'together'])
    await reload()
    await expect(q('.view [data-ornament="' + placed.id + '"]')).toHaveCount(1)
    await album(['feed', 'place', 'together'])
    expect(me().coins).toBe(initial.coins)
    expect(me().food).toBe(initial.food - 1)
    await page.context().close()
  }

  // Keyboard navigation in the arcade wins over any background coach.
  {
    const { page, q, press, use, escape, finished, reload, replay, me, resources, untouched } =
      await guest([1366, 768, 'ru', 'day'])
    await step(page, 'feed')
    await press('.shortcut.games')
    await modal(page, 'games')
    await press('.wg-choice[data-kind=memory]')
    await expect(q('.wg-memory')).toBeVisible()
    await expect(q(tip)).toBeHidden()
    await escape()
    await expect(q('.wg-choice[data-kind=memory]')).toBeVisible()
    await escape()
    await step(page, 'feed')
    await press(skip)
    await finished()
    await press('.userbar .avatar')
    await q('.modal-profile .field').fill('DuckVisitor')
    await use(page.getByRole('button', { name: 'Войти по нику', exact: true }))
    await expect(q('.modal-profile')).toHaveCount(0)
    await expect(q('.modal-guide')).toHaveCount(0)
    await finished()
    expect(me().registered).toBe(true)
    await reload()
    await replay()
    await press(next)
    await press(next)
    await step(page, 'shared')
    await press(skip)
    await finished()
    expect(resources()).toEqual(untouched)
    await page.context().close()
  }

  // Exercise the locked and unlocked badge at phone sizes. Seed genuine server
  // actions on an isolated guest to avoid playing timed rounds in this UI test.
  {
    const { page, id, press, q, reload, me, initial } = await guest([390, 844, 'ru', 'night'])
    await press(skip)
    const openAlbum = async () => {
      await press('.identity .square')
      await modal(page, 'menu')
      await press('[data-duck-album]')
      await modal(page, 'discoveries')
    }
    await openAlbum()
    await expect(q('[data-discovery=tinsel] .tinsel-swatch[data-ready]')).toBeVisible()
    await capture(page, 'album')
    const preview = async (locked) => {
      await press('[data-duck-prize]')
      await press('[data-duck-action=badge]')
      await modal(page, 'studio')
      const badge = q('[data-style=d10]')
      await expect(badge).toBeFocused()
      await expect(badge).toBeInViewport({ ratio: 0.98 })
      await expect(badge).toHaveAttribute('aria-pressed', 'false')
      expect((await badge.getAttribute('aria-disabled')) === 'true').toBe(locked)
      expect(me().style.badge).toBe(initial.style.badge)
    }
    for (const [width, height] of [
      [320, 480],
      [568, 320],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height })
      for (const key of discoveryKeys) {
        await press('[data-discovery=' + key + ']')
        await press('.duck-clue .textbtn')
        await expect(q('[data-duck-action=' + key + ']')).toBeInViewport({ ratio: 0.99 })
        const issues = await q('.modal-discoveries .dialog').evaluate((el) => {
          const buttons = [...el.querySelectorAll('button')]
          const errors = buttons
            .filter((button) => {
              const rect = button.getBoundingClientRect()
              return (
                rect.width < 32 ||
                rect.height < 32 ||
                !button.contains(
                  document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2),
                )
              )
            })
            .map((b) => b.outerHTML.slice(0, 55))
          if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
            errors.push('scroll: ' + (el.scrollHeight - el.clientHeight))
          return errors
        })
        expect(issues, key + ' at ' + width + 'x' + height).toEqual([])
      }
    }
    await preview(true)
    await press('.modal-studio .close')
    await modal(page, 'discoveries')
    await press('.modal-discoveries .close')
    const toy = initial.items[0].id
    for (const action of [
      { type: 'feed' },
      { type: 'place', id: toy, x: 0.5, y: 0.5, shape: 'star' },
      { type: 'tinsel', turns: 2, phase: 24, sag: 50 },
      { type: 'hourly' },
      { type: 'share', id: toy },
    ])
      store.act(id, action)
    store.settleGame(id, 0, { kind: 'memory', value: 30, medal: false })
    await reload()
    await expect(q('.square .duck-reward')).toBeVisible()
    await openAlbum()
    await expect(q('.square .duck-reward')).toHaveCount(0)
    await expect(q('[data-discovery][data-found]')).toHaveCount(7)
    await preview(false)
    await press('[data-style=d10]')
    await press('.studio-save')
    await modal(page, 'profile')
    expect(me().style.badge).toBe('d10')
    expect(me().coins).toBe(initial.coins)
    await press('.modal-profile .close')
    await reload()
    await expect(q('.square .duck-reward')).toHaveCount(0)
    await press('.identity .square')
    await modal(page, 'menu')
    await capture(page, 'menu')
    await page.context().close()
  }

  // A second tab stays on the same step, and an explicit skip survives reconnect.
  {
    const { page, press, escape, reload, replay, q, untouched, resources } = await guest([
      1366,
      768,
      'ru',
      'day',
    ])
    await step(page, 'feed')
    await press(next)
    await page.reload()
    await step(page, 'decorate')
    const second = await page.context().newPage()
    await second.goto(url)
    await step(second, 'decorate')
    await press(next)
    await step(second, 'shared')
    await second.locator(skip).click()
    await clear(page)
    await second.close()
    await reload()
    await page.goto(url + '/?guide=1')
    await step(page, 'feed')
    await expect.poll(() => new URL(page.url()).searchParams.has('guide')).toBe(false)
    await press('.chat-button')
    await expect(q('.chat-dock')).toBeVisible()
    await step(page, 'feed')
    await press(next)
    await step(page, 'decorate')
    await press(next)
    await step(page, 'shared')
    await press('.chat-dock .close')
    await step(page, 'shared')
    await press(skip)
    await reload()
    await replay()
    await escape()
    await clear(page)
    expect(resources()).toEqual(untouched)
    // An album shortcut leads to a real game screen, without doing the action.
    for (const [key, selector] of [
      ['arcade', '.wg-choice[data-kind=catch]'],
      ['shape', '.modal-bag [data-item]'],
      ['tinsel', '.game[data-threading]'],
      ['together', '.view[data-view=world]'],
      ['feed', '.view[data-view=my]'],
    ]) {
      await press('.identity .square')
      await press('[data-duck-album]')
      await press('[data-discovery=' + key + ']')
      await press('[data-duck-action=' + key + ']')
      await expect(q(selector).first()).toBeVisible()
      if (key !== 'together' && key !== 'feed') await escape()
      await expect(q('.game[data-modal],.game[data-threading]')).toHaveCount(0)
      expect(resources()).toEqual(untouched)
    }
    await page.context().close()
  }

  // Decorating first must work, even if the player leaves during the cheer.
  {
    const { page, press, pick, q, use, me, initial, finished } = await guest([1366, 768, 'ru', 'day'])
    await step(page, 'feed')
    await use(await pick())
    await coach(page, 'branch')
    await press('.place')
    await expect(q(cheer)).toBeVisible()
    await expect(q(targets.shared)).toHaveAttribute('data-duck-target', 'shared')
    await q(cheer + ' ' + skip).click({ trial: true })
    await press(targets.shared)
    await expect(q('.view')).toHaveAttribute('data-view', 'world')
    await finished()
    expect(me().food).toBe(initial.food)
    expect(discoveryCount(me())).toBe(1)
    await page.context().close()
  }
  // Another tab takes the exact hook after we show it. Real placement
  // validation must reject it and suggest a free branch without celebrating.
  {
    const { page, id, press, use, q, pick, me, finished } = await guest([568, 320, 'en', 'night'])
    let attempts = 0,
      pending,
      release
    await page.routeWebSocket(/socket\.io/, (client) => {
      const server = client.connectToServer()
      client.onMessage((message) => {
        const packet = /^42(\d+)\["act",(.+)\]$/.exec(message)
        if (packet) {
          const action = JSON.parse(packet[2])
          if (action.type === 'place') {
            if (++attempts === 1) {
              const other = me().items.find((item) => item.id !== action.id)
              store.act(id, { type: 'place', id: other.id, x: action.x, y: action.y })
            } else pending = packet[1]
          }
        }
        server.send(message)
      })
      server.onMessage((message) => {
        if (pending && message.startsWith('43' + pending + '[')) release = () => client.send(message)
        else client.send(message)
      })
    })
    await page.reload()
    await step(page, 'feed')
    await use(await pick())
    await coach(page, 'branch')
    for (let i = 0; i < 6; i++) await page.keyboard.press('=')
    await page.keyboard.press('Home')
    await expect(q('.view[data-detail]')).toBeVisible()
    await coach(page, 'branch')
    await page.keyboard.press('End')
    await coach(page, 'branch')
    await page.keyboard.press('0')
    await expect(q('.view[data-detail]')).toHaveCount(0)
    await press('.hang-yes')
    await expect(q('.preview[data-offered]')).toBeVisible()
    await expect(q('[data-duck-branch] p')).toContainText('crowded')
    await expect(q(cheer)).toHaveCount(0)
    await press('.hang-yes')
    await expect.poll(() => !!release).toBe(true)
    await coach(page, 'branch')
    await press(skip)
    release()
    await expect(q('.place')).toHaveCount(0)
    await finished()
    expect(attempts).toBe(2)
    expect(me().items.filter((item) => item.x !== null)).toHaveLength(2)
    await page.context().close()
  }
  // Test the fallback for a returning visitor who has used all food and
  // ornaments. Offer a free feed before suggesting coins or another game.
  {
    const { page, id, press, initial, me } = await guest([390, 844, 'ru', 'night'])
    await press(skip)
    for (let i = 0; i < initial.food; i++) store.act(id, { type: 'feed' })
    for (const item of initial.items) store.act(id, { type: 'sell', id: item.id })
    expect(me().food).toBe(0)
    expect(me().items).toHaveLength(0)
    await page.goto(url + '/?guide=1')
    await step(page, 'feed')
    await expect(page.locator('[data-duck-tip] p')).toContainText('фонарь')
    await press(targets.feed)
    await modal(page, 'lantern')
    await expect(page.locator('[data-lantern-choice=berry]')).toHaveAttribute('aria-pressed', 'true')
    await press('[data-kindle]')
    await step(page, 'feed')
    expect(me().food).toBe(1)
    await press(targets.feed)
    await expect(page.locator('.growth')).toContainText('150 см')
    expect(me().food).toBe(0)
    await step(page, 'decorate', '.shortcut.hourly')
    await press('.hourly')
    await modal(page, 'prize')
    await press('.modal-prize .close')
    await step(page, 'decorate')
    await press(skip)
    await page.context().close()
  }
  const friend = store.login().result.id
  store.act(friend, { type: 'profile', name: 'WinterFriend' })
  for (const [route, view] of [
    ['/?stream=1', 'world'],
    ['/?tree=' + friend, friend],
  ]) {
    const { page, absent } = await guest([568, 320, 'en', 'night'], route, view)
    await absent()
    await page.context().close()
  }
  expect(faults).toEqual([])
  console.log(
    'Duck guide passed: RU/EN, touch, rotation, no-spend tour, skip, replay, arcade, feed, bag, place, reshape, cheer, zoom, contested branch, delayed placement, copy, album, badge, stream and guest links',
  )
} finally {
  await browser.close()
  await game.close()
}
