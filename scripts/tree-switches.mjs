// Assert the first composited frame of each visit, including clicks from
// inside requestAnimationFrame. Waiting until the tree settles misses flashes.
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { expect } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import { createGameServer } from '../server/app.mjs'
import { WORLD_TREE } from '../shared/ornaments.mjs'
import { growth } from '../src/tree/growth.js'
import { arrange } from '../src/tree/layout.js'

const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
const { store } = app
const browser = await launchGraphics()
const errors = []

function player(name, count, shape) {
  const account = store.login().result
  const { id } = account
  if (name) store.act(id, { type: 'profile', name })
  store.reward(id, 5000)
  for (let i = 0; i < count; ++i) {
    const item = store.act(id, { type: 'buy', key: 'toy' + ((count % 3) + 1) }).result
    const me = store.me(id)
    const { x, y } = arrange(me.items, me.height, item, growth(me)).suggest()
    store.act(id, { type: 'place', id: item.id, x, y, shape })
  }
  return account
}

function probe({ still, expected }) {
  localStorage.setItem('parade', 'off')
  const root = () => document.querySelector('.view')
  const contexts = new Set()
  let canvas
  if (still) {
    const get = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type === 'webgl2' ? null : get.call(this, type, ...args)
    }
  } else {
    const gl = WebGL2RenderingContext.prototype
    const clear = gl.clear
    const draw = gl.drawElementsInstanced
    const screen = (ctx) =>
      ctx.canvas.closest('.view .winter-fir') && !ctx.getParameter(ctx.DRAW_FRAMEBUFFER_BINDING)
    gl.clear = function (bits) {
      if (bits & this.COLOR_BUFFER_BIT && screen(this)) {
        contexts.add(this)
        canvas = { owner: root().dataset.view, shoots: 0, glass: [] }
      }
      return clear.call(this, bits)
    }
    gl.drawElementsInstanced = function (...args) {
      const result = draw.apply(this, args)
      if (canvas && screen(this)) {
        // Each fixture uses a single shape, hence one full batch per material.
        const instances = args[4]
        if (instances > 1000) canvas.shoots = instances
        else if (instances) canvas.glass.push(instances)
      }
      return result
    }
  }
  window.framesChecked = []
  window.checkTree = () => {
    const owner = root().dataset.view
    const { branches, items, top } = expected[owner]
    const all = [...root().querySelectorAll('[data-ornament]')]
    const solid = all.filter((el) => el.dataset.solid).length
    const star = root().querySelector('.winter-star')
    const issues = []
    const ids = all.map((el) => el.dataset.ornament + ':' + el.dataset.shape).sort()
    if (ids.join() !== items.join()) issues.push('ornaments')
    if (star.dataset.top !== top || (star.dataset.solid && star.dataset.solid !== top))
      issues.push('topper')
    if (still) {
      const pine = root().querySelector('.winter-fir > img')
      if (
        !pine?.naturalWidth ||
        !pine.checkVisibility({ visibilityProperty: true }) ||
        root().querySelectorAll('.winter-shoot').length + 1 !== branches
      )
        issues.push('fallback')
    } else {
      if (contexts.size !== 1 || canvas?.owner !== owner) issues.push('previous canvas')
      if (canvas?.shoots !== branches * 16) issues.push('needles')
      // The DOM shows the current ornaments until the depth sample is ready.
      if (!!solid !== !!canvas?.glass.length || canvas?.glass.some((count) => count !== solid))
        issues.push('previous glass')
    }
    window.framesChecked.push({ owner, issues })
  }
  window.watchTree = () => {
    // ResizeObserver runs after the animation callbacks but before paint.
    new MutationObserver(() => {
      const observer = new ResizeObserver(() => {
        observer.disconnect()
        window.checkTree()
      })
      observer.observe(root())
    }).observe(root(), { attributes: true, attributeFilter: ['data-view'] })
  }
}

try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  const home = player(null, 1, 'round')
  const a = player('Север', 2, 'drop').id
  const b = player('Вьюга', 3, 'heart').id
  const empty = player('Иней', 0).id
  const giver = player(null, 4, 'star').id
  for (const { id } of store.tree(giver).items) store.act(giver, { type: 'share', id })
  for (let i = 0; i < 20; i++) {
    store.act(giver, { type: 'buy', key: 'food' })
    store.act(giver, { type: 'feed' })
  }
  // The same tree geometry with a different owner must not share decorations.
  const { seed, species, color } = store.tree(home.id)
  const { tree } = store
  store.tree = (key) => (key === a ? { ...tree(key), seed, species, color } : tree(key))
  const expected = {}
  for (const key of ['my', 'world', a, b, empty]) {
    const data =
      key === 'world' ? { ...store.world(), ...WORLD_TREE } : store.tree(key === 'my' ? home.id : key)
    expected[key] = {
      branches: growth(data).branches.length,
      top: key === 'world' ? 'community' : data.topper || 'gold',
      items: data.items.map((item) => item.id + ':' + item.shape).sort(),
    }
  }
  const html = await readFile('dist/index.html', 'utf8')
  const engine = html.match(
    /<template id="fir-assets">\s*<link rel="modulepreload"[^>]*href="([^"]+)"/,
  )?.[1]
  expect(engine).toBeTruthy()
  for (const still of [false, true]) {
    const page = await browser.newPage({
      viewport: still ? { width: 390, height: 844 } : { width: 1280, height: 768 },
      isMobile: still,
      hasTouch: still,
      reducedMotion: still ? 'reduce' : 'no-preference',
    })
    page.setDefaultTimeout(7500)
    const graphics = []
    page.on('request', (r) => {
      const { pathname } = new URL(r.url())
      if (pathname === engine || pathname.endsWith('.glb')) graphics.push(pathname)
    })
    page.on('pageerror', (err) => errors.push(err.message))
    await page.route('**/*', (r) =>
      new URL(r.request().url()).origin === url ? r.continue() : r.abort(),
    )
    await page.context().addCookies([{ name: 'wlgtree', value: home.token, url }])
    await page.addInitScript(probe, { still, expected })
    await page.goto(url)
    const view = page.locator('.view')
    async function settled(key) {
      await expect(view).toHaveAttribute('data-view', key)
      if (still) await expect(view.locator('.winter-trunk')).toBeVisible()
      else {
        await expect(view.locator('.winter-star')).toHaveAttribute('data-solid', expected[key].top)
        await expect(view.locator('.hanging[data-solid]')).toHaveCount(expected[key].items.length)
      }
      await page.evaluate(() => window.checkTree())
    }
    await settled('my')
    const requested = []
    let pineRequests = 0
    if (still)
      page.on('request', (r) => {
        if (r.url().includes('/assets/pine-')) pineRequests++
      })
    await page.evaluate(() => window.watchTree())
    const toggle = async (tabs) => {
      requested.push(...tabs.map((i) => (i ? 'world' : 'my')))
      await page.evaluate(async (tabs) => {
        const choices = document.querySelectorAll('.tree-tabs button')
        const tick = () => new Promise(requestAnimationFrame)
        for (const [i, t] of tabs.entries()) {
          for (let j = 0; j <= i % 3; j++) await tick()
          choices[t].click()
        }
        await tick()
      }, tabs)
    }
    await toggle([1])
    await settled('world')
    await toggle([0, 1, 0, 1, 0, 1, 0])
    await settled('my')
    // Extra boughs must reuse the decoded image when HTTP caching is off.
    expect(pineRequests).toBe(0)
    for (const key of [a, b, empty]) {
      await page.locator('.shortcut.social').click()
      await page.locator('.soc-row[data-player="' + key + '"]').click()
      await page.getByRole('button', { name: 'Посмотреть ёлку', exact: true }).click()
      requested.push(key)
      await settled(key)
    }
    await toggle([1, 0, 1, 0])
    await settled('my')
    const frames = await page.evaluate(() => window.framesChecked)
    const visited = frames.map((f) => f.owner).filter((key, i) => i && key !== frames[i - 1].owner)
    expect(visited).toEqual(requested)
    expect(frames.filter((f) => f.issues.length)).toEqual([])
    // The disabled case still exposes WebGL2RenderingContext. No engine
    // or model download should be needed to visit every kind of tree.
    if (still) expect(graphics).toEqual([])
    else expect(graphics).toContain(engine)
    await page.close()
  }
  expect(errors).toEqual([])
  console.log('Rapid switches passed: owners, needles, glass, tree tops and mobile fallback')
} finally {
  await browser.close()
  await app.close()
}
