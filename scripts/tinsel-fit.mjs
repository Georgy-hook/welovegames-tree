// Measure the contact on the actual GPU picking pass. Use the same production
// view as the multiplayer test, without writing frames, textures or a database.
import { growth } from '../src/tree/growth.js'
import { crowns, stages } from '../src/tree/stages.js'
import { foilScale, tinselPath, strandAnchors, branchHooks, withPin } from '../src/tree/tinselPath.js'

export async function checkCanopies(browser, url, main) {
  const viewURL = await main.evaluate(
    () =>
      performance
        .getEntriesByType('resource')
        .find((entry) => /\/assets\/view-[\w-]+\.js$/.test(entry.name))?.name,
  )
  if (!viewURL) throw Error('Missing production tree renderer')
  // Carry actual full-width pins into every narrower graft. Never seed the
  // next run from fitted points so the original layout can be recovered.
  const source = growth({ seed: 4381, height: 550, species: 'spruce', crown: 'cushion' })
  let pattern = { turns: 5, sag: 30, phase: 110 }
  for (let i = 0; i < 15; i++) {
    const handles = strandAnchors(tinselPath(source, pattern), pattern.pins)
    const free = handles.filter((p) => !p.pinned)
    if (!free.length) break
    const handle = free[i % free.length]
    const [branch] = branchHooks(source, handle, handles)
    if (!branch) throw Error('No branch for ' + handle.slot)
    pattern = withPin(pattern, handle.slot, branch)
  }
  if (pattern.pins.length < 8) throw Error('Missing crowded attachments')
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  try {
    await page.route(url + '/needle-probe', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><div class="plant"><div class="winter-fir"><canvas style="height:380px"></canvas></div></div>',
      }),
    )
    await page.goto(url + '/needle-probe')
    await page.evaluate(async (path) => {
      const { createView } = await import(path)
      const canvas = document.querySelector('canvas')
      let receive, fail
      const view = createView(
        canvas,
        canvas.getContext('webgl2', { alpha: true, antialias: true }),
        () => fail(Error('WebGL failure')),
        () => {},
        (sample) => receive(sample),
        () => {},
      )
      window.measureCanopy = async ({ model, radius }) => {
        const sample = await new Promise((resolve, reject) => {
          fail = reject
          const guard = setTimeout(() => reject(Error('Missing needle map')), 7000)
          receive = (map) => {
            clearTimeout(guard)
            resolve(map)
          }
          view.render(model.seed, model, false, 0.7)
        })
        if (!sample || sample.model !== model) throw Error('Stale picking pass')
        const end = performance.now() + 5000
        while (
          canvas.dataset.tinselFitted !== String(model.height) ||
          canvas.dataset.tinselKey !== model.tinselKey
        ) {
          if (performance.now() > end) throw Error('Missing final pose')
          await new Promise((resolve) => requestAnimationFrame(resolve))
        }
        const { pixels, width, height } = sample
        const world = (byte) => (byte / 255 - 0.5) * 88
        const read = (x, y) =>
          x < 0 || x >= width || y < 0 || y >= height ? 0 : pixels[4 * (y * width + x) + 3]
        const span = Math.ceil((radius * height) / 100)
        const hooks = new Set(model.tinsel.pins.map((p) => p.slot))
        let count = 0
        for (const [i, p] of canvas.tinselPath.entries()) {
          const label = model.crown + ' ' + model.species + ' ' + model.height + ' #' + i
          if (![p.x, p.y, p.z].every(Number.isFinite)) throw Error('Invalid pose ' + label)
          if (!p.front && !hooks.has(i)) continue
          const u = Math.floor((0.5 + p.x / 80) * width),
            v = Math.floor((1 - p.y / 100) * height)
          const seat = read(u, v)
          if (hooks.has(i)) {
            if (!p.front || seat < 128 || Math.abs(p.z - world(seat)) > radius * 0.5)
              throw Error('Unseated hook ' + label)
            hooks.delete(i)
          }
          if (seat && p.z < world(seat) - 0.01) throw Error('Buried strand ' + label)
          let tip = seat
          for (let j = -span; j <= span; j++)
            for (let k = -span; k <= span; k++) {
              if (j * j + k * k <= span * span) tip = Math.max(tip, read(u + k, v + j))
            }
          if (!tip || p.z - world(tip) > radius + 0.01) throw Error('Floating strand ' + label)
          count++
        }
        if (hooks.size || !count) throw Error('Missing attachment')
        return count
      }
    }, viewURL)
    let cases = 0,
      contacts = 0
    for (const [index, { id: crown }] of crowns.entries()) {
      for (const [kind, species] of ['fir', 'pine', 'spruce'].entries()) {
        const profile = {
          seed: 32431 + index * 11,
          crown,
          species,
          color: 'green',
          tinsel: pattern,
          tinselKey: ['champagne', 'pearl', 'peppermint'][kind],
        }
        for (const { from: height } of stages) {
          const model = { ...growth({ ...profile, height }), treeKey: 'my' }
          const radius = foilScale(model, pattern.turns)
          contacts += await page.evaluate((opts) => window.measureCanopy(opts), { model, radius })
          cases++
        }
      }
    }
    console.log(
      'Tinsel contact passed',
      cases,
      'canopies,',
      contacts,
      'front samples,',
      cases * pattern.pins.length,
      'hooks',
    )
  } finally {
    await page.close()
  }
}
