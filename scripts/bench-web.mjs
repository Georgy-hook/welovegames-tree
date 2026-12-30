// Usage: node scripts/bench-web.mjs [projectRoot] [runs] [buildRoot] [--desktop] [--motion] [--no-webgl] [--return]
// Point projectRoot at a previously built checkout to use its original server.
import { launchGraphics } from './graphics-browser.mjs'
import { once } from 'node:events'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'

const [root, runCount, dist] = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
const source = resolve(root || '.')
const runs = Number(runCount || 5)
const motion = process.argv.includes('--motion')
const noWebGL = process.argv.includes('--no-webgl')
const entry = (p) => import(pathToFileURL(resolve(source, p)).href)
const { createGameServer } = await entry('server/app.mjs')
const { twitchCatalog } = await entry('server/twitch.mjs')
process.chdir(dist || source)
assert.ok(existsSync('dist/index.html'), 'Build the client first')
const app = createGameServer({
  dbPath: ':memory:',
  extras: await twitchCatalog({ offline: true }),
  twitch: () => false,
})
const { store } = app
const users = Array.from({ length: 300 }, () => store.login().result)
for (let i = 0; i < 50; i++) {
  store.act(users[i].id, {
    type: 'chat',
    text: 'Как у тебя получилась голубая ёлка? У меня уже ' + (i + 3) + ' игрушек на ветках.',
  })
}
const me = store.me
store.me = (...args) => ({ ...me(...args), color: 'green', species: 'fir', height: 440, seed: 7 })
app.server.listen(0, '127.0.0.1')
await once(app.server, 'listening')
const origin = 'http://127.0.0.1:' + app.server.address().port
const browser = await launchGraphics({
  args: noWebGL ? ['--disable-webgl'] : [],
})
const samples = []
const median = (data) => {
  const sorted = data.slice().sort((a, b) => a - b)
  const i = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[i] : (sorted[i] + sorted[i - 1]) / 2
}
try {
  for (let i = 0; i < runs; i++) {
    const desktop = process.argv.includes('--desktop')
    const page = await browser.newPage({
      viewport: desktop ? { width: 1366, height: 768 } : { width: 390, height: 844 },
      reducedMotion: motion ? 'no-preference' : 'reduce',
    })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.context().addCookies([{ name: 'wlgtree', value: users[299].token, url: origin }])
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 60,
      downloadThroughput: 1000000,
      uploadThroughput: 500000,
    })
    // Keep the HTTP cache and account from an initial visit on this connection,
    // discarding the page, its JS heap and its GPU resources.
    if (process.argv.includes('--return')) {
      await page.goto(origin)
      await page.locator('.actions .azure').waitFor()
      if (motion && !noWebGL) await page.locator('.gramophone-body[data-render="3d"]').waitFor()
      await page.waitForLoadState('networkidle')
      await page.goto('about:blank')
    }
    await page.addInitScript((flat) => {
      function painted(canvas) {
        if (!window.treeFrame && canvas.closest('.view'))
          requestAnimationFrame(() => (window.treeFrame ||= performance.now()))
      }
      if (flat) {
        document.addEventListener('fir-ready', (event) => painted(event.target))
      } else {
        const api = WebGL2RenderingContext.prototype
        const draw = api.drawElementsInstanced
        api.drawElementsInstanced = function (...args) {
          const result = draw.apply(this, args)
          painted(this.canvas)
          return result
        }
      }
      function check() {
        if (document.querySelector('.actions .azure') && !document.querySelector('.offline'))
          window.controls = performance.now()
        else requestAnimationFrame(check)
      }
      requestAnimationFrame(check)
    }, noWebGL)
    await page.goto(origin)
    await page.waitForFunction(() => window.controls && window.treeFrame, null, { timeout: 15000 })
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all([...document.images].map((img) => img.decode()))
    })
    if (noWebGL) {
      await page.locator('.view .winter-trunk').waitFor({ timeout: 15000 })
    } else if (motion) {
      // Include the idle-loaded 3D player even on a fast connection where
      // networkidle can fire before its first request.
      await page.locator('.gramophone-body[data-render="3d"]').waitFor({ timeout: 15000 })
    }
    await page.waitForLoadState('networkidle')
    const startup = await page.evaluate(() => {
      const assets = performance
        .getEntriesByType('resource')
        .filter((r) => r.name.startsWith(location.origin))
      const sum = (list) =>
        Math.round(list.reduce((s, r) => s + (r.transferSize ? r.encodedBodySize : 0), 0) / 1000)
      const code = assets.filter((r) => /\.(js|css)$/.test(r.name))
      const models = assets.filter((r) => /\.glb$/.test(new URL(r.name).pathname))
      const bytes = sum(assets)
      const complete = Math.max(
        window.controls,
        window.treeFrame,
        ...assets.filter((r) => /\.(woff2|webp|png)$/.test(r.name)).map((r) => r.responseEnd),
      )
      return {
        controlsMs: Math.round(window.controls),
        treeMs: Math.round(window.treeFrame),
        sceneMs: Math.round(complete),
        lastModelMs: Math.round(Math.max(0, ...models.map((r) => r.responseEnd))),
        modelsKB: sum(models),
        codeKB: sum(code),
        totalKB: bytes,
      }
    })
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    })

    await page.setViewportSize({ width: 1366, height: 768 })
    await page.locator('.chat-button').click()
    await page.locator('.chat-log .chat-msg').nth(49).waitFor()
    const input = page.locator('.chat-body input.field')
    await input.focus()
    await cdp.send('Performance.enable')
    const metrics = async () =>
      Object.fromEntries(
        (await cdp.send('Performance.getMetrics')).metrics.map(({ name, value }) => [name, value]),
      )
    await page.keyboard.type('Test')
    const prior = await metrics()
    await page.keyboard.type('Happy holidays! '.repeat(5))
    const after = await metrics()
    const chatCPU = Math.round((after.ScriptDuration - prior.ScriptDuration) * 10000) / 10
    assert.equal((await input.inputValue()).length, 84)
    assert.deepEqual(errors, [])
    const sample = { ...startup, chatScriptMs: chatCPU }
    samples.push(sample)
    console.log(JSON.stringify(sample))
    await page.close()
  }
  console.log(
    'median',
    JSON.stringify(
      Object.fromEntries(Object.keys(samples[0]).map((k) => [k, median(samples.map((s) => s[k]))])),
    ),
  )
} finally {
  await browser.close()
  await app.close()
}
