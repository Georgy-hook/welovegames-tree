// Extended layout sweep. This uses a real in-memory session with six saved
// records, then fixture payouts for the longest strings and combined rewards.
import assert from 'node:assert/strict'
import { launchGraphics } from './graphics-browser.mjs'
import { createGameServer } from '../server/app.mjs'
import { once } from 'node:events'
import { io } from 'socket.io-client'
import { kinds } from '../shared/arcade.mjs'
import { detours, toggle } from './arcade-strategy.mjs'

// Exercise both combinations without doubling the default local smoke run.
const alternate = process.argv.includes('--alternate')
const edges = process.argv.includes('--edges')
const longRival = 'W'.repeat(25) // Existing Twitch names may exceed the current local limit.
const sizes = edges
  ? [
      [280, 653],
      [415, 278],
      [420, 396],
      [531, 654],
      [860, 700],
      [896, 720],
      [980, 740],
      [291, 490],
      [320, 460],
      [320, 436],
      [320, 416],
      [360, 500],
      [393, 480],
      [399, 450],
      [402, 420],
      [430, 434],
      [448, 300],
      [462, 302],
      [480, 300],
      [502, 286],
      [568, 272],
      [612, 288],
      [640, 280],
      [667, 292],
      [700, 316],
      [740, 280],
      [844, 296],
      [880, 278],
      [896, 310],
      [960, 300],
      [1100, 295],
      [2560, 1440],
      [3440, 1440],
      [600, 606],
      [480, 640],
      [530, 360],
      [414, 732],
      [915, 360],
      [844, 350],
      [415, 343],
      [425, 316],
      [422, 434],
      [430, 334],
      [446, 278],
      [442, 332],
      [435, 358],
      [435, 301],
      [380, 416],
      [430, 368],
      [511, 470],
      [560, 306],
      [790, 360],
    ]
  : [
      [320, 480],
      [320, 568],
      [320, 650],
      [344, 882],
      [360, 640],
      [375, 667],
      [380, 694],
      [381, 844],
      [390, 844],
      [393, 852],
      [400, 590],
      [400, 591],
      [411, 732],
      [420, 856],
      [432, 919],
      [460, 655],
      [480, 320],
      [480, 400],
      [514, 330],
      [540, 720],
      [554, 568],
      [555, 540],
      [568, 320],
      [600, 500],
      [613, 710],
      [639, 375],
      [667, 375],
      [700, 570],
      [731, 600],
      [732, 690],
      [752, 701],
      [768, 1024],
      [800, 600],
      [828, 530],
      [844, 390],
      [896, 414],
      [915, 412],
      [960, 540],
      [1024, 600],
      [1280, 720],
      [1180, 820],
      [1366, 768],
      [1600, 900],
      [1920, 1080],
    ]

const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
app.server.listen(0, '127.0.0.1')
await once(app.server, 'listening')
const host = 'http://127.0.0.1:' + app.server.address().port
const browser = await launchGraphics({ args: ['--mute-audio'] })
const errors = []
let rival,
  total = 0,
  trials = 0
try {
  for (const lang of ['ru', 'en'])
    for (const pad of ['on', 'off']) {
      const theme = (lang === 'ru') !== alternate ? 'night' : 'day'
      const medal = (pad === 'on') !== alternate
      const p = await browser.newPage({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 1,
        reducedMotion: 'reduce',
        locale: lang,
        hasTouch: pad === 'on',
        isMobile: pad === 'on',
      })
      p.setDefaultTimeout(7500)
      const { id, token } = app.store.login().result
      for (const kind of kinds)
        for (const medal of [true, false]) {
          const value = { catch: 42, snow: 12, match: 10 }[kind] || 37543
          app.store.settleGame(id, 0, { kind, medal, value })
        }
      await p.context().addCookies([{ name: 'wlgtree', value: token, url: host, httpOnly: true }])
      await p.addInitScript((id) => localStorage.setItem('guide-' + id, '1'), id)
      const q = (sel) => p.locator(sel)
      const click = async (sel) => await q(sel).click()
      p.on('pageerror', (err) => errors.push(err.message))
      await p.route('**/*', (r) =>
        new URL(r.request().url()).origin === host ? r.continue() : r.abort(),
      )
      await p.addInitScript(
        ({ lang, theme, pad }) => {
          localStorage.setItem('lang', lang)
          localStorage.setItem('valley-time', theme === 'day' ? 'manual:720' : 'manual:0')
          localStorage.setItem('virtualPad', pad)
          localStorage.setItem('paradeMode', 'off')
        },
        { lang, theme, pad },
      )

      let fixture, live, disconnect
      await p.routeWebSocket('**/socket.io/**', (client) => {
        if (disconnect) return // Keep the connection down until this page is closed.
        disconnect = () => client.close({ code: 1012, reason: 'Connection lost' })
        const server = client.connectToServer()
        server.onMessage((msg) => {
          if (typeof msg === 'string' && msg.startsWith('42["game",')) live = JSON.parse(msg.slice(2))[1]
          client.send(msg)
        })
        client.onMessage((msg) => {
          if (fixture && typeof msg === 'string' && msg.startsWith('42["game:start",')) {
            if (fixture === 'waiting') return
            const [, kind, request] = JSON.parse(msg.slice(2))
            // Hold the longest prompt across the whole sweep. The alternate
            // pass checks the shorter captions without adding another fixture.
            if (fixture === 'target') {
              client.send(
                '42' +
                  JSON.stringify([
                    'game',
                    {
                      kind,
                      request,
                      id: 'mock' + request,
                      medal,
                      turn: alternate ? (pad === 'on' ? 1 : 2) : 4,
                      rival: longRival,
                      target: 4,
                      mine: 0,
                      theirs: 0,
                      duration: 30000,
                      remaining: 30000,
                    },
                  ]),
              )
              return
            }
            if (fixture === 'practice') {
              client.send(
                '42' +
                  JSON.stringify([
                    'game',
                    { kind, request, id: 'mock' + request, medal, searching: true, remaining: 8000 },
                  ]),
              )
              return
            }
            const body = {
              kind,
              request,
              id: 'mock' + request,
              medal: true,
              result: 'win',
              badge: true,
              personal: { first: true, better: true, value: 66_723, best: 66_723 },
              wallet: [
                [268000, 32],
                [245700, 118],
              ],
              capped: true,
              coins: 12,
            }
            if (fixture === 'full')
              Object.assign(body, {
                caught: 44,
                best: 36,
                hits: 3,
                // Records already have all six wins. Also replay the earlier
                // third-medal result while the account has since moved on.
                personal: { first: true, better: true, value: 44, best: 44, medals: medal ? 6 : 3 },
              })
            if (fixture === 'retry')
              Object.assign(body, {
                result: 'timeout',
                badge: false,
                personal: undefined,
                caught: 18,
                best: 4,
                hits: 17,
              })
            if (fixture === 'duel')
              Object.assign(body, {
                rival: longRival,
                badge: false,
                mine: 7,
                theirs: 5,
                fastest: 237,
                bestStreak: 7,
                personal: undefined,
              })
            if (fixture === 'best')
              Object.assign(body, {
                pairs: 8,
                tries: 15,
                bestStreak: 5,
                moves: 15,
                personal: { first: false, better: false, value: 37602, best: 16631 },
              })
            client.send('42' + JSON.stringify(['game', body]))
            return
          }
          server.send(msg)
        })
      })

      async function check(kind) {
        let count = 0
        for (const [width, height] of sizes) {
          trials++
          await p.setViewportSize({ width, height })
          if (edges)
            await p.evaluate(
              ({ width, height }) => {
                const insets =
                  width === 414 || width === 915 || (width === 844 && height === 350) || width === 530
                const edge = insets && width > height ? '48px' : '0px'
                const root = document.documentElement
                for (const [k, v] of Object.entries({
                  left: edge,
                  right: edge,
                  top: insets && width < height ? '47px' : '0px',
                  bottom: insets ? (width > height ? '21px' : '34px') : '0px',
                }))
                  root.style.setProperty('--safe-' + k, v)
              },
              { width, height },
            )
          await p.evaluate(
            () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
          )
          const issues = await p.evaluate(() => {
            const d = document.querySelector('.modal-games .dialog')
            const issues = []
            if (!d) return ['dialog missing']
            if (d.scrollWidth > d.clientWidth + 1 || d.scrollHeight > d.clientHeight + 1)
              issues.push(
                'dialog ' + [d.scrollWidth - d.clientWidth, d.scrollHeight - d.clientHeight].join('/'),
              )
            const r = (el) => el.getBoundingClientRect()
            const arr = (sel) =>
              [...d.querySelectorAll(sel)].filter(
                (e) => e.getClientRects().length && e.offsetWidth && e.offsetHeight,
              )
            for (const el of arr(
              'button,.wg-choice .wg-caption,.wg-stats,.wg-bar strong,.wg-feedback,.wg-clock,.wg-stage > *,.wg-wallet,.wg-summary,.duel-drill,.duel-drill [role=status],.wg-retry-tip,.wg-records, .wg-lobby-footer, .wg-guide-head',
            )) {
              const box = r(el)
              const name = el.className || el.textContent.slice(0, 12)
              if (el.tagName === 'BUTTON' && Math.min(el.offsetWidth, el.offsetHeight) < 24)
                issues.push('small target ' + name + ' ' + el.offsetWidth + '×' + el.offsetHeight)
              if (
                el.tagName === 'BUTTON' &&
                !el.contains(
                  document.elementFromPoint(box.left + box.width * 0.5, box.top + box.height * 0.5),
                )
              )
                issues.push('hit ' + name)
              if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0)
                issues.push('clip ' + name + ' ' + el.scrollWidth + '>' + el.clientWidth)
              if (
                box.top < 0 ||
                box.left < 0 ||
                box.bottom > innerHeight + 1 ||
                box.right > innerWidth + 1
              )
                issues.push('outside ' + name)
            }
            // The painted rim is inside the element, so scrollWidth alone will
            // miss letters over the brass ends, as well as centered overflow.
            const range = document.createRange()
            function checkInk(el, frame, inset) {
              const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
              for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
                if (!node.data.trim()) continue
                const label = node.parentElement
                if (getComputedStyle(label).clipPath !== 'none') continue
                range.selectNodeContents(node)
                for (const line of range.getClientRects()) {
                  if (!line.width || !line.height) continue
                  const gap = Math.min(line.left - frame.left, frame.right - line.right)
                  if (gap + 1 < frame.width * inset) {
                    issues.push('rim ' + node.data.trim().slice(0, 22) + ' (' + Math.floor(gap) + 'px)')
                    return
                  }
                }
              }
            }
            for (const el of arr('.wg-caption > *')) checkInk(el, r(el.closest('.wg-choice')), 0.1)
            for (const el of arr(
              '.wg-modes button,.wg-help,.wg-trophies,.wg-lobby-footer .wg-rank-entry,.wg-choice .wg-gold,.wg-guide-play,.wg-result-buttons button,.wg-clock,.lights-actions button,.match-request,.wg-bar .wg-back-button',
            ))
              checkInk(el, r(el), 0.11)
            for (const el of arr(
              '.wg-bar:not(:has(.wg-guide-index)) > strong,.wg-lobby-footer .wg-wallet,.wg-bar .wg-tally',
            ))
              checkInk(el, r(el), 0.065)
            for (const el of arr('.wg-lobby-heading')) checkInk(el, r(el.closest('h2')), 0.18)
            const frame = r(d)
            for (const el of arr(
              '.wg-stage .wg-grid,.wg-playfield .wg-snake,.wg-playfield .wg-catch,.wg-stage .wg-pad,.wg-stage > small,.wg-stage .match-note,.wg-lobby-footer',
            )) {
              const box = r(el)
              if (
                frame.bottom - box.bottom + 1 < frame.height * 0.035 ||
                Math.min(box.left - frame.left, frame.right - box.right) + 1 < frame.width * 0.03
              )
                issues.push('frame ' + el.className)
            }
            function cross(sel) {
              const els = arr(sel)
              for (let i = 0; i < els.length; i++)
                for (let j = i + 1; j < els.length; j++) {
                  const a = r(els[i]),
                    b = r(els[j])
                  if (
                    Math.min(a.right, b.right) - Math.max(a.left, b.left) > 3 &&
                    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3
                  )
                    issues.push(
                      'overlap ' +
                        (els[i].className || els[i].tagName) +
                        ' & ' +
                        (els[j].className || els[j].tagName),
                    )
                }
            }
            cross('.wg-bar button,.wg-bar strong,.wg-bar .wg-clock, .close, .wg-bar .wg-tally')
            cross(
              '.wg-stage .wg-grid,.wg-stage .wg-snake,.wg-stage .wg-catch,.wg-stage .wg-pad,.wg-stage .wg-feedback,.wg-stage .wg-score,.wg-stage .wg-stats,.wg-stage .wg-track,.wg-stage .lights-actions,.wg-stage .catch-stats,.wg-stage .catch-notice,.wg-stage .match-stats,.wg-stage .memory-note',
            )
            cross('.wg-menu button,.close')
            cross('header #modalHeading,.wg-menu .wg-options,.wg-menu > .wg-music,.wg-menu > .wg-sound')
            cross('.wg-score > span,.wg-score > b')
            for (const name of arr('.wg-score > span:last-child')) {
              const style = getComputedStyle(name)
              const box = r(name)
              const ribbon = r(name.parentElement)
              if (box.left < ribbon.left - 1 || box.right > ribbon.right + 1)
                issues.push('rival outside score')
              if (
                name.scrollWidth > name.clientWidth + 1 &&
                (style.overflowX === 'visible' || style.textOverflow !== 'ellipsis' || !name.title)
              )
                issues.push('unreadable clipped rival')
            }
            for (const tile of arr('.wg-snow .wg-target')) {
              const poster = tile.querySelector('.duel-poster')
              const label = tile.querySelector('.duel-topic')
              if (!poster) {
                issues.push('missing target art')
                continue
              }
              const prompt = d.querySelector('.wg-feedback')
              if (prompt) checkInk(prompt, r(prompt), 0)
              const number = getComputedStyle(tile, '::after')
              const cell = r(tile)
              if (tile.dataset.topic !== 'gust' && cell.width >= 110 && !label?.offsetWidth)
                issues.push('missing caption on large target')
              const keySize = parseFloat(number.width)
              const left =
                cell.right -
                parseFloat(getComputedStyle(tile).borderRightWidth) -
                parseFloat(number.right) -
                keySize
              const top =
                cell.bottom -
                parseFloat(getComputedStyle(tile).borderBottomWidth) -
                parseFloat(number.bottom) -
                parseFloat(number.height)
              const box = r(poster)
              if (label?.offsetWidth) {
                const caption = r(label)
                if (
                  caption.top < box.bottom - 0.5 ||
                  caption.right > left + 0.5 ||
                  caption.left < cell.left - 0.5 ||
                  caption.bottom > cell.bottom + 0.5
                )
                  issues.push('caption covers artwork, key or tile edge')
                if (
                  label.scrollWidth > label.clientWidth + 1 ||
                  label.scrollHeight > label.clientHeight + 1
                )
                  issues.push('clipped target caption')
                checkInk(label, caption, 0)
              }
              if (tile.dataset.topic !== 'gust') {
                // Allow the transparent corners of the image and key to meet.
                const gap = Math.hypot(
                  left + keySize / 2 - box.x - box.width / 2,
                  top + keySize / 2 - box.y - box.height / 2,
                )
                if (gap < box.width * 0.48 + keySize * 0.46 - 0.5) issues.push('key covers target')
              }
            }
            for (const poster of arr('.wg-poster')) {
              // object-fit contains the picture within the element's box.
              // Only the visible area needs to clear the payout and medal.
              if (!poster.naturalWidth || !poster.naturalHeight) continue
              const outer = r(poster)
              const scale = Math.min(
                outer.width / poster.naturalWidth,
                outer.height / poster.naturalHeight,
              )
              const gap = (outer.width - poster.naturalWidth * scale) / 2
              const top = outer.top + (outer.height - poster.naturalHeight * scale) / 2
              const pay = r(poster.parentElement.querySelector('.wg-gold'))
              const bottom = top + poster.naturalHeight * scale
              if (
                outer.right - gap > pay.left + 2 &&
                outer.left + gap < pay.right - 2 &&
                top < pay.bottom - 2 &&
                bottom > pay.top + 2
              )
                issues.push('payout covers poster')
              // The payout sits in the caption's reserved bottom padding.
              // Test the actual label and mission, including multi-line text.
              for (const line of poster.parentElement.querySelectorAll('.wg-caption > *')) {
                const caption = r(line)
                if (
                  caption.height &&
                  caption.bottom > pay.top + 2 &&
                  caption.top < pay.bottom - 2 &&
                  caption.left < pay.right - 2 &&
                  caption.right > pay.left + 2
                )
                  issues.push('payout covers caption')
              }
              const medal = poster.parentElement.querySelector('.wg-won img')
              if (medal && outer.left + gap < r(medal).right - 2 && top < r(medal).bottom - 2)
                issues.push('medal covers poster')
            }
            cross('.wg-guide-go small,.wg-guide-play')
            cross('.wg-guide-head button,.wg-guide-head > span')
            cross('.wg-bar .wg-back-button,.wg-bar .wg-guide-index,.wg-bar strong,.close')
            cross('.wg-records table,.wg-records .wg-milestones')
            cross('.wg-records .wg-prize')
            cross(
              '.wg-trophies,.wg-lobby-footer .wg-rank-entry,.wg-lobby-footer .wg-wallet,.wg-lobby-footer .wg-network',
            )
            cross('.wg-result-buttons button,.wg-final .wg-prize')
            for (const el of arr('.wg-guide-copy')) {
              if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
                issues.push(
                  'rules need scroll ' +
                    [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight].join('/'),
                )
            }
            for (const el of arr('.wg-caption > *'))
              if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth)
                issues.push('caption ' + el.textContent)
            return [...new Set(issues)]
          })
          if (issues.length) {
            count++
            total++
            console.log(
              '! ' + lang + '-' + pad + ' ' + kind + ' ' + width + 'x' + height + ' ' + issues.join(';'),
            )
          }
        }
        if (count) console.log(lang, pad, kind, 'issues', count, '/', sizes.length)
        await p.setViewportSize({ width: 390, height: 844 })
      }

      await p.goto(host)
      await q('main.' + theme).waitFor()
      await q('.offline').waitFor({ state: 'hidden' })
      await click('.shortcut.games')
      await q('.wg-choice:enabled').first().waitFor()
      if (medal) await click('.wg-medal')

      await check('lobby')
      {
        await click('.wg-trophies')
        await q('.wg-records').waitFor()
        await check('records')
        await p.keyboard.press('Escape')
        await q('.wg-lobby').waitFor()
      }
      {
        await click('.wg-help')
        await q('.wg-guide').waitFor()
        for (const kind of kinds) {
          await check('guide-' + kind)
          await p.keyboard.press('ArrowRight')
        }
        await p.keyboard.press('Escape')
        await q('.wg-lobby').waitFor()
      }
      fixture = 'practice'
      await click('.wg-choice[data-kind=snow]')
      await q('.duel-drill [data-target]').waitFor()
      await check('practice')
      await click('.wg-back-button')
      await q('.wg-choice:enabled').first().waitFor()
      fixture = 'target'
      await click('.wg-choice[data-kind=snow]')
      const topic = alternate ? (pad === 'on' ? 'bets' : 'casino') : 'syberia'
      const tile = q('.wg-target[data-topic=' + topic + ']')
      await tile.locator('.duel-poster').waitFor()
      assert.equal(await q('.wg-score > span:last-child').getAttribute('title'), longRival)
      if (topic === 'syberia') {
        const prompt = lang === 'ru' ? /Прохождение Syberia 3/ : /Syberia 3/
        assert.match(await tile.getAttribute('aria-label'), prompt)
        assert.match(await q('.wg-feedback').innerText(), prompt)
        assert.equal(await tile.locator('.duel-topic').textContent(), 'Syberia 3')
      }
      await check(topic)
      await q('.wg-target').waitFor()
      await click('.wg-back-button')
      await q('.wg-choice:enabled').first().waitFor()
      fixture = 'waiting'
      await click(lang === 'ru' ? '.wg-choice[data-kind=catch]' : '.wg-choice[data-kind=lights]')
      await q('.wg-preparing [role=status] span')
        .filter({ hasText: /Ждём ответ|Waiting for/ })
        .waitFor()
      await check('preparing')
      await p.keyboard.press('Escape')
      await q('.wg-lobby').waitFor()
      fixture = null
      for (const kind of kinds) {
        if (kind === 'snow') {
          const { token } = app.store.login().result
          rival = io(host, { transports: ['websocket'], extraHeaders: { Cookie: 'wlgtree=' + token } })
          await once(rival, 'connect')
          rival.emit('game:start', 'snow')
        }
        await click('.wg-choice[data-kind=' + kind + ']')
        await q('.wg-' + kind).waitFor()

        if (kind === 'lights') {
          if (!live.medal) {
            const lamps = q('.wg-lights button')
            const [wrong] = detours(live)
            await lamps.nth(wrong).click()
            await q('.lights-actions [data-recovery]').waitFor()
            await check('restore')
            await p.keyboard.press('r')
            await q('.lights-actions [data-recovery]').waitFor({ state: 'hidden' })
            await q('.wg-lights[aria-busy=false]').waitFor()
            assert.equal(live.action, 'restore')
            assert.equal(live.distance, 2)
            await lamps.nth(toggle(live)).click()
            await q('.lights-advice [role=status]:not(:empty)').waitFor({ state: 'attached' })
            await check('one-move')
          }
          await p.keyboard.press('h')
          await q('.wg-lights [data-hint]').waitFor()
        }
        await check(kind)
        assert(await q('.wg-' + kind).isVisible(), kind + ' finished before the screen sweep')
        await click('.wg-back-button')
        await q('.wg-choice:enabled').first().waitFor()
        if (rival) {
          rival.disconnect()
          rival = null
        }
      }

      for (const [name, kind] of [
        ['full', 'catch'],
        ['duel', 'snow'],
        ['retry', 'catch'],
        ['best', 'memory'],
      ]) {
        fixture = name
        await click('.wg-choice[data-kind=' + kind + ']')
        await q('.wg-final').waitFor()
        if (name === 'retry') await q('.wg-retry-tip').waitFor()
        if (name === 'full') {
          const key = medal ? 'title' : 'badge'
          await q('.wg-final .wg-prize [data-preview=' + key + ']').waitFor()
        } else assert.equal(await q('.wg-final .wg-prize').count(), 0)
        await check(name)
        await click('.wg-back-button')
        await q('.wg-lobby').waitFor()
        if (name === 'full') {
          await check('caps')
          await click('.wg-help')
          await q('.wg-guide').waitFor()
          await check('caps-guide')
          await p.keyboard.press('Escape')
          await q('.wg-lobby').waitFor()
        }
      }
      fixture = null
      await click('.wg-choice[data-kind=catch]')
      await q('.wg-catch').waitFor()
      assert.equal(await q('.catch-stats .wg-gold img').count(), 0)
      await check('catch-capped')
      await disconnect()
      await q('[data-result=offline] .wg-network').waitFor()
      await check('offline')
      await click('.wg-back-button')
      await q('.wg-lobby-footer .wg-network').waitFor()
      assert.equal(await q('.wg-choice:enabled').count(), 0)
      await check('disconnected')
      await click('.wg-trophies')
      await q('.wg-records').waitFor()
      await check('offline-records')
      await p.keyboard.press('Escape')
      await click('.wg-help')
      await q('.wg-guide-go .wg-network').waitFor()
      await check('offline-help')
      await p.close()
      console.log(
        lang,
        theme,
        pad,
        medal ? 'medal' : 'regular',
        trials,
        'views checked;',
        total,
        'issues',
      )
    }
  assert.deepEqual(errors, [])
  assert.equal(total, 0)
  console.log('Passed:', trials, 'views across', sizes.length, 'viewport sizes')
} finally {
  rival?.disconnect()
  await browser.close()
  await app.close()
}
