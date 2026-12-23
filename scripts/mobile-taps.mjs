import assert from 'node:assert/strict'
import { once } from 'node:events'
import { io } from 'socket.io-client'

// Run separately from the frame measurements. elementFromPoint forces a
// layout pass. Also tap through Chrome's real touch hit testing, which may
// choose a neighbouring control when several targets are small.
export async function inspectTaps(page, url, world, players) {
  const view = page.locator('.view[data-view="world"]')
  const buttons = view.locator('button.hanging')
  const targets = await buttons.evaluateAll((nodes) =>
    nodes.map((n) => {
      const r = n.getBoundingClientRect()
      const x = r.left + r.width / 2,
        y = r.top + r.height / 2
      const here = document.elementFromPoint(x, y)
      return {
        id: n.dataset.ornament,
        shape: n.dataset.shape,
        x,
        y,
        target: here?.closest('.hanging')?.dataset.ornament ?? here?.className ?? 'outside',
      }
    }),
  )
  const blocked = targets.filter((t) => t.target !== t.id)
  assert.deepEqual(blocked, [], 'Covered ornament centres ' + JSON.stringify(blocked.slice(0, 5)))
  const authors = new Map(world.items.map((i) => [i.id, i.authorName]))
  const shapes = new Set()
  async function tap({ id, x, y }) {
    await page.touchscreen.tap(x, y)
    const panel = page.locator('.ornament-author')
    await panel.waitFor({ timeout: 15000 })
    const author = await panel.locator('bdi').first().textContent()
    assert.equal(author, authors.get(id), 'Wrong author for ' + id)
    await page.keyboard.press('Escape')
    await page.locator('.shade').waitFor({ state: 'hidden', timeout: 5000 })
  }
  for (const t of targets) {
    if (shapes.has(t.shape)) continue
    await tap(t)
    shapes.add(t.shape)
  }
  assert.equal(shapes.size, 7)
  const feeders = players.slice(0, 64).map((p) =>
    io(url, {
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      autoConnect: false,
      extraHeaders: { Cookie: 'wlgtree=' + p.token, Origin: url },
      auth: { playerId: p.id, worldStats: true },
    }),
  )
  try {
    await Promise.all(
      feeders.map((s) => {
        const ready = once(s, 'state', { signal: AbortSignal.timeout(8000) })
        s.connect()
        return ready
      }),
    )
    const active = page.waitForFunction(
      () => {
        const view = document.querySelector('.view[data-view="world"]')
        for (const b of view.querySelectorAll('button.hanging[style*="translate:"]')) {
          if (!b.style.translate) continue
          const rect = b.getBoundingClientRect()
          const x = rect.left + rect.width / 2,
            y = rect.top + rect.height / 2
          if (document.elementFromPoint(x, y)?.closest('.hanging') === b)
            return { id: b.dataset.ornament, x, y }
        }
      },
      undefined,
      { timeout: 10000 },
    )
    const [handle, feeds] = await Promise.all([
      active,
      Promise.all(
        feeders.map((s) => s.timeout(5000).emitWithAck('act', { type: 'feed', requestId: 'tap-feed' })),
      ),
    ])
    for (const result of feeds) assert(result.ok, result.error)
    await tap(await handle.jsonValue())
    await handle.dispose()
  } finally {
    for (const s of feeders) s.disconnect()
  }
  console.log(
    'taps',
    JSON.stringify({ centres: targets.length, shapes: shapes.size, feeds: feeders.length, moving: 1 }),
  )
}
