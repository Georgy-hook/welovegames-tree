// An isolated round with real sockets, a touch player and a desktop observer.
// Advance the server clock only after the votes have reached both pages.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { launchGraphics } from './graphics-browser.mjs'
import { joinSpectators } from './spectators.mjs'

let clock = Date.now()
const game = createGameServer({
  dbPath: ':memory:',
  extras: [],
  twitch: () => false,
  now: () => clock,
  percent: () => 99,
  mutagenRoll: () => 0,
})
const { store } = game
const clients = []
const faults = []
const browser = await launchGraphics({ args: ['--mute-audio'] })
async function openPlayer(url, { id, token }, lang, width, height) {
  const page = await browser.newPage({
    viewport: { width, height },
    isMobile: width < 700,
    hasTouch: width < 700,
    reducedMotion: 'no-preference',
  })
  page.setDefaultTimeout(7500)
  page.on('pageerror', (e) => faults.push(e.message))
  await page.context().addCookies([{ url, name: 'wlgtree', value: token }])
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === url ? r.continue() : r.abort()))
  await page.addInitScript(
    ({ id, lang }) => {
      localStorage.setItem('lang', lang)
      localStorage.setItem('guide-' + id, '1')
      localStorage.setItem('valley-time', lang === 'en' ? 'manual:720' : 'manual:0')
      localStorage.setItem('paradeMode', 'off')
      localStorage.setItem('motion', 'on')
    },
    { id, lang },
  )
  await page.goto(url)
  await page.locator('.view .winter-fir[data-presents=solid]').waitFor()
  return page
}

async function checkDialog(page, phase, width, height) {
  await page.setViewportSize({ width, height })
  const lab = page.locator('.world-lab[data-phase=' + phase + ']')
  await expect(lab).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await expect
    .poll(
      () =>
        lab.evaluate((el) => {
          const dialog = el.closest('.dialog')
          const bounds = dialog.getBoundingClientRect()
          const issues = []
          if (
            bounds.left < -1 ||
            bounds.right > innerWidth + 1 ||
            bounds.top < -1 ||
            bounds.bottom > innerHeight + 1
          )
            issues.push('dialog outside viewport')
          for (const n of [
            dialog,
            el,
            ...el.querySelectorAll('button,.wl-option b,.wl-score,.wl-rules,.wl-row'),
          ]) {
            if (n.clientWidth && n.scrollWidth > n.clientWidth + 1)
              issues.push([n.className, n.scrollWidth, n.clientWidth])
            if (
              n.matches('.wl-option b') &&
              n.getBoundingClientRect().width > n.parentElement.getBoundingClientRect().width + 1
            )
              issues.push(n.innerText)
          }
          return issues
        }),
      { message: phase + ' ' + width + 'x' + height },
    )
    .toEqual([])
}

async function panel(page, width, height) {
  await page.setViewportSize({ width, height })
  const bar = page.locator('[data-lab-preview]')
  await expect(bar).toBeVisible()
  await expect
    .poll(
      () =>
        bar.evaluate((el) => {
          const issues = []
          const chat = document.querySelector('.chat-button, .chat-dock')
          const rect = chat?.getBoundingClientRect()
          for (const n of [el, ...el.querySelectorAll('button,.lp-label,.lp-meta,b')]) {
            const r = n.getBoundingClientRect()
            if (n.clientWidth && n.scrollWidth > n.clientWidth + 1)
              issues.push(
                'overflow ' + n.className + ' ' + n.tagName + ' ' + n.scrollWidth + '/' + n.clientWidth,
              )
            if (r.left < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1)
              issues.push('bounds ' + n.tagName)
            if (
              n.matches('button') &&
              rect &&
              r.right > rect.left &&
              r.left < rect.right &&
              r.bottom > rect.top &&
              r.top < rect.bottom
            )
              issues.push('chat covers ' + n.outerHTML.slice(0, 84))
          }
          return issues
        }),
      { message: 'preview ' + width + 'x' + height },
    )
    .toEqual([])
}

async function send(i, move) {
  const ack = await clients[i].timeout(4500).emitWithAck('act', move)
  expect(ack.ok, move.type + ' ' + ack.error).toBe(true)
}

try {
  game.server.listen(0, '127.0.0.1')
  await once(game.server, 'listening')
  const url = 'http://127.0.0.1:' + game.server.address().port
  const players = Array.from({ length: 5 }, (_, i) => {
    const p = store.login().result
    store.act(p.id, { type: 'profile', name: 'LabTest' + i })
    if (i > 0) store.act(p.id, { type: 'feed' })
    return p
  })
  await joinSpectators(url, players.slice(1), clients)
  const ru = await openPlayer(url, players[0], 'ru', 320, 568)
  await ru.locator('button.emerald').tap()
  await expect(ru.locator('.tree-tabs [data-lab-ready]')).toBeVisible()
  await ru.locator('.shortcut.bag').tap()
  await ru.locator('[data-lab-bag]').tap()
  await expect(ru.locator('.modal-worldLab h2')).toContainText('Мутация общей ёлки')
  await checkDialog(ru, 'collect', 320, 568)
  await ru.keyboard.press('Escape')
  const hud = ru.locator('.growth [data-lab-open]')
  await expect(hud).toBeInViewport({ ratio: 1 })
  await hud.tap()
  await ru.locator('[data-lab-donate]').tap()
  await expect(ru.locator('[data-lab-donate]')).toHaveCount(0)
  await expect(ru.locator('.wl-row')).toContainText('1 / 3')
  const en = await openPlayer(url, players[1], 'en', 1366, 768)
  await en.locator('.tree-tabs button').last().click()
  const view = en.locator('.view[data-view=world]')
  await en.locator('.growth [data-lab-open]').click()
  await expect(en.locator('.modal-worldLab h2')).toContainText('Shared tree mutation')
  await checkDialog(en, 'collect', 1366, 768)
  await en.locator('[data-lab-donate]').click()
  await expect(ru.locator('.wl-row')).toContainText('2 / 3')
  await send(1, { type: 'labDonate', round: 1 })
  await checkDialog(ru, 'vote', 568, 320)
  await checkDialog(ru, 'vote', 390, 844)
  await checkDialog(en, 'vote', 320, 568)
  await checkDialog(en, 'vote', 1366, 768)
  const confirm = ru.locator('[data-lab-vote]')
  await expect(confirm).toBeDisabled()
  await ru.locator('[data-lab-option=aurora]').tap()
  await checkDialog(ru, 'vote', 320, 568)
  const capture = process.argv.includes('--capture')
  if (capture) await ru.screenshot({ path: 'work/reveal/vote.png' })
  const live = ru.locator('.view[data-view=world]')
  const preview = ru.locator('[data-lab-preview]')
  const back = ru.locator('[data-preview-back]')
  const next = ru.locator('[data-preview-step=next]')
  await send(1, { type: 'share', id: store.me(players[2].id).items[0].id })
  await ru.locator('[data-lab-try=aurora]').tap()
  await expect(preview).toBeFocused()
  await expect(live).toHaveAttribute('data-tree-color', 'blue')
  await expect(live.locator('.hanging')).toHaveCount(1)
  await expect(live.locator('[data-top=community]')).toBeVisible()
  for (const [width, height] of [
    [320, 480],
    [320, 568],
    [360, 640],
    [480, 320],
    [568, 320],
    [667, 375],
    [844, 390],
    [390, 844],
  ])
    await panel(ru, width, height)
  await live.locator('.hanging').press('Enter')
  await expect(ru.locator('.ornament-author')).toBeVisible()
  await expect(live).toHaveAttribute('data-tree-color', 'blue')
  await ru.keyboard.press('Escape')
  await expect(preview).toHaveAttribute('data-lab-preview', 'aurora')
  await expect(live).toHaveAttribute('data-tree-color', 'blue')
  const before = store.world()
  expect(before.genome).toBeUndefined()
  await next.tap()
  await expect(live).toHaveAttribute('data-tree-crown', 'lantern')
  await expect(view).toHaveAttribute('data-tree-color', 'green')
  await expect(live.locator('.hanging')).toHaveCount(1)
  await send(2, { type: 'share', id: store.me(players[3].id).items[1].id })
  await send(2, { type: 'feed' })
  await expect(live.locator('.hanging')).toHaveCount(2)
  await expect(view.locator('.hanging')).toHaveCount(2)
  await expect(live).toHaveAttribute('data-tree-color', 'orange')
  await next.tap()
  await expect(live).toHaveAttribute('data-tree-crown', 'bell')
  await next.tap()
  await expect(preview).toHaveAttribute('data-lab-preview', 'keep')
  await expect(live).toHaveAttribute('data-tree-color', 'green')
  await next.tap()
  await expect(live).toHaveAttribute('data-tree-crown', 'cascade')
  await expect(live.locator('.hanging')).toHaveCount(2)
  expect(store.world().lab).toEqual(before.lab)
  expect(store.world().genome).toBeUndefined()
  expect(store.me(players[0].id).ballot).toBeUndefined()
  if (capture) await ru.screenshot({ path: 'work/reveal/try.png' })
  await back.tap()
  await expect(ru.locator('[data-lab-option=aurora]')).toHaveAttribute('aria-pressed', 'true')
  await expect(live).toHaveAttribute('data-tree-color', 'green')
  await confirm.tap()
  await expect(confirm).toHaveCount(0)
  // The keyboard, camera and the browser's Back stack remain independent.
  await en.locator('[data-lab-try]').click()
  await panel(en, 1366, 768)
  await en.keyboard.press('ArrowRight')
  await expect(view).toHaveAttribute('data-tree-color', 'orange')
  await en.keyboard.press('End')
  await expect(view).toHaveAttribute('data-tree-color', 'green')
  await en.keyboard.press('Escape')
  await expect(en.locator('[data-lab-option=keep]')).toHaveAttribute('aria-pressed', 'true')
  await en.locator('[data-lab-try=keep]').click()
  await en.goBack()
  await expect(en.locator('[data-lab-option=keep]')).toHaveAttribute('aria-pressed', 'true')
  await en.locator('[data-lab-vote]').click()
  await expect(en.locator('[data-lab-vote]')).toHaveCount(0)
  for (const i of [1, 2]) await send(i, { type: 'labVote', round: 1, key: 'aurora' })
  await expect(ru.locator('[data-lab-option=aurora]')).toContainText('75%')
  await expect(en.locator('[data-lab-option=aurora]')).toContainText('75%')
  await ru.locator('[data-lab-option=aurora]').tap()
  await expect(preview).toHaveAttribute('data-preview-voted', 'true')
  await next.tap()
  await expect(preview).toHaveAttribute('data-lab-preview', 'citrus')
  await expect(preview).not.toHaveAttribute('data-preview-voted', 'true')
  await ru.locator('[data-preview-close]').tap()
  await expect(hud).toBeFocused()
  await expect(live).toHaveAttribute('data-tree-color', 'green')
  await hud.tap()
  await expect(confirm).toHaveCount(0)
  await ru.locator('[data-lab-try=aurora]').tap()
  await next.tap()
  await expect(preview).toHaveAttribute('data-lab-preview', 'citrus')
  expect(store.me(players[0].id).ballot.key).toBe('aurora')
  await en.keyboard.press('Escape')
  await expect(view.locator('.hanging')).toHaveCount(2)
  await expect(view.locator('button[data-present]').first()).toBeVisible()
  await en.locator('.top .square').click()
  await en.locator('[data-parade]').click()
  await en.locator('.scene-heading select').selectOption('')
  await en.locator('button[data-scene=trio]').click()
  const cast = en.locator('.parade')
  await expect(cast).toHaveAttribute('data-scene', 'santa-bells', { timeout: 16000 })
  const trio = 'rabbit-hurdles wind-gust'
  await expect(cast).toHaveAttribute('data-companion', trio)
  await en.mouse.move(640, 350)
  await en.mouse.wheel(0, -120)
  await expect(view).toHaveAttribute('data-detail', /.+/)
  const rabbit = cast.locator('img[data-actor=rabbit]')
  await expect(rabbit).toBeVisible()
  const size = () =>
    rabbit.evaluate((img) => {
      const m = new DOMMatrixReadOnly(getComputedStyle(img.parentElement).transform)
      return 210 * Math.hypot(m.a, m.b)
    })
  await expect.poll(size).toBeGreaterThan(5)
  const sizeBefore = await size()
  clock = store.world().lab.endsAt + 1
  await expect(preview).toHaveCount(0)
  await expect(live.locator('.mutation-reveal')).toHaveAttribute('data-mutation', 'aurora')
  await expect(ru.locator('.modal-worldLab')).toHaveCount(0)
  if (capture) {
    await ru.waitForTimeout(815)
    await ru.screenshot({ path: 'work/reveal/light.png' })
  }
  await expect(view).toHaveAttribute('data-tree-color', 'blue')
  await expect(live).toHaveAttribute('data-tree-color', 'blue')
  await expect(live.locator('.hanging')).toHaveCount(2)
  await expect(ru.locator('[data-lab-live=aurora]')).toBeVisible()
  await expect(view).toHaveAttribute('data-tree-crown', 'cascade')
  await expect(cast).toHaveAttribute('data-companion', trio)
  const after = await size()
  await expect(view).toHaveAttribute('data-detail', /.+/)
  expect(Math.abs(after - sizeBefore)).toBeLessThan(0.5)
  await expect(view.locator('.hanging')).toHaveCount(2)
  await expect(view.locator('[data-top=community]')).toBeVisible()
  await expect(view.locator('button[data-present]').first()).toBeVisible()
  await checkDialog(ru, 'done', 320, 568)
  await expect(ru.locator('[data-winner]')).toContainText('Северное сияние')
  // Reconnect just before the cooldown elapses. No feeds or votes will wake
  // the room, so both a still-open dialog and the underlying HUD must advance.
  const winner = store.world().lab.winner
  clock = store.world().lab.nextAt - 4500
  await ru.reload()
  await ru.locator('.tree-tabs button').last().tap()
  await expect(ru.locator('.view[data-view=world]')).toHaveAttribute('data-tree-color', 'blue')
  await hud.tap()
  await expect(ru.locator('.world-lab[data-phase=done] [data-winner]')).toContainText('Северное сияние')
  clock = store.world().lab.nextAt + 1
  await expect(ru.locator('.world-lab[data-phase=collect]')).toBeVisible({ timeout: 7500 })
  await expect(hud).toContainText('0/3')
  await expect(ru.locator('[data-lab-option=aurora]')).toHaveCount(0)
  await checkDialog(ru, 'collect', 320, 568)
  await ru.keyboard.press('Escape')
  await ru.locator('button.emerald').tap()
  await expect(hud).toHaveAttribute('data-lab-ready', 'true')
  await hud.tap()
  await ru.locator('[data-lab-donate]').tap()
  await expect(ru.locator('.wl-row')).toContainText('1 / 3')
  clock = store.world().lab.endsAt + 1
  await expect(ru.locator('.world-lab [role=status]')).toContainText('Не хватило доз')
  await ru.keyboard.press('Escape')
  await ru.locator('.shortcut.bag').tap()
  await expect(ru.locator('[data-lab-bag]')).toBeVisible()
  expect(store.world().genome.color).toBe('blue')
  // No real Twitch requests or credentials. Verify the optional stream gate
  // in the actual client, then check the account/login route it presents.
  await en.close()
  await ru.close()
  const restricted = createGameServer({
    dbPath: ':memory:',
    extras: [],
    twitch: () => true,
    labTwitchOnly: true,
  })
  try {
    restricted.server.listen(0, '127.0.0.1')
    await once(restricted.server, 'listening')
    const origin = 'http://127.0.0.1:' + restricted.server.address().port
    const account = restricted.store.login().result
    restricted.store.act(account.id, { type: 'profile', name: 'Observer' })
    restricted.store.act(account.id, { type: 'feed' })
    const guest = await openPlayer(origin, account, 'ru', 390, 844)
    await guest.locator('.tree-tabs button').last().tap()
    await guest.locator('.growth [data-lab-open]').tap()
    await expect(guest.locator('.world-lab [role=status]')).toContainText('Twitch')
    await expect(guest.locator('[data-lab-donate]')).toHaveCount(0)
    await guest.getByRole('button', { name: 'В профиль', exact: true }).tap()
    await expect(guest.locator('.modal-profile a.twitch')).toBeVisible()
    await guest.close()
  } finally {
    await restricted.close()
  }
  expect(faults).toEqual([])
  console.log({
    locales: ['ru', 'en'],
    winner,
    refund: true,
    rabbitSizeDelta: Math.abs(after - sizeBefore),
    faults,
  })
} finally {
  await browser.close()
  for (const client of clients) client.disconnect()
  await game.close()
}
