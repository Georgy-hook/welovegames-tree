// Isolate the client-side delay on each build. Use the same offline server.
// Ten emotes take 100 ms and the last four never respond. For Catch, the
// second and third samples also exercise a complete CDN outage.
// Match requests only the winter set. Catch decorates an already open board.
import { resolve as resolvePath } from 'node:path'
import assert from 'node:assert/strict'
import { launchGraphics } from './graphics-browser.mjs'
import { createGameServer } from '../server/app.mjs'
import { twitchCatalog } from '../server/twitch.mjs'
import { winter, prepareRound } from '../src/games/faces.js'
import { displaySource } from '../src/games/spriteSizes.js'
import { stat } from 'node:fs/promises'
import { kinds } from '../shared/arcade.mjs'
import { readFile } from 'node:fs/promises'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
const catalog = (await twitchCatalog({ offline: true })).filter((item) => !item.animated)
// Include two stalled channel faces so the random selection can encounter
// a broken CDN even though channel faces take priority over global emotes.
const extras = [
  ...catalog.filter((item) => item.name.startsWith('wlg')).slice(0, 12),
  ...catalog.filter((item) => !item.name.startsWith('wlg')).slice(0, 2),
]
const presents = ['duck', 'deer', 'cat', 'chat', 'heart', 'cookie', 'box']
const presentFiles = presents.map((name) => '/arcade/present-' + name + '.webp')
const browser = await launchGraphics()
const builds = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
if (!builds.length) builds.push('.')
const roots = builds.map((build) => resolvePath(build))
const art = await Promise.all(
  [1, 2, 3, 4].map((i) => readFile(resolvePath(roots.at(-1), `dist/art/toy${i}.webp`))),
)
const faces = winter.map((name) => extras.find((item) => item.name === name).image)

async function checkPresents(p, run, requests, local) {
  const field = p.locator('.wg-catch[data-roster="ready"]')
  await field.waitFor()
  const channel = extras.filter((item) => item.name.startsWith('wlg'))
  assert.equal(requests.size, 6, 'six countdown emotes')
  for (const src of requests) assert.ok(channel.some((item) => item.image === src))
  assert.deepEqual(local, new Set(presentFiles), 'optional countdown art')
  const names = await field
    .locator('.catch-present[data-present]')
    .evaluateAll((nodes) => nodes.map((node) => node.dataset.present))
  const available = extras.slice(0, 10).filter((item) => requests.has(item.image))
  const remote = run === 0 ? available.map((item) => item.name) : []
  const allowed = run === 2 ? ['gift'] : [...remote, ...presents.slice(0, -1)]
  assert.ok(names.length > 0 && names.every((name) => allowed.includes(name)), names.join(', '))
  if (run === 0) assert.ok(remote.includes(names[0]), 'first gift uses a decoded channel face')
  console.log('catch countdown', ['mixed CDN', 'hung CDN', 'missing art'][run], names)
}

async function checkSprites(p, fallback = false) {
  await p.waitForFunction(() => {
    const cells = [...document.querySelectorAll('.wg-match button[data-face] img')]
    return cells.length === 36 && cells.every((img) => img.complete && img.naturalWidth)
  })
  const board = await p.locator('.wg-match button[data-face]').evaluateAll((cells) =>
    cells.map((cell) => ({
      face: Number(cell.dataset.face),
      label: cell.getAttribute('aria-label').split(',')[0],
      src: cell.querySelector('img').src,
    })),
  )
  // A random deal need not contain all four types, but every distinct
  // face on the board must still have its own stable picture and name.
  const urls = new Map()
  for (const { face, label, src } of board) {
    if (urls.has(face)) assert.equal(urls.get(face), src)
    urls.set(face, src)
    if (fallback && face === 1) assert.equal(src, faces[1])
    else assert.match(src, /^blob:/)
    if (fallback && face >= 2) assert.ok(!winter.includes(label))
    else assert.equal(label, winter[face])
  }
  assert.equal(new Set(urls.values()).size, urls.size)
}
try {
  for (const root of roots) {
    process.chdir(root)
    console.log(root)
    // Keep comparisons with builds predating countdown decorations possible.
    const decorated = await stat('dist/arcade/present-box.webp').then(
      () => true,
      (error) => {
        if (error.code !== 'ENOENT' || root === roots.at(-1)) throw error
        return false
      },
    )
    const app = createGameServer({ dbPath: ':memory:', extras, twitch: () => false })
    app.server.listen(0, '127.0.0.1')
    await once(app.server, 'listening')
    const url = 'http://127.0.0.1:' + app.server.address().port
    try {
      for (const kind of kinds) {
        const used = new Set()
        await prepareRound(kind, [], new AbortController().signal, {
          async ready(urls) {
            for (const src of urls) used.add(src)
            return []
          },
          url(src) {
            return src
          },
        })
        const bytes = async (pixels) =>
          (
            await Promise.all([...used].map((src) => stat('dist' + displaySource(src, kind, pixels))))
          ).reduce((sum, file) => sum + file.size, 0)
        console.log(
          kind,
          'local sprites (bytes), originals / 390px at 2x / 390px at 3x',
          await bytes(Infinity),
          await bytes(780),
          await bytes(1170),
        )
        const wanted =
          kind === 'match'
            ? extras.filter((x) => winter.includes(x.name))
            : kind === 'snake' || kind === 'memory'
              ? extras
              : []
        const samples = []
        const countdown = decorated && kind === 'catch'
        if (countdown) {
          const sizes = await Promise.all(presentFiles.map((src) => stat('dist' + src)))
          console.log(
            'catch optional countdown sprites (bytes)',
            sizes.reduce((n, file) => n + file.size, 0),
          )
        }
        for (let run = 0; run < 3; run++) {
          const p = await browser.newPage()
          p.setDefaultTimeout(5000)
          const requests = new Set()
          const local = new Set()
          const early = []
          let started = false
          const visible = Promise.withResolvers()
          if (countdown) {
            p.on('websocket', (socket) => {
              socket.on('framesent', ({ payload }) => {
                if (typeof payload === 'string' && payload.startsWith('42["game:start","catch",'))
                  started = true
              })
            })
          }
          const { promise, resolve } = Promise.withResolvers()
          await p.exposeFunction('begin', resolve)
          await p.route('**/*', async (r) => {
            const src = r.request().url()
            const path = new URL(src).pathname
            if (src.startsWith(url) && path.startsWith('/arcade/present-')) {
              local.add(path)
              if (!started) early.push(path)
              // Deliberately withhold every optional response until the
              // measured playfield exists. Only the last run loses local art.
              await visible.promise
              return run === 2 ? r.fulfill({ status: 404 }) : r.continue()
            }
            if (src.startsWith(url)) return r.continue()
            const i = extras.findIndex((x) => x.image === src)
            if (i < 0) return r.abort()
            requests.add(src)
            if (countdown) {
              if (!started) early.push(src)
              await visible.promise
              if (run > 0) return
            }
            if (i >= 10) return
            await promise
            await sleep(100)
            await r
              .fulfill({
                body: art[Math.max(0, faces.indexOf(src))],
                contentType: 'image/webp',
                headers: { 'Access-Control-Allow-Origin': '*' },
              })
              .catch(() => {})
          })
          await p.goto(url)
          await p.locator('.shortcut.games').click()
          await p.waitForSelector('.wg-choice')
          await p.waitForTimeout(100)
          const time = await p.evaluate(
            (kind) =>
              new Promise((resolve) => {
                const start = performance.now()
                setTimeout(() => resolve(Infinity), 5000)
                const watcher = new MutationObserver(() => {
                  if (document.querySelector(kind === 'snow' ? '.wg-search' : '.wg-' + kind)) {
                    watcher.disconnect()
                    resolve(performance.now() - start)
                  }
                })
                watcher.observe(document.body, { subtree: true, childList: true })
                document.querySelector('[data-kind="' + kind + '"]').click()
                window.begin()
              }),
            kind,
          )
          visible.resolve()
          assert.ok(Number.isFinite(time))
          assert.deepEqual(early, [], kind + ' optional requests before start')
          if (countdown) {
            assert.ok(started, 'catch started before the board appeared')
            await checkPresents(p, run, requests, local)
          } else {
            assert.deepEqual(requests, new Set(wanted.map((item) => item.image)), kind + ' CDN')
          }
          if (kind === 'match') await checkSprites(p)
          samples.push(Math.round(time * 10) / 10)
          await p.close()
        }
        console.log(
          kind,
          samples,
          'median',
          samples.toSorted((a, b) => a - b)[1],
          'CDN before start',
          wanted.length,
        )
      }
      // Mix an allowed fetch, an image-only CDN, a 404 and a hung response.
      // No live requests are made. Disabling the browser cache exposes a
      // second broken download after a previously successful decode.
      const p = await browser.newPage()
      p.setDefaultTimeout(5800)
      await p.route('**/*', (route) => {
        const src = route.request().url()
        if (src.startsWith(url)) return route.continue()
        const i = faces.indexOf(src)
        if (i < 0) return route.abort()
        if (i === 3) return
        return route.fulfill({
          body: art[i],
          status: i === 2 ? 404 : 200,
          contentType: 'image/webp',
          headers: { 'Access-Control-Allow-Origin': i === 1 ? 'https://other.invalid' : '*' },
        })
      })
      await p.goto(url)
      await p.locator('.shortcut.games').click()
      await p.locator('[data-kind="match"]').click()
      await checkSprites(p, true)
      await p.close()
      console.log('Verified decoded Twitch faces, image-only CDN and local fallbacks on 36 cells')
    } finally {
      await app.close()
    }
  }
} finally {
  await browser.close()
}
