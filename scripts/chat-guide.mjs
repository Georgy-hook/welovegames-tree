// node scripts/chat-guide.mjs [directory containing dist/]
import { expect } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import { once } from 'node:events'
import { io } from 'socket.io-client'
import { createGameServer } from '../server/app.mjs'
import { twitchCatalog } from '../server/twitch.mjs'

const folder = process.argv.slice(2).find((arg) => !arg.startsWith('--'))
if (folder) process.chdir(folder)
delete process.env.TWITCH_CLIENT_ID
process.env.TWITCH_EMOTES = '1'
const app = createGameServer({ dbPath: ':memory:', twitch: () => false, extras: await twitchCatalog() })
const author = app.store.login().result.id
for (let i = 0; i < 20; i++) app.store.act(author, { type: 'chat', text: 'Test ' + i })
app.server.listen(0, '127.0.0.1')
await once(app.server, 'listening')
const url = 'http://127.0.0.1:' + app.server.address().port
let browser, peer
try {
  const session = await fetch(url + '/api/session', { method: 'POST' })
  await session.json()
  peer = io(url, { extraHeaders: { Cookie: session.headers.get('set-cookie').split(';')[0] } })
  await once(peer, 'connect', { signal: AbortSignal.timeout(6000) })
  const post = async (text) =>
    expect((await peer.timeout(3000).emitWithAck('act', { type: 'chat', text })).ok).toBe(true)
  browser = await launchGraphics()
  const errors = []
  for (const [width, height, lang, theme] of [
    [280, 410, 'ru', 'night'],
    [280, 410, 'en', 'day'],
    [320, 480, 'ru', 'night'],
    [480, 320, 'ru', 'night'],
    [568, 320, 'en', 'day'],
    [1041, 768, 'en', 'night'],
    [1366, 680, 'ru', 'day'],
    [1920, 1080, 'en', 'night'],
  ]) {
    const phone = width < 600
    const gameUrl = phone ? url : url.replace('127.0.0.1', 'localhost')
    const p = await browser.newPage({ viewport: { width, height }, isMobile: phone, hasTouch: phone })
    p.setDefaultTimeout(5000)
    p.on('pageerror', (e) => errors.push(e.message))
    const blocked = []
    await p.route('**/*', (r) => {
      const target = new URL(r.request().url())
      if (target.origin === gameUrl && target.pathname !== '/guide/3.gif') return r.continue()
      blocked.push(target.href)
      return r.abort()
    })
    await p.addInitScript(
      ([l, t]) => {
        if (window === top) {
          localStorage.setItem('lang', l)
          localStorage.setItem('valley-time', t === 'day' ? 'manual:720' : 'manual:0')
        }
      },
      [lang, theme],
    )
    await p.goto(gameUrl)
    const get = (css) => p.locator(css)
    const click = (css) => get(css).first().click()
    await click('.identity .square')
    await p.getByText(lang === 'ru' ? 'Как играть' : 'How to play', { exact: true }).click()
    const fit = async () =>
      expect(
        await get('.dialog')
          .last()
          .evaluate(
            (el) => el.clientWidth >= el.scrollWidth - 1 && el.clientHeight >= el.scrollHeight - 1,
          ),
        'overflow at ' + width + 'x' + height,
      ).toBe(true)
    await fit()
    await expect(get('.guide-actions .btn')).toBeInViewport({ ratio: 1 })
    await p.keyboard.press('ArrowRight')
    await expect(get('.guide')).toHaveAttribute(
      'src',
      '/guide/' + (lang === 'ru' ? '' : 'en-') + '2.gif',
    )
    await p.keyboard.press('ArrowRight')
    if (lang === 'ru') await expect(get('.guide.still')).toBeVisible()
    await fit()
    await p.emulateMedia({ reducedMotion: 'reduce' })
    await p.keyboard.press('ArrowLeft')
    await expect(get('.guide.still')).toBeVisible()
    await fit()
    await click('.guide-motion')
    await expect(get('.guide')).toHaveAttribute('src', /2\.gif$/)
    await click('.guide-actions .btn')
    await click('.guide-actions .btn')
    await fit()
    await click('.guide-actions .btn')
    if (width === 280) {
      // Both short portrait sizes must accommodate every tutorial page,
      // including a failed GIF and the static, reduced-motion alternative.
      await expect(get('.guide-pages')).toHaveCount(0)
      await p.close()
      console.log('Guide passed', width, height, lang, theme)
      continue
    }
    // Measure the rendered tree, including translation inherited from the view.
    const tree = get('.view > .plant')
    const checkTree = async (before, action) => {
      const after = await tree.boundingBox()
      expect(after).not.toBeNull()
      for (const key of ['x', 'y', 'width', 'height']) {
        expect(
          Math.abs(after[key] - before[key]),
          `${action} at ${width}px changed tree ${key} from ${before[key]} to ${after[key]}`,
        ).toBeLessThanOrEqual(1)
      }
    }
    await expect(tree).toBeVisible()
    const original = await tree.boundingBox()
    const clock = get('time.date')
    if (!phone) {
      await expect(clock).toBeVisible()
      await expect(clock.locator('b')).toHaveText(/^\d\d:\d\d$/)
      await expect(get('.time-case')).toHaveCSS('background-image', /alpine-clock\.webp/)
      await expect(get('[data-time-track]')).toBeInViewport({ ratio: 1 })
    }
    await click('.chat-button')
    await expect(get(phone ? '.modal-chat' : '.chat-dock')).toBeVisible()
    await checkTree(original, 'Opening chat')
    if (!phone && height >= 560) {
      const gift = await get('.hourly').boundingBox()
      const dock = await get('.chat-dock').boundingBox()
      expect(dock.y - gift.y - gift.height, 'Chat frame covers the gift label').toBeGreaterThan(12)
    }
    if (!phone) await expect(clock).toBeInViewport({ ratio: 1 })
    const view = get('.view')
    if (!phone) {
      await tree.hover()
      await p.mouse.wheel(0, -120)
      await expect(view).toHaveAttribute('data-detail')
      await view.press('0')
      await expect(view).not.toHaveAttribute('data-detail')
    }
    await get('.chat-log').hover()
    await p.mouse.wheel(0, -180)
    const field = get('.chat-form input')
    const send = get('.chat-form .btn')
    await field.press('+')
    await expect(view).not.toHaveAttribute('data-detail')
    await field.press('-')
    await field.press('0')
    await expect(field).toHaveValue('+-0')
    await expect(view).not.toHaveAttribute('data-detail')
    await checkTree(original, 'Scrolling and typing in chat')
    await field.fill('Hi friend!')
    await field.evaluate((el) => el.setSelectionRange(3, 9))
    await click('.chat-emotes')
    await expect(get('.emote-grid .emote-code').first()).toBeVisible()
    await fit()
    await p.keyboard.press('ArrowRight')
    await expect(get('.emote-grid button').nth(1)).toBeFocused()
    await p.keyboard.press('Escape')
    await expect(field).toBeFocused()
    await click('.chat-emotes')
    await click('.emote-grid [title="Kappa"]')
    await expect(field).toHaveValue('Hi Kappa !')
    expect(await field.evaluate((el) => el.selectionStart)).toBe(9)
    await field.fill('x'.repeat(194))
    await click('.chat-emotes')
    await click('.emote-grid [title="Kappa"]')
    await expect(send).toBeEnabled()
    await field.fill('🎄'.repeat(201))
    await expect(send).toBeDisabled()
    await click('.chat-emotes')
    await expect(get('.emote-grid small')).toBeVisible()
    await p.keyboard.press('Escape')
    await field.fill('🎄'.repeat(200))
    await field.press('Enter')
    await expect(get('.chat-msg.mine').last()).toContainText('🎄'.repeat(200))
    await expect(field).toHaveValue('')
    await field.fill('Saved draft')
    const requests = () => blocked.filter((x) => x.startsWith('https://www.twitch.tv/embed/')).length
    expect(requests()).toBe(0)
    await click('.chat-body .switch button:last-child')
    await expect(get('.twitch-chat')).toHaveAttribute(
      'src',
      'https://www.twitch.tv/embed/welovegames/chat?parent=' +
        new URL(gameUrl).hostname +
        (theme === 'day' ? '' : '&darkpopout'),
    )
    await expect.poll(requests).toBe(1)
    const fallback = get('.twitch-tools a')
    await expect(fallback).toHaveAttribute(
      'href',
      'https://www.twitch.tv/popout/welovegames/chat' + (theme === 'day' ? '' : '?darkpopout'),
    )
    await expect(fallback).toHaveAttribute('target', '_blank')
    await expect(fallback).toHaveAttribute('rel', 'noreferrer')
    await expect(fallback).toContainText(
      lang === 'ru' ? 'войдите на Twitch отдельно' : 'Sign in separately on Twitch',
    )
    await expect(fallback).toBeInViewport({ ratio: 1 })
    await expect(get('iframe.twitch-chat')).toBeInViewport({ ratio: 1 })
    await fit()
    await click('.twitch-tools button')
    await expect.poll(requests).toBe(2)
    if (width === 320) {
      await post('Unread')
      await expect(get('.chat-dot')).toBeVisible()
      await p.context().setOffline(true)
      await expect(get('.twitch-offline')).toBeVisible()
      await expect(get('.twitch-tools button')).toBeDisabled()
      await expect(get('iframe.twitch-chat')).toHaveCount(0)
      await p.context().setOffline(false)
      await expect(get('iframe.twitch-chat')).toBeVisible()
      await expect.poll(requests).toBe(3)
    }
    await click('.chat-body .switch button:first-child')
    await expect(get('iframe.twitch-chat')).toHaveCount(0)
    await expect(field).toHaveValue('Saved draft')
    const log = get('.chat-log')
    await expect
      .poll(() => log.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight))
      .toBeLessThan(3)
    await log.evaluate((el) => (el.scrollTop = 0))
    await expect(get('.chat-latest')).toBeVisible()
    if (width === 1920) {
      await post('From peer')
      await expect(get('.chat-latest')).toHaveText('New messages')
      expect(await log.evaluate((el) => el.scrollTop)).toBe(0)
    }
    await click('.chat-latest')
    await expect(get('.chat-latest')).toHaveCount(0)
    if (width === 1366) {
      await click('.identity .square')
      await post('Under modal')
      await expect(get('.chat-dot')).toBeVisible()
      await p.keyboard.press('Escape')
      await expect(get('.chat-dot')).toHaveCount(0)
    }
    await fit()
    await checkTree(original, 'Using chat')
    await click(phone ? '.modal-chat .close' : '.chat-dock .close')
    await expect(get('.chat-body')).toHaveCount(0)
    await checkTree(original, 'Closing chat')
    if (width === 1920) {
      // A stream starts with the shared tree and Twitch already docked.
      await p.goto(gameUrl + '/?stream=1')
      await expect(get('.chat-dock .twitch-chat')).toBeVisible()
      await expect(tree).toBeVisible()
      const pinned = await tree.boundingBox()
      await click('.chat-dock .close')
      await expect(get('.chat-button')).toBeFocused()
      await checkTree(pinned, 'Undocking stream chat')
      await p.keyboard.press('Enter')
      await expect(get('.chat-dock .twitch-chat')).toBeVisible()
      await expect(get('.chat-dock .close')).toBeFocused()
      await checkTree(pinned, 'Redocking stream chat')
      await p.keyboard.press('Escape')
      await expect(get('.chat-button')).toBeFocused()
      await checkTree(pinned, 'Dismissing stream chat with Escape')
    }
    await p.close()
    console.log('Passed', width, height, lang, theme)
  }
  expect(errors).toEqual([])
} finally {
  peer?.disconnect()
  await browser?.close()
  await app.close()
}
