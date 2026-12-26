// Run after a build. Two independent spectators follow the same vote.
// Only the second viewer's verdict is delayed. Browser wall clocks run
// normally, the server has a fixed offset throughout the reveal.
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { REVEAL_LEAD_MS } from '../shared/world-lab.mjs'
import { clips } from '../src/music/fxClips.js'
import { launchGraphics } from './graphics-browser.mjs'
import { joinSpectators } from './spectators.mjs'

const delay = 420
const view = '.view[data-view=world]'
const finale = '.mutation-reveal'
const lab = '.growth [data-lab-open]'
const clients = []
const faults = []
let offset = 0
const game = createGameServer({
  dbPath: ':memory:',
  extras: [],
  twitch: () => false,
  now: () => Date.now() + offset,
  percent: () => 99,
  mutagenRoll: () => 0,
})
const { store } = game
const browser = await launchGraphics({
  args: ['--mute-audio', '--autoplay-policy=user-gesture-required'],
})

// Observe actual DOM commits, not the time when Node next polls the browser.
// Capture Web Audio's scheduled device time without replacing the audio.
function instrument({ id, muted, glass, view, finale, url }) {
  // A broadcast has an embedded chat. Only instrument our top-level page.
  if (window !== window.top || location.origin !== url) return
  localStorage.setItem('guide-' + id, '1')
  localStorage.setItem('paradeMode', 'off')
  localStorage.setItem('treeSounds', muted ? 'off' : 'on')
  localStorage.setItem('motion', 'on')
  localStorage.setItem('lang', 'en')
  const clock = () => performance.timeOrigin + performance.now()
  const run = (window.finaleProbe = { starts: [], changes: [], ends: [], hits: [], missing: [] })
  const { start } = AudioBufferSourceNode.prototype
  AudioBufferSourceNode.prototype.start = function (...args) {
    const value = start.apply(this, args)
    if (args[1] === glass && this.playbackRate.value < 0.8)
      run.hits.push(clock() + 1000 * (args[0] - this.context.currentTime))
    return value
  }
  let active, color
  const inspect = () => {
    const tree = document.querySelector(view)
    if (!tree) {
      color = undefined
      return
    }
    const effect = tree.querySelector(finale)
    const next = tree.dataset.treeColor
    if (!active && !effect && color === next) return
    const at = clock()
    if (effect !== active) {
      if (active) run.ends.push(at)
      if (effect)
        run.starts.push({ at, key: effect.dataset.mutation, round: effect.dataset.round, color: next })
      active = effect
    }
    if (color && color !== next) {
      run.changes.push({ at, color: next })
      const wash = effect?.querySelector('.mutation-wash')
      if (wash) run.peak = Number(getComputedStyle(wash).opacity)
    }
    color = next
    if (run.expected && run.starts.length && !run.missing.length) {
      const ids = Array.from(tree.querySelectorAll('.hanging'), (n) => n.dataset.ornament).sort()
      if (ids.join() !== run.expected || !tree.querySelector('[data-top=community]'))
        run.missing.push(at)
    }
  }
  new MutationObserver(inspect).observe(document, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-tree-color', 'data-view', 'data-ornament'],
  })
}

async function spectator(url, muted) {
  const { id, token } = store.login().result
  const page = await browser.newPage({
    viewport: { width: 1080, height: 690 },
    reducedMotion: 'no-preference',
  })
  page.on('pageerror', (e) => faults.push(e.message))
  await page.context().addCookies([{ url, name: 'wlgtree', value: token }])
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === url ? r.continue() : r.abort()))
  await page.addInitScript(instrument, { id, muted, glass: clips.glass[0], view, finale, url })
  return page
}

async function watch(page, url, ids) {
  await page.goto(url)
  // Actual input unlocks the game audio. Neither viewer donated or voted.
  await page.locator('.tree-tabs button').last().click()
  await expect(page.locator(lab)).toHaveText('Vote')
  const tree = page.locator(view)
  await expect(tree.locator('.winter-fir[data-presents=solid]')).toBeVisible()
  await expect(tree.locator('.hanging')).toHaveCount(ids.length)
  await expect(tree).toHaveAttribute('data-tree-color', 'green')
  await page.evaluate((expected) => (window.finaleProbe.expected = expected), ids.join())
}

try {
  game.server.listen(0, '127.0.0.1')
  await once(game.server, 'listening')
  const url = 'http://127.0.0.1:' + game.server.address().port
  const donors = Array.from({ length: 3 }, (_, i) => {
    const p = store.login().result
    store.act(p.id, { type: 'profile', name: 'Finale' + i })
    store.act(p.id, { type: 'feed' })
    for (const item of store.me(p.id).items) store.act(p.id, { type: 'share', id: item.id })
    return p
  })
  const ids = store
    .world()
    .items.map((i) => i.id)
    .sort()
  expect(ids).toHaveLength(9)
  await joinSpectators(url, donors, clients)
  const everyone = (action) =>
    Promise.all(
      clients.map(async (client) => {
        const ack = await client.timeout(5000).emitWithAck('act', action)
        expect(ack.ok, action.type + ' ' + ack.error).toBe(true)
      }),
    )

  const fast = await spectator(url, false)
  const slow = await spectator(url, true)
  const pages = [fast, slow]
  const joining = await spectator(url, true)
  let delayed = 0,
    probes = 0
  await slow.routeWebSocket('**/socket.io/**', (client) => {
    const server = client.connectToServer()
    let queue, firstAck
    client.onMessage((msg) => {
      const probe = typeof msg === 'string' && /^42(\d+)\["lab:clock"/.exec(msg)
      if (probe && ++probes === 1) firstAck = '43' + probe[1] + '['
      server.send(msg)
    })
    server.onMessage((msg) => {
      if (queue) return queue.push(msg)
      // Simulate the busy first load delaying just this viewer's clock reply.
      if (firstAck && typeof msg === 'string' && msg.startsWith(firstAck)) {
        firstAck = null
        queue = [msg]
        setTimeout(() => {
          for (const packet of queue) client.send(packet)
          queue = null
        }, 320)
        return
      }
      if (delayed || typeof msg !== 'string' || !msg.includes('"revealAt"')) return client.send(msg)
      // Preserve WebSocket ordering. Deliver the same final revision twice.
      queue = [msg, msg]
      const sent = performance.now()
      setTimeout(() => {
        delayed = performance.now() - sent
        for (const packet of queue) client.send(packet)
        queue = null
      }, delay)
    })
  })

  await everyone({ type: 'labDonate', round: 1 })
  await everyone({ type: 'labVote', round: 1, key: 'aurora' })
  offset = store.world().lab.endsAt - Date.now() - 10000
  await Promise.all(pages.map((page) => watch(page, url, ids)))
  // A new broadcast tab born in the server lead interval missed the vote
  // packet. It must not reveal the winner ahead of the other viewers.
  await fast.locator('[data-lab-live=waiting]').waitFor({ timeout: 14500 })
  await joining.goto(url + '/?stream=1', { waitUntil: 'domcontentloaded' })
  await expect(joining.locator(view)).toHaveAttribute('data-tree-color', 'green')
  await Promise.all(
    [...pages, joining].map((page) =>
      page.waitForFunction(() => window.finaleProbe.ends.length > 0, undefined, { timeout: 17000 }),
    ),
  )
  const verdict = store.world().lab
  expect(verdict.outcome).toBe('won')
  expect(delayed).toBeGreaterThanOrEqual(delay - 5)
  expect(probes).toBe(2)
  const target = verdict.revealAt - offset
  const read = (page) => page.evaluate(() => window.finaleProbe)
  const runs = await Promise.all(pages.map(read))
  const joined = await read(joining)
  expect(joined.starts).toHaveLength(1)
  expect(joined.changes).toEqual([{ at: expect.any(Number), color: 'blue' }])
  const joinSkew = joined.changes[0].at - runs[0].changes[0].at
  expect(Math.abs(joinSkew)).toBeLessThan(200)
  await joining.close()
  for (const run of runs) {
    expect(run.starts).toEqual([{ at: expect.any(Number), key: 'aurora', round: '1', color: 'green' }])
    expect(run.changes).toEqual([{ at: expect.any(Number), color: 'blue' }])
    expect(run.ends).toHaveLength(1)
    expect(run.missing).toEqual([])
    expect(run.peak).toBeGreaterThan(0.7)
    expect(Math.abs(run.starts[0].at - target)).toBeLessThan(250)
    expect(Math.abs(run.changes[0].at - target - 900)).toBeLessThan(250)
    expect(Math.abs(run.ends[0] - target - 2700)).toBeLessThan(350)
  }
  const skew = (field) => Math.abs(runs[0][field][0].at - runs[1][field][0].at)
  expect(skew('starts')).toBeLessThan(200)
  expect(skew('changes')).toBeLessThan(100)
  expect(runs[0].hits).toHaveLength(1)
  expect(runs[1].hits).toEqual([])
  const soundDelta = runs[0].hits[0] - runs[0].changes[0].at
  expect(Math.abs(soundDelta)).toBeLessThan(180)

  // Revisit on one device, reconnect with a fresh document on the other.
  // Neither route should replay the old finale, even during the next vote.
  await fast.locator('.tree-tabs button').first().click()
  await expect(fast.locator('.view[data-view=my]')).toBeVisible()
  await slow.reload()
  for (const page of pages) {
    await page.locator('.tree-tabs button').last().click()
    await expect(page.locator(view)).toHaveAttribute('data-tree-crown', 'cascade')
    await expect(page.locator(lab)).toHaveText('Results')
  }
  offset = verdict.nextAt - Date.now() + 1
  await everyone({ type: 'feed' })
  await everyone({ type: 'labDonate', round: 2 })
  await everyone({ type: 'labVote', round: 2, key: 'keep' })
  for (const page of pages) await expect(page.locator(lab)).toHaveText('Vote')
  offset = store.world().lab.endsAt - Date.now() + 1
  for (const page of pages) await expect(page.locator(lab)).toHaveText('Results')
  expect(store.world().lab.outcome).toBe('kept')
  await sleep(REVEAL_LEAD_MS + 1200)
  for (const page of pages) {
    const run = await read(page)
    expect(run.starts).toHaveLength(page === fast ? 1 : 0)
    expect(run.changes).toHaveLength(page === fast ? 1 : 0)
    await expect(page.locator(view)).toHaveAttribute('data-tree-color', 'blue')
    expect(run.hits).toHaveLength(page === fast ? 1 : 0)
    expect(run.missing).toEqual([])
    if (page === slow) expect(run.peak).toBeUndefined()
    const final = await page
      .locator(view + ' .hanging')
      .evaluateAll((nodes) => nodes.map((n) => n.dataset.ornament).sort())
    expect(final).toEqual(ids)
  }
  expect(faults).toEqual([])
  console.log({
    delayedMs: Math.round(delayed),
    startSkewMs: Math.round(skew('starts')),
    joinSkewMs: Math.round(joinSkew),
    changeSkewMs: Math.round(skew('changes')),
    soundDeltaMs: Math.round(soundDelta),
    ornaments: ids.length,
  })
} finally {
  await browser.close()
  clients.forEach((client) => client.disconnect())
  await game.close()
}
