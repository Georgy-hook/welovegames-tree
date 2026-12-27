// Run after a build. Audio is decoded by Chromium, with the physical speaker muted.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import { createGameServer } from '../server/app.mjs'
import { clips } from '../src/music/fxClips.js'
const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
const browser = await launchGraphics({
  args: ['--mute-audio', '--autoplay-policy=user-gesture-required'],
})
const errors = []
try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  for (const mobile of [true, false]) {
    const page = await browser.newPage({
      viewport: mobile ? { width: 320, height: 480 } : { width: 1366, height: 768 },
      isMobile: mobile,
      hasTouch: mobile,
      reducedMotion: 'reduce',
    })
    const { token } = app.store.login().result
    await page.context().addCookies([{ name: 'wlgtree', value: token, url, httpOnly: true }])
    page.on('pageerror', (err) => errors.push(err.message))
    const downloads = []
    await page.route('**/*', (route) => {
      const target = new URL(route.request().url())
      if (target.origin !== url) return route.abort()
      if (target.pathname.endsWith('.mp3')) downloads.push(target.pathname)
      return route.continue()
    })
    await page.addInitScript(
      ({ clips, mobile }) => {
        localStorage.setItem('lang', mobile ? 'ru' : 'en')
        localStorage.setItem('paradeMode', 'off')
        const offsets = new Map(Object.entries(clips).map(([k, [v]]) => [v, k]))
        const routes = new WeakMap()
        const { connect } = AudioNode.prototype
        AudioNode.prototype.connect = function (to, ...args) {
          const result = connect.call(this, to, ...args)
          routes.set(this, to)
          return result
        }
        const { start } = AudioBufferSourceNode.prototype
        const { play } = HTMLMediaElement.prototype
        window.heard = []
        window.bad = []
        HTMLMediaElement.prototype.play = function (...args) {
          if (this instanceof HTMLAudioElement) window.record = this
          return play.apply(this, args)
        }
        AudioBufferSourceNode.prototype.start = function (...args) {
          const result = start.apply(this, args)
          if (this.buffer.numberOfChannels !== 1) return result
          const cue = offsets.get(args[1])
          if (!window.checked) {
            const pcm = this.buffer.getChannelData(0),
              rate = this.buffer.sampleRate
            for (const [name, [start, length]] of Object.entries(clips)) {
              const first = Math.round(start * rate),
                end = Math.round((start + length) * rate)
              let peak = 0
              for (let i = first; i < end; i++) peak = Math.max(peak, Math.abs(pcm[i]))
              if (!(peak > 0.06 && peak < 1) || end > pcm.length) window.bad.push(name)
            }
            window.checked = true
          }
          const gains = []
          for (let node = routes.get(this); node; node = routes.get(node)) {
            if (node instanceof GainNode) gains.push(node.gain)
          }
          const note = { cue, ended: false, gains }
          window.heard.push(note)
          this.addEventListener('ended', () => (note.ended = true))
          return result
        }
      },
      { clips, mobile },
    )
    page.setDefaultTimeout(5000)
    const q = (s) => page.locator(s)
    const click = async (selector) => {
      const el = q(selector).first()
      if (mobile) await el.tap()
      else await el.click()
    }
    const heard = () => page.evaluate(() => window.heard.map((n) => n.cue))
    const vol = () => page.evaluate(() => window.record?.volume ?? -1)
    const fit = async (selector) => {
      const overflow = await q(selector).evaluate((el) =>
        [el, ...el.querySelectorAll('button,label,p,input,span,b')]
          .filter((o) => o.clientWidth > 0 && o.scrollWidth - o.clientWidth > 2)
          .map((o) => o.className + ' ' + o.tagName),
      )
      expect(overflow).toEqual([])
    }
    const waitReady = async () => {
      await q('.market').waitFor()
      await q('.offline').waitFor({ state: 'hidden' })
    }
    await page.goto(url)
    await waitReady()
    expect(downloads).toEqual([])
    await click('.identity .square')
    await click('.modal-menu .mixer-button')
    await fit('.modal-audio .fx-mixer')
    await expect.poll(heard).toContain('tap')
    expect(await page.evaluate(() => window.bad)).toEqual([])
    const level = (name) => q('[data-level="' + name + '"]')
    const speaker = (name) => '[data-channel="' + name + '"] .fx-mute'
    const groups = { ui: 90, tree: 87, arcade: 46, scene: 23 }
    const route = (cue) =>
      page.evaluate(
        (cue) =>
          window.heard
            .findLast((n) => n.cue === cue)
            ?.gains.map((g) => Math.round(g.value * 100))
            .slice(-2),
        cue,
      )
    await expect(q('.fx-mixer input')).toHaveCount(6)
    await level('music').fill('57')
    await level('effects').fill('71')
    // Check the drawn knob, not only the live input value. The music rail
    // starts at 1%, and a thumb must stay centred over both end caps.
    const checkFaders = async () => {
      const wrong = await q('.fx-mixer .fx-rail').evaluateAll((rails) =>
        rails
          .filter((rail) => {
            const input = rail.querySelector('input')
            const knob = getComputedStyle(rail, '::after')
            const width = parseFloat(knob.width)
            const ratio =
              (input.valueAsNumber - Number(input.min)) / (Number(input.max) - Number(input.min))
            const x = (input.getBoundingClientRect().width - width) * ratio
            return (
              !knob.backgroundImage.includes('knob.webp') ||
              !(width >= 24) ||
              Math.abs(parseFloat(knob.left) - x) > 1
            )
          })
          .map((rail) => rail.querySelector('input').dataset.level),
      )
      expect(wrong).toEqual([])
    }
    await checkFaders()
    for (const [name, cue] of Object.entries({
      scene: 'step',
      tree: 'glass',
      arcade: 'card',
      ui: 'tap',
    })) {
      const count = (await heard()).length
      await level(name).fill(String(groups[name] - 1))
      await level(name).press('ArrowRight')
      await expect.poll(async () => (await heard()).slice(count)).toContain(cue)
      await expect.poll(() => route(cue)).toEqual([groups[name], 71])
    }
    await click(speaker('scene'))
    await expect(level('scene')).toHaveValue('0')
    await checkFaders()
    await expect(level('tree')).toHaveValue('87')
    // A disconnected or suspended group need not process an AudioParam
    // ramp. Check that release on a muted slider starts no new source.
    const mutedAt = await heard()
    await level('scene').press('Home')
    await level('tree').press('ArrowDown')
    await expect.poll(() => route('glass')).toEqual([86, 71])
    expect((await heard()).slice(mutedAt.length)).toEqual(['glass'])
    await level('tree').fill('87')
    await click('.fx-back')
    await click('.modal-menu .close')
    await click('.music-toggle')
    await expect.poll(vol).toBeCloseTo(0.57, 2)
    await click('.music-library')
    await click('.music-heading .mixer-button')
    await fit('.music-dialog .fx-mixer')
    await expect(level('effects')).toHaveValue('71')
    await expect(q(speaker('scene'))).toHaveAttribute('aria-checked', 'false')
    await click(speaker('scene'))
    await expect(level('scene')).toHaveValue('23')
    await expect.poll(heard).toContain('step2')
    await click('.music-close')
    await click('.shortcut.bag')
    await expect.poll(heard).toContain('zip')
    await expect.poll(() => route('zip')).toEqual([90, 71])
    await click('.product-card[data-item]')
    await expect.poll(() => route('glass')).toEqual([90, 71])
    await click('.modal-bag .close')
    // A reduced-motion tree should still react to hands and keyboard.
    const tree = q('.view .plant')
    await q('.view .winter-fir:not([data-waiting])').first().waitFor({ state: 'attached' })
    for (const y of [0.5, 0.6, 0.7]) {
      const box = await tree.boundingBox()
      const x = box.x + box.width * 0.5
      const top = box.y + box.height * y
      if (mobile) await page.touchscreen.tap(x, top)
      else await page.mouse.click(x, top)
      await page.waitForTimeout(140)
      if ((await heard()).includes('rustle')) break
    }
    await expect.poll(heard).toContain('rustle')
    await click('.view .winter-star')
    await expect.poll(heard).toContain('bell')
    await page.keyboard.press('Escape')
    await click('.hourly')
    await q('.modal-prize')
      .getByRole('button', { name: mobile ? 'Повесить на ёлку' : 'Hang on tree', exact: true })
      .click()
    await q('.place').press('Enter')
    await expect.poll(heard).toContain('hang')
    await expect.poll(() => route('hang')).toEqual([87, 71])
    await expect(q('.view .hanging')).toHaveCount(1)
    await click('.actions .emerald')
    await expect.poll(heard).toContain('growth')
    await click('.market')
    await click('[data-hourly-coins]')
    await expect.poll(heard).toContain('coins')
    await expect.poll(() => route('coins')).toEqual([90, 71])
    await expect.poll(vol).toBeLessThan(0.45)
    await click('.gift-sound')
    await expect.poll(() => page.evaluate(() => window.heard.every((n) => n.ended))).toBe(true)
    await expect.poll(vol).toBeCloseTo(0.57, 2)
    await click('.modal-shop .close')
    const before = await heard()
    await click('.identity .square')
    await click('.modal-menu .mixer-button')
    await expect(q('.fx-switch').first()).toHaveAttribute('aria-checked', 'false')
    expect(await heard()).toEqual(before)
    expect(before.filter((k) => k === 'coins')).toHaveLength(1)
    const bank = () => downloads.filter((k) => k === '/sounds/winter.mp3')
    expect(bank()).toHaveLength(1)
    await page.reload()
    await waitReady()
    await click('.market')
    await expect(q('.gift-sound')).toHaveAttribute('aria-pressed', 'false')
    expect(bank()).toHaveLength(1)
    expect(await heard()).toEqual([])
    await click('.gift-sound')
    await expect.poll(heard).toContain('switch')
    expect(bank()).toHaveLength(2)
    await click('.modal-shop .close')
    await click('.music-library')
    await click('.music-heading .mixer-button')
    await expect(level('effects')).toHaveValue('71')
    await expect(level('music')).toHaveValue('57')
    for (const [name, value] of Object.entries(groups))
      await expect(level(name)).toHaveValue(String(value))
    for (const [width, height] of mobile
      ? [
          [280, 653],
          [667, 320],
          [415, 278],
          [390, 844],
        ]
      : [
          [1024, 600],
          [1920, 1080],
        ]) {
      await page.setViewportSize({ width, height })
      await fit('.music-dialog .fx-mixer')
      await q('.fx-back').scrollIntoViewIfNeeded()
      await expect(q('.fx-back')).toBeInViewport({ ratio: 0.9 })
    }
    await page.close()
    console.log(
      mobile ? 'touch' : 'desktop',
      Object.keys(clips).length,
      'samples; four channels, master, duck, reward, silence and persistence passed',
    )
  }
  expect(errors).toEqual([])
} finally {
  await browser.close()
  await app.close()
}
