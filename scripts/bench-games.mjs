// Isolate the client-side delay on each build. Use the same offline server.
// Ten emotes arrive 100 ms after selection and the last four never respond.
import { resolve as resolvePath } from 'node:path'
import assert from 'node:assert/strict'
import { launchGraphics } from './graphics-browser.mjs'
import { createGameServer } from '../server/app.mjs'
import { twitchCatalog } from '../server/twitch.mjs'
import { readFile } from 'node:fs/promises'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
const extras = (await twitchCatalog({ offline: true })).slice(0, 14)
const browser = await launchGraphics()
const builds = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
if (!builds.length) builds.push('.')
const roots = builds.map((build) => resolvePath(build))
const body = await readFile(resolvePath(roots.at(-1), 'dist/art/toy1.webp'))
try {
  for (const root of roots) {
    process.chdir(root)
    console.log(root)
    const app = createGameServer({ dbPath: ':memory:', extras, twitch: () => false })
    app.server.listen(0, '127.0.0.1')
    await once(app.server, 'listening')
    const url = 'http://127.0.0.1:' + app.server.address().port
    try {
      for (const kind of ['memory', 'snake', 'match']) {
        const samples = []
        for (let run = 0; run < 3; run++) {
          const p = await browser.newPage()
          p.setDefaultTimeout(5000)
          const requests = new Set()
          const { promise, resolve } = Promise.withResolvers()
          await p.exposeFunction('begin', resolve)
          await p.route('**/*', async (r) => {
            const src = r.request().url()
            if (src.startsWith(url)) return r.continue()
            const i = extras.findIndex((x) => x.image === src)
            if (i < 0) return r.abort()
            requests.add(src)
            if (i >= 10) return
            await promise
            await sleep(100)
            await r.fulfill({ body, contentType: 'image/webp' }).catch(() => {})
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
                  if (document.querySelector('.wg-' + kind)) {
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
          assert.equal(requests.size, 14)
          assert.ok(Number.isFinite(time))
          samples.push(Math.round(time * 10) / 10)
          await p.close()
        }
        console.log(kind, samples, 'median', samples.toSorted((a, b) => a - b)[1])
      }
    } finally {
      await app.close()
    }
  }
} finally {
  await browser.close()
}
