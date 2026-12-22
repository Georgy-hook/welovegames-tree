import { motionAllowed } from '../motion.js'
import { nudge } from '../tree/sway.js'

const nextCue = new WeakMap()
const nextTouch = new WeakMap()

function scene(game) {
  if (!game?.isConnected || !motionAllowed()) return null
  const root = game.querySelector(':scope > .view:not([inert],[data-detail],[data-placing]) > .plant')
  return root && !root.querySelector('.winter-fir[data-waiting]') ? root : null
}

// Use the actual projection, including chat, safe areas and the current growth
// frame. Guest and shared ornaments are spans with pointer-events: none.
function lowerToys(root, side) {
  const box = root.getBoundingClientRect()
  const clip = root.parentElement.getBoundingClientRect()
  const candidates = []
  for (const element of root.querySelectorAll('.hanging[data-ornament]:not(.preview)')) {
    const r = element.getBoundingClientRect()
    const x = r.left + r.width / 2
    const y = r.bottom
    if (!r.width || !r.height || r.top + r.height / 2 < box.top + box.height * 0.6) continue
    if (r.left < clip.left || r.right > clip.right || r.top < clip.top || y > clip.bottom) continue
    if (element.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) === false)
      continue
    const image = element.querySelector('.bauble-glass, .bauble-face')
    if (!image?.naturalWidth) continue
    const across = (side === 'right' ? box.right - x : x - box.left) / box.width
    const height = (box.bottom - y) / box.height
    const glass =
      element.dataset.shape === 'round' ? 0.19 : image.classList?.contains('bauble-glass') ? 0.11 : 0
    const score = across + height * 1.4 - glass
    candidates.push({ x, y, element, score })
  }
  return candidates.sort((a, b) => a.score - b.score)
}

function exposed(root, point) {
  // Test just inside the edge to avoid landing one CSS pixel below the button.
  const hit = document.elementFromPoint(point.x, point.y - 1)
  return root.contains(hit) && (hit.closest('.hanging') ?? point.element) === point.element
}

export function findToy(game, side, reachable = () => true) {
  const root = scene(game)
  if (!root) return null
  const toy = lowerToys(root, side).find((point) => reachable(point) && exposed(root, point))
  return toy ? { x: toy.x, y: toy.y, element: toy.element } : null
}

// Work with the existing bulbs and their glow. Filter leaves their placement,
// evergreen opacity and the growth animation's scale channel untouched.
function lights(root) {
  return Array.from(root.querySelectorAll('.winter-bulb'), (node) => ({
    node,
    x: parseFloat(node.style.left) / 100,
    y: parseFloat(node.style.top) / 100,
  }))
}

// Keep the same filter order so the second glint interpolates rather than snapping.
const dim = 'hue-rotate(0deg) brightness(1.1) saturate(1)'
const shine = 'hue-rotate(0deg) brightness(2.5) saturate(1.45)'
const gold = 'hue-rotate(-14deg) brightness(1.65) saturate(2)'
const ice = 'hue-rotate(160deg) brightness(1.85) saturate(1.6)'

// Cancel only animations started by this scene. A later manual nudge owns
// its own Animation and must continue if the viewer skips the parade.
function burst(signal, cooldown, root) {
  const end = performance.now() + 1800
  cooldown.set(root, end)
  const motions = []
  signal?.addEventListener(
    'abort',
    () => {
      if (cooldown.get(root) === end) cooldown.delete(root)
      for (const motion of motions) motion.cancel()
    },
    { once: true },
  )
  return (motion) => {
    if (motion) motions.push(motion)
  }
}

function pulse(track, node, tint, duration, delay, echo = false) {
  const frames = [{ filter: 'none' }, { filter: tint, offset: 0.23 }]
  if (echo) frames.push({ filter: dim, offset: 0.46 }, { filter: tint, offset: 0.64 })
  frames.push({ filter: 'none' })
  track(node.animate?.(frames, { duration, delay, easing: 'ease-in-out' }))
}

export function touchToy(element, side, signal) {
  if (signal?.aborted) return
  const root = scene(element?.closest('.game'))
  if (!root || !root.contains(element) || !element.matches('.hanging[data-ornament]:not(.preview)'))
    return
  if (nextTouch.get(root) > performance.now()) return
  const track = burst(signal, nextTouch, root)
  // A positive CSS rotation sends the bottom of a pendant to the left.
  track(nudge(element, side === 'right' ? 1.35 : -1.35))
  const x = parseFloat(element.style.left) / 100
  const y = parseFloat(element.style.top) / 100
  const distance = (p) => Math.hypot((p.x - x) * 0.8, p.y - y)
  const nearby = lights(root)
    .filter((p) => distance(p) < 0.19)
    .sort((a, b) => distance(a) - distance(b))
  for (const p of nearby.slice(0, 5)) pulse(track, p.node, gold, 520, distance(p) * 1300)
}

export function treeCue(game, kind, side, signal) {
  if (signal?.aborted) return
  const root = scene(game)
  if (!root || !['wave', 'star', 'bells', 'frost', 'warm'].includes(kind)) return
  if (nextCue.get(root) > performance.now()) return
  const track = burst(signal, nextCue, root)
  const direction = side === 'right' ? -1 : 1
  let bulbs = lights(root)
  if (kind === 'bells') {
    let count = 0
    for (const toy of lowerToys(root, side)) {
      if (!exposed(root, toy)) continue
      track(nudge(toy.element, direction * (count % 2 ? 0.62 : -0.8)))
      if (++count === 4) break
    }
    bulbs = bulbs.filter((p) => p.y > 0.6)
  }
  if (kind === 'star') {
    // Animate the artwork inside the owner's replace button, never the button.
    const star = root.querySelector('.winter-star img.topper-art')
    track(
      star?.animate?.(
        [
          { filter: 'none' },
          { filter: shine, offset: 0.34 },
          { filter: dim, offset: 0.55 },
          { filter: gold, offset: 0.72 },
          { filter: 'none' },
        ],
        { duration: 940, delay: 260, easing: 'ease-out', composite: 'add' },
      ),
    )
    bulbs = bulbs.filter((p) => p.y < 0.44)
  }
  const stride = Math.max(1, Math.ceil(bulbs.length / 28))
  for (let i = 0; i < bulbs.length; i += stride) {
    const { node, x, y } = bulbs[i]
    const across = direction === 1 ? x : 1 - x
    if (kind === 'wave') pulse(track, node, shine, 490, across * 940)
    if (kind === 'star') pulse(track, node, shine, 430, (0.44 - y) * 870)
    if (kind === 'bells') pulse(track, node, gold, 710, across * 380, true)
    if (kind === 'frost') pulse(track, node, ice, 870, y * 780)
    if (kind === 'warm') pulse(track, node, gold, 980, (1 - y) * 710)
  }
}
