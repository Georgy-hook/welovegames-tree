import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findToy, touchToy, treeCue } from '../src/parade/treeEffects.js'
import { nudge } from '../src/tree/sway.js'

// A translated 400 x 500 tree. Record only animations of the existing artwork.
function fixture(t) {
  const toys = [],
    bulbs = []
  const game = { isConnected: true, querySelector: () => root }
  const screen = {
    hidden: false,
    documentElement: { dataset: {} },
    elementFromPoint: () => root,
  }
  globalThis.document = screen
  globalThis.window = { matchMedia: () => ({ matches: false }) }
  t.after(() => {
    delete globalThis.window
    delete globalThis.document
  })
  const rect = { left: 100, right: 500, top: 50, bottom: 550, width: 400, height: 500 }
  function artwork(left, top) {
    return {
      style: { left: left + '%', top: top + '%' },
      effects: [],
      animate(frames, options) {
        const motion = {
          frames,
          options,
          cancelled: false,
          cancel() {
            this.cancelled = true
            this.oncancel?.()
          },
        }
        this.effects.push(motion)
        return motion
      },
    }
  }
  const star = artwork(50, 0)
  const root = {
    parentElement: { getBoundingClientRect: () => rect },
    getBoundingClientRect: () => rect,
    contains: (el) => el === root || toys.includes(el),
    closest: () => null,
    querySelector: (s) => (s.includes('winter-star') ? star : null),
    querySelectorAll: (s) => (s.includes('hanging') ? toys : bulbs),
  }
  function toy(x, y, shape = 'classic') {
    const face = artwork(x, y)
    const item = {
      style: face.style,
      dataset: { shape },
      face,
      matches: () => true,
      closest: () => game,
      getBoundingClientRect: () => ({
        left: 90 + 4 * x,
        right: 110 + 4 * x,
        top: 40 + 5 * y,
        bottom: 60 + 5 * y,
        width: 20,
        height: 20,
      }),
      querySelector: (s) => (s === '.bauble' ? face : { naturalWidth: 40 }),
    }
    toys.push(item)
    return item
  }
  function light(x, y) {
    const lamp = artwork(x, y)
    lamp.dataset = { x: String(x), y: String(y) }
    bulbs.push(lamp)
    return lamp
  }
  return { game, root, screen, toy, light, star, bulbs, toys }
}

test('Paw targets a visible lower ornament in viewport coordinates, including read-only trees', (t) => {
  const { game, screen, root, toy } = fixture(t)
  toy(35, 47, 'round')
  toy(20, 99)
  assert.equal(findToy(game, 'left'), null)
  toy(24, 78)
  const left = toy(31, 80, 'round')
  const right = toy(78, 81)
  assert.deepEqual(findToy(game, 'left'), { x: 224, y: 460, element: left })
  assert.equal(findToy(game, 'right').element, right)
  screen.elementFromPoint = (x) => (x < 300 ? {} : root)
  assert.equal(findToy(game, 'left').element, right)
  right.checkVisibility = () => false
  assert.equal(findToy(game, 'right'), null)
})

test('The rim must be visible at impact even if the centre is still in view', (t) => {
  const { root, screen, toy } = fixture(t)
  const pendant = toy(25, 75, 'round')
  const point = { x: 196, y: 433 }
  const hit = () => touchToy(pendant, 'left', undefined, point)
  screen.elementFromPoint = (x, y) => (y > 430 ? {} : root)
  assert.ok(!hit())
  screen.elementFromPoint = () => root
  const clip = root.parentElement.getBoundingClientRect()
  clip.bottom = 431
  assert.ok(!hit())
  clip.bottom = 550
  pendant.checkVisibility = () => false
  assert.ok(!hit())
  assert.equal(pendant.face.effects.length, 0)
  pendant.checkVisibility = () => true
  assert.equal(hit(), true)
  assert.equal(pendant.face.effects.length, 1)
})

test('Paws and bells can move a 3D pendant without a duplicate DOM image', (t) => {
  const { game, toy } = fixture(t)
  const pendant = toy(27, 76, 'drop')
  pendant.face.classList = { contains: (name) => name === 'bauble-live' }
  pendant.querySelector = (selector) => (selector === '.bauble' ? pendant.face : null)
  assert.equal(findToy(game, 'left'), null)
  pendant.dataset.solid = 'drop'
  assert.equal(findToy(game, 'left')?.element, pendant)
  touchToy(pendant, 'left')
  assert.equal(pendant.face.effects.length, 1)
  assert.deepEqual(pendant.face.effects[0].frames, [])
  const controller = new AbortController()
  treeCue(game, 'bells', 'right', controller.signal)
  assert.equal(pendant.face.effects.length, 2)
  assert.equal(pendant.face.effects[0].cancelled, true)
  assert.deepEqual(pendant.face.effects[1].frames, [])
  controller.abort()
  assert.equal(pendant.face.effects[1].cancelled, true)
  delete pendant.dataset.solid
  assert.equal(findToy(game, 'left'), null)
})

test('A tap moves only the touched pendant and nearby lights, then settles without replay', (t) => {
  const { toy, light } = fixture(t)
  const hit = toy(40, 70),
    other = toy(70, 80)
  const near = light(40, 65),
    far = light(70, 40)
  touchToy(hit, 'left')
  touchToy(hit, 'left')
  assert.equal(hit.face.effects.length, 1)
  const { frames } = hit.face.effects[0]
  assert.match(frames[1].transform, /rotateZ\(-/)
  assert.equal(frames.at(-1).transform, frames[0].transform)
  assert.equal(other.face.effects.length, 0)
  assert.equal(near.effects.length, 1)
  assert.equal(far.effects.length, 0)
})

test('Light waves reverse, the star gathers upper light and bells only sway lower branches', (t) => {
  for (const kind of ['wave', 'star', 'bells', 'warm', 'frost']) {
    const { game, toy, light, star } = fixture(t)
    const high = light(70, 30),
      low = light(30, 75)
    const bottom = toy(60, 73),
      top = toy(40, 35)
    treeCue(game, kind, 'right')
    assert.equal(top.face.effects.length, 0)
    assert.equal(bottom.face.effects.length, Number(kind === 'bells'))
    assert.equal(star.effects.length, Number(kind === 'star'))
    if (kind === 'star') assert.equal(low.effects.length, 0)
    else if (kind === 'bells') assert.equal(high.effects.length, 0)
    else assert.equal(high.effects[0].options.delay < low.effects[0].options.delay, kind !== 'warm')
  }
})

test('Skipping cancels pending light waves and the paw, retaining a later player nudge', (t) => {
  const { game, toy, star, light } = fixture(t)
  const hit = toy(23, 73)
  const high = light(60, 28)
  const controller = new AbortController()
  treeCue(game, 'star', 'left', controller.signal)
  touchToy(hit, 'left', controller.signal)
  const manual = nudge(hit)
  controller.abort()
  assert.ok(star.effects[0].cancelled)
  assert.ok(high.effects[0].cancelled)
  assert.ok(hit.face.effects[0].cancelled)
  assert.equal(manual.cancelled, false)
  treeCue(game, 'star', 'right')
  assert.equal(star.effects.length, 2)
})

test('Hidden, blocked and reduced scenes stay quiet and bursts have a bounded budget', (t) => {
  const { game, screen, toy, light, bulbs } = fixture(t)
  const hit = toy(40, 70)
  for (let i = 0; i < 120; i++) light(30 + i / 3, 70)
  screen.hidden = true
  treeCue(game, 'wave', 'left')
  screen.hidden = false
  screen.documentElement.dataset.motion = 'off'
  touchToy(hit, 'left')
  treeCue(game, 'bells', 'right')
  assert.equal(findToy(game, 'left'), null)
  assert.equal(hit.face.effects.length, 0)
  assert.equal(
    bulbs.some((b) => b.effects.length),
    false,
  )
  screen.documentElement.dataset.motion = 'on'
  for (let i = 0; i < 100; i++) treeCue(game, 'wave', 'left')
  const effects = bulbs.flatMap((b) => b.effects)
  assert.ok(effects.length > 1 && effects.length <= 28)
  assert.ok(effects[0].options.delay < effects.at(-1).options.delay)
})
