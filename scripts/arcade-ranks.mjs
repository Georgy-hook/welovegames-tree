// Browser coverage for live standings, out-of-order replies, focus, ties and
// reconnect. Only the initial profiles and old scores are local fixtures.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { mkdirSync } from 'node:fs'
import { expect } from '@playwright/test'
import { io } from 'socket.io-client'
import { launchGraphics } from './graphics-browser.mjs'
import { createGameServer } from '../server/app.mjs'
import { toggle } from './arcade-strategy.mjs'
import { byId } from '../shared/cosmetics.mjs'
import { kinds } from '../shared/arcade.mjs'
import { NICK_MAX } from '../shared/nickname.mjs'

const capture = process.argv.includes('--capture')
if (capture) mkdirSync('work/arcade', { recursive: true })
const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
app.server.listen(0, '127.0.0.1')
await once(app.server, 'listening')
const host = 'http://127.0.0.1:' + app.server.address().port
const browser = await launchGraphics({ args: ['--mute-audio'] })
const errors = []
let bot
const cultures = ['ru', 'en']
const sizes = [
  [280, 653],
  [291, 490],
  [320, 416],
  [320, 480],
  [320, 568],
  [360, 640],
  [390, 844],
  [412, 915],
  [390, 320],
  [415, 278],
  [419, 445],
  [420, 396],
  [430, 434],
  [446, 278],
  [448, 300],
  [480, 300],
  [531, 535],
  [531, 654],
  [600, 606],
  [568, 272],
  [600, 620],
  [667, 320],
  [734, 402],
  [768, 1024],
  [844, 390],
  [932, 430],
  [1024, 768],
  [1366, 768],
  [1920, 1080],
]
const names = [
  'Шишкин',
  'Лисёнок',
  'Плюшка',
  'FrostByte',
  'Мята',
  'Белый мишка',
  'Полярник',
  'Иней',
  'Норд',
  'Снежинка',
  'Корица',
  'Spruce',
  '雪のうさぎ',
  'Снегирь',
  'Север',
  'Ночной совёнок',
  'Foo Bar',
  'Ёлочка',
  'Сугроб',
  'Зима',
  'Рыжик',
  'Пушок',
  'Мандарин',
  'Berries',
  'Снежок',
  'Arcade',
  'Кедр',
]
const longName = 'Щ'.repeat(NICK_MAX)
function seed() {
  const members = names.map((name, i) => {
    const player = app.store.login().result
    const style = { portrait: 'p' + (1 + ((5 * i) % 9)) }
    if (i % 3 === 0) style.frame = 'f' + (1 + (i % 4))
    if (i % 4 === 0) style.badge = 'd' + (1 + (i % 8))
    app.store.reward(player.id, 700)
    app.store.act(player.id, {
      type: 'profile',
      name: i === 13 ? longName : name,
      style,
      purchase: Object.values(style).filter((key) => byId.get(key).price > 0),
    })
    for (const [kind, value, medal] of [
      ['lights', 15001 + (i === 1 ? 2 : i * 1050), false],
      ['snake', 17000 + 1043 * i, true],
      ['snow', 12 - (i % 5), false],
      ['catch', 44 - (i % 6), true],
      ['match', 5 + (i % 6), true],
    ])
      app.store.settleGame(player.id, 0, { kind, value, medal })
    return player
  })
  return members
}

async function liveResult(participant) {
  bot = io(host, { transports: ['websocket'], extraHeaders: { Cookie: 'wlgtree=' + participant.token } })
  await once(bot, 'state')
  bot.emit('game:start', 'lights', 1, false)
  for (;;) {
    const [g] = await once(bot, 'game')
    if (g.result) {
      assert.equal(g.result, 'win')
      return g
    }
    if (!g.blocked) {
      await sleep(110)
      bot.emit('game:move', g.id, toggle(g), g.turn)
    }
  }
}

async function run(lang, viewer, challenger) {
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    locale: lang,
    deviceScaleFactor: capture && lang === 'ru' ? 2 : 1,
    reducedMotion: 'reduce',
  })
  const q = (s) => p.locator(s)
  const tap = async (sel) => q(sel).tap()
  const back = async () => p.keyboard.press('Escape')
  const board = q('.wg-ranks')
  const rows = q('.wg-rank-list tbody tr')
  const first = rows.first()
  const select = async (kind) => q('.wg-rank-game select').selectOption(kind)
  let delay,
    release,
    close,
    requests = 0
  p.setDefaultTimeout(7500)
  await p.context().addCookies([{ name: 'wlgtree', value: viewer.token, url: host, httpOnly: true }])
  await p.addInitScript(
    ({ lang, id }) => {
      localStorage.setItem('guide-' + id, '1')
      localStorage.setItem('lang', lang)
      localStorage.setItem('valley-time', lang === 'ru' ? 'manual:0' : 'manual:720')
      localStorage.setItem('paradeMode', 'off')
    },
    { lang, id: viewer.id },
  )
  p.on('pageerror', (err) => errors.push(err.message))
  await p.route('**/*', (r) => (new URL(r.request().url()).origin === host ? r.continue() : r.abort()))
  await p.routeWebSocket('**/socket.io/**', (client) => {
    const server = client.connectToServer()
    close = () => client.close({ code: 1012, reason: 'test reconnect' })
    let held
    client.onMessage((msg) => {
      const match = typeof msg === 'string' && /^42(\d+)\["game:ranks","(\w+)"/.exec(msg)
      if (match) {
        requests++
        if (delay === match[2]) held = match[1]
      }
      server.send(msg)
    })
    server.onMessage((msg) => {
      if (held && typeof msg === 'string' && msg.startsWith('43' + held + '[')) {
        held = delay = undefined
        release = () => client.send(msg)
      } else client.send(msg)
    })
  })

  async function check(scenario, all = false) {
    for (const [width, height] of all
      ? sizes
      : sizes.filter(([x]) => [280, 320, 390, 448, 568, 1366].includes(x))) {
      await p.setViewportSize({ width, height })
      await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      const issues = await p.evaluate(() => {
        const d = document.querySelector('.modal-games .dialog')
        if (!d) return ['missing dialog']
        const list = d.querySelector('.wg-rank-list')
        const issues = []
        if (d.scrollWidth > d.clientWidth + 1 || d.scrollHeight > d.clientHeight + 1)
          issues.push('dialog ' + [d.scrollWidth - d.clientWidth, d.scrollHeight - d.clientHeight])
        if (list.scrollWidth > list.clientWidth + 1)
          issues.push('horizontal overflow ' + (list.scrollWidth - list.clientWidth))
        if (list.clientHeight < 60) issues.push('only ' + list.clientHeight + 'px of scores')
        for (const el of d.querySelectorAll('button,select')) {
          const r = el.getBoundingClientRect()
          if (!r.width || !r.height) continue
          if (!el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)))
            issues.push('unreachable ' + el.outerHTML.slice(0, 60))
          if (r.width < 34 || r.height < 34)
            issues.push('small ' + el.tagName + ' ' + r.width + 'x' + r.height)
          if (el.scrollWidth > el.clientWidth + 1) issues.push('clip ' + el.className)
        }
        return issues
      })
      for (const issue of issues) {
        errors.push([lang, scenario, width, height, issue])
        console.log('!', lang, scenario, width + 'x' + height, issue)
      }
    }
    await p.setViewportSize({ width: 390, height: 844 })
  }

  await p.goto(host)
  await tap('.shortcut.games')
  await q('.wg-choice:enabled').first().waitFor()
  await tap('.wg-lobby-footer .wg-rank-entry')
  await expect(board).toHaveAttribute('data-kind', 'memory')
  await q('.wg-rank-empty strong').waitFor()
  await check('empty')
  await tap('.wg-rank-game button:last-child')
  await expect(board).toHaveAttribute('data-kind', 'snow')
  await expect(rows).toHaveCount(10)
  await check('hits', true)
  await tap('.wg-rank-game button:first-child')
  await q('.wg-rank-empty strong').waitFor()
  // Keep the reply for snow in flight while switching game AND mode.
  delay = 'snow'
  await select('snow')
  await expect.poll(() => !!release).toBe(true)
  await select('snake')
  await tap('.wg-medal')
  await expect(rows).toHaveCount(10)
  await expect(first).toContainText('Шишкин')
  release()
  await sleep(120)
  await expect(board).toHaveAttribute('data-kind', 'snake')
  await expect(board).toHaveAttribute('data-mode', 'medal')
  await expect(first).toContainText(lang === 'ru' ? '17,00 с' : '17.00s')
  await check('time', true)
  if (capture && lang === 'ru') {
    for (const [device, width, height] of [
      ['desktop', 1366, 768],
      ['phone', 390, 844],
    ]) {
      await p.setViewportSize({ width, height })
      await p.waitForFunction(() =>
        [...document.querySelectorAll('.wg-ranks img')].every((i) => i.naturalWidth),
      )
      await sleep(300)
      await p.screenshot({
        path: 'work/arcade/' + device + '-ranks.png',
        scale: device === 'phone' ? 'device' : 'css',
      })
    }
  }
  await q('.wg-rank-tools nav button:last-child').focus()
  await p.keyboard.press('Enter')
  await expect(rows.nth(3)).toContainText(longName)
  await expect(q('.wg-rank-tools nav button:last-child')).toBeFocused()
  await check('long')
  await tap('.wg-rank-mine')
  await expect(q('.wg-rank-list [data-mine]')).toBeInViewport()
  await expect(q('.wg-rank-list [data-mine]')).toHaveAttribute('data-place', '26')
  await expect(rows).toHaveCount(7)
  await tap('.wg-rank-tools nav button:first-child')
  await expect(rows.nth(3)).toContainText(longName)
  await tap('.wg-rank-tools nav button:nth-child(2)')
  await expect(first).toContainText('Шишкин')

  await select('catch')
  await expect(first).toContainText('44/44')
  await select('match')
  await expect(first).toContainText(lang === 'ru' ? '5 ходов' : '5 moves')
  // Resolve every game in both difficulties. A valid response can be empty.
  for (const kind of kinds) {
    await select(kind)
    await expect(board).toHaveAttribute('data-kind', kind)
    for (const mode of ['medal', 'normal']) {
      await tap('.wg-modes .wg-' + mode)
      await expect(board).toHaveAttribute('data-mode', mode)
      await expect(q('.wg-rank-list')).toHaveAttribute('aria-busy', 'false')
      const data = app.store.arcadePage(kind, mode === 'medal', viewer.id)
      await expect(rows).toHaveCount(data.rows.length)
      if (!data.total) await expect(q('.wg-rank-empty strong')).toBeVisible()
    }
  }
  await back()
  await expect(q('.wg-lobby-footer .wg-rank-entry')).toBeFocused()
  await tap('.wg-trophies')
  await tap('[data-record="lights"] button')
  await expect(board).toHaveAttribute('data-kind', 'lights')
  await expect(board).toHaveAttribute('data-mode', 'normal')
  if (lang === 'ru') {
    await expect(first).toHaveAttribute('data-place', '1')
    await expect(rows.nth(1)).toHaveAttribute('data-place', '1')
    await expect(rows.nth(2)).toHaveAttribute('data-place', '3')
    const before = requests
    const g = await liveResult(challenger)
    assert.ok(g.personal.value < 15000)
    await expect(first).toContainText('Горячий шоколад')
    await expect(q('.wg-rank-mine b')).toHaveText('27')
    assert.equal(requests, before + 1)
    const result = await bot.timeout(3000).emitWithAck('act', { type: 'profile', name: 'Какао' })
    assert.ok(result.ok)
    await expect(first).toContainText('Какао')
    assert.equal(requests, before + 1)
    await q('.wg-rank-list').focus()
    close()
    await q('.wg-rank-tools .wg-network').waitFor()
    await p.keyboard.press('PageDown')
    await expect(first).toContainText('Какао')
    await expect(q('.wg-rank-tools .wg-network')).toHaveCount(0, { timeout: 16000 })
    await expect(first).toContainText('Какао')
    await expect.poll(() => requests).toBeGreaterThan(before + 1)
    await expect(q('.wg-rank-list')).toBeFocused()
  }
  await tap('.wg-back-button')
  await expect(q('[data-record="lights"] button')).toBeFocused()
  await back()
  await expect(q('.wg-trophies')).toBeFocused()
  await tap('.wg-lobby-footer .wg-rank-entry')
  await board.waitFor()
  await select('lights')
  await tap('.wg-medal')
  await q('.wg-rank-empty strong').waitFor()
  await tap('.wg-rank-play')
  await q('.wg-games[data-medal] .wg-lights').waitFor()
  await back()
  await expect(q('.wg-menu .wg-medal')).toHaveAttribute('aria-pressed', 'true')
  await p.close()
  console.log(
    lang,
    requests,
    'queries; empty, hit count, time, long name, own rank, pages, filters, replay, focus; all games',
    kinds.length,
  )
}

try {
  const members = seed()
  const challenger = app.store.login().result
  app.store.act(challenger.id, { type: 'profile', name: 'Горячий шоколад' })
  for (const lang of cultures) await run(lang, members[25], challenger)
  assert.deepEqual(errors, [])
} finally {
  bot?.close()
  await browser.close()
  await app.close()
}
