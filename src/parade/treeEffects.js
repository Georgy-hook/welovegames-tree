import { motionAllowed } from '../motion.js'
import { nudge } from '../tree/sway.js'

const nextCue = new WeakMap()
const nextTouch = new WeakMap()
const emitted = new WeakSet()

// Points on the receiving boughs, measured from the entrance side.
// The two races finish on the far bank. A loose ball only reflects light;
// an actual paw strike instead uses the projected ornament below.
const accents = {
  'cat-paw': ['shine', 0.23, 0.83, 0.21, 0xffac76],
  'cat-chase': ['shine', 0.22, 0.82, 0.26, 0xff8765],
  'cat-ambush': ['snow', 0.23, 0.84, 0.4, 0xc4edff],
  'rabbit-hurdles': ['snow', 0.22, 0.82, 0.33, 0xdaefff],
  'rabbit-leaf': ['gust', 0.26, 0.67, 0.54, 0xffd68c],
  'penguin-bells': ['gust', 0.23, 0.76, 0.46, 0xffda73],
  'penguin-race': ['snow', 0.76, 0.78, 0.48, 0xa2e7ff],
  'penguin-avalanche': ['snow', 0.78, 0.84, 0.88, 0xace5ff],
  'elf-juggle': ['shine', 0.31, 0.56, 0.34, 0xff9675],
  'elf-mail': ['gust', 0.3, 0.59, 0.29, 0xffe6bd],
  'elf-gifts': ['snow', 0.25, 0.79, 0.37, 0xe9f9ff],
  'fox-star': ['shine', 0.5, 0.1, 0.78, 0xffdd72],
  'fox-hide': ['shine', 0.27, 0.73, 0.19, 0xffbb7a],
  'fox-lantern': ['shine', 0.24, 0.74, 0.66, 0xff9638],
  'santa-gift': ['snow', 0.22, 0.84, 0.58, 0xffe8bd],
  'santa-bells': ['gust', 0.38, 0.32, 0.61, 0xffd671],
  'santa-star': ['shine', 0.5, 0.1, 0.94, 0xffec94],
  'flamingo-glide': ['gust', 0.4, 0.26, 0.42, 0xffbbcf],
  'flamingo-dive': ['shine', 0.32, 0.48, 0.54, 0xff819c],
  'flamingo-santa': ['gust', 0.39, 0.27, 0.71, 0xffd6ab],
  'airmail-loop': ['gust', 0.39, 0.25, 0.83, 0xb7eaff],
  'airmail-letter': ['shine', 0.25, 0.81, 0.23, 0xffd39b],
  'georgy-toast': ['shine', 0.3, 0.58, 0.44, 0xffbc51],
  'georgy-look': ['shine', 0.47, 0.17, 0.67, 0xffefb9],
  'georgy-nod': ['shine', 0.3, 0.61, 0.27, 0xff88a2],
  'keeper-hello': ['shine', 0.28, 0.63, 0.28, 0xffda81],
  'keeper-window': ['shine', 0.34, 0.48, 0.55, 0xffe88c],
  'keeper-tea': ['shine', 0.29, 0.67, 0.24, 0xffa660],
}

function react(root, signal, kind, x, y, power, color) {
  // A resize can change a paw scene into the loose-ball variant after impact.
  // Never send both impulses or dispatch a stale one to the replacement tree.
  if (!root.dispatchEvent || signal?.aborted || emitted.has(signal)) return
  if (signal) emitted.add(signal)
  root.dispatchEvent(new CustomEvent('fir-cue', { detail: { kind, x, y, power, color, signal } }))
}

function scene(game) {
  if (!game?.isConnected || !motionAllowed() || game.matches?.(':has(> .shade)')) return null
  const root = game.querySelector(
    ':scope > .view:not([inert],[data-placing],[data-dragging]) > .plant:not([data-holding],[data-threading])',
  )
  return root && !root.querySelector('.winter-fir[data-waiting]') ? root : null
}

// Use the actual projection, including chat, safe areas and the current growth
// frame. A guest tree uses passive spans. The shared tree uses buttons
// so viewers can inspect the owner of every gift.
function visibleToys(root, side, upper = false) {
  const box = root.getBoundingClientRect()
  const clip = root.parentElement.getBoundingClientRect()
  const candidates = []
  for (const element of root.querySelectorAll('.hanging[data-ornament]:not(.preview)')) {
    const r = element.getBoundingClientRect()
    const x = r.left + r.width / 2
    const y = r.bottom
    const high = r.top + r.height / 2 < box.top + box.height * 0.6
    if (!r.width || !r.height || high !== upper) continue
    if (r.left < clip.left || r.right > clip.right || r.top < clip.top || y > clip.bottom) continue
    if (element.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) === false)
      continue
    // A solid WebGL pendant may have no <img> at all. The hardware itself
    // remains a real target even while its print is still downloading.
    const solid = element.dataset.solid
    const image = solid ? null : element.querySelector('.bauble-glass, .bauble-face')
    if (!solid && !image?.naturalWidth) continue
    const across = (side === 'right' ? box.right - x : x - box.left) / box.width
    const height = (box.bottom - y) / box.height
    const framed = solid ? solid !== 'classic' : image.classList?.contains('bauble-glass')
    const glass = element.dataset.shape === 'round' ? 0.19 : framed ? 0.11 : 0
    const score = across + height * 1.4 - glass
    candidates.push({
      x,
      y,
      element,
      score,
      across,
      level: (r.top + r.height / 2 - box.top) / box.height,
    })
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
  const toy = visibleToys(root, side).find((point) => reachable(point) && exposed(root, point))
  return toy ? { x: toy.x, y: toy.y, element: toy.element } : null
}

// Work with the existing bulbs and their glow. Filter leaves their placement,
// evergreen opacity and the growth animation's scale channel untouched.
function lights(root) {
  return Array.from(root.querySelectorAll('.winter-bulb:not([data-covered])'), (node) => ({
    node,
    x: Number(node.dataset.x) / 100,
    y: Number(node.dataset.y) / 100,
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

export function touchToy(element, side, signal, point) {
  if (signal?.aborted || emitted.has(signal)) return
  const root = scene(element?.closest('.game'))
  if (!root || !root.contains(element) || !element.matches('.hanging[data-ornament]:not(.preview)'))
    return
  if (nextTouch.get(root) > performance.now()) return
  const rect = element.getBoundingClientRect()
  const box = root.getBoundingClientRect()
  const center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, element }
  if (!rect.width || !rect.height || !box.width || !box.height || !exposed(root, center)) return
  if (point) {
    const clip = root.parentElement.getBoundingClientRect()
    if (
      point.x < clip.left ||
      point.x > clip.right ||
      point.y < clip.top ||
      point.y > clip.bottom ||
      !exposed(root, { ...point, element }) ||
      element.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) === false
    )
      return
  }
  const x = (center.x - box.left) / box.width
  const y = (center.y - box.top) / box.height
  if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return
  const track = burst(signal, nextTouch, root)
  // A positive CSS rotation sends the bottom of a pendant to the left.
  track(nudge(element, side === 'right' ? 1.35 : -1.35))
  react(root, signal, 'paw', x, y, 0.76, 0xffc45b)
  const distance = (p) => Math.hypot((p.x - x) * 0.8, p.y - y)
  const nearby = lights(root)
    .filter((p) => distance(p) < 0.19)
    .sort((a, b) => distance(a) - distance(b))
  for (const p of nearby.slice(0, 5)) pulse(track, p.node, gold, 520, distance(p) * 1300)
  return true
}

export function treeCue(game, kind, side, signal, id) {
  if (signal?.aborted || emitted.has(signal)) return
  const root = scene(game)
  if (!root || !['wave', 'star', 'bells', 'frost', 'warm'].includes(kind)) return
  if (nextCue.get(root) > performance.now()) return
  const track = burst(signal, nextCue, root)
  const direction = side === 'right' ? -1 : 1
  let bulbs = lights(root)
  const accent = Object.hasOwn(accents, id) ? accents[id] : null
  if (accent) {
    const [effect, across, y, power, color] = accent
    const x = direction === 1 ? across : 1 - across
    react(root, signal, effect, x, y, power, color)
    // Keep the reflected light local. Full sweeps belong to the inspection
    // and star trail, where the light itself is the subject of the scene.
    if (id !== 'keeper-window' && id !== 'santa-star') {
      const distance = (p) => Math.hypot((p.x - x) * 0.8, p.y - y)
      bulbs = bulbs
        .filter((p) => distance(p) < 0.17 + power * 0.27)
        .sort((a, b) => distance(a) - distance(b))
        .slice(0, Math.round(4 + power * 12))
      const tint = effect === 'snow' ? ice : kind === 'wave' ? shine : gold
      for (const p of bulbs)
        pulse(track, p.node, tint, 510 + power * 340, distance(p) * 950, kind === 'bells')
      bulbs = []
    }
  }
  if (kind === 'bells' && (!accent || accent[0] === 'gust')) {
    let count = 0
    for (const toy of visibleToys(root, side, id === 'santa-bells')) {
      // Do not tug pendants on the opposite bank when the near one is bare.
      if (accent && Math.hypot((toy.across - accent[1]) * 0.8, toy.level - accent[2]) > 0.235) continue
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
