import { ease, mix } from './math.js'

// These routes play on both sides. The penguin's overtake and the big
// jump, in contrast, take place on the side opposite the entrance.
const crossings = new Set([
  'rabbit-hurdles',
  'penguin-bells',
  'cat-chase',
  'fox-lantern',
  'flamingo-glide',
  'flamingo-santa',
  'santa-bells',
  'santa-star',
])
// The camera pivots the fir and the village at different depths. Walk in
// village pixels, even when the object of a gesture is on the nearer fir.
// Mirror only after undoing the shared transform of the snow and actors.
export function onPath({ x, y }, field, w, top, side) {
  if (field) {
    x = (x - field.x) / field.scale
    y = (y - field.y) / field.scale
  }
  return { x: side === 'right' ? w - x : x, y: y - top }
}

export function dockEntrance(id, side, { w, stop, size }, left) {
  if (w - stop + size * 0.88 <= left || crossings.has(id)) return side
  return id === 'penguin-avalanche' || id === 'penguin-race' ? 'right' : 'left'
}

// The path is part of the village panorama, painted at 1672×941. Below
// 2:3 the HUD uses a separate 628×941 crop with an unobstructed snowfield.
// Match background-size: cover on the full game, even with a pinned chat.
export function clearing({ width, height, w, h, top, treeWidth, rail, portrait }) {
  const scale = Math.max(width / (portrait ? 628 : 1672), height / 941)
  const snow = height / 2 + ((portrait ? 607 : 675) - 941 / 2) * scale - top
  const floor = Math.max(h * 0.6, Math.min(h * 0.92, snow))
  // Keep the main beat between the controls / nearest bush and the
  // lower boughs. Reserve room on *both* banks for two-way races.
  const bush = portrait ? 0 : width / 2 - (836 - 164) * scale
  const edge = Math.max(bush, rail, 0)
  // On tablets and in stream mode the rail is beside the actors, unlike
  // a phone's top toolbar. Budget for an actor plus its prop, not just
  // the centre of one sprite. Planes have the entire width of the sky.
  const branches = w * 0.5 - treeWidth * (rail ? 0.365 : 0.325)
  const airSize = Math.min(142, h * 0.255, w * 0.205)
  const room = Math.max(40, (branches - edge) * 0.745)
  const size = Math.min(airSize, room)
  let stop = Math.max(w * 0.1, Math.min(w * 0.3, mix(edge, branches, 0.52)))
  // The path below the gramophone reaches the longer bough at x=354.
  // Aim just inside the lamp (x=439) and follow the growing fir back
  // smoothly. Switching sides of the lamp hides the act behind that bough.
  if (!portrait) {
    const lamp = width / 2 - (836 - 439) * scale
    const inner = Math.min(w * 0.34, branches - size * 0.64)
    stop = Math.max(stop, Math.min(inner, lamp + size * 0.61))
  }
  // The fences recede into the village. From the sides the path bends
  // towards the viewer before passing behind the foreground bushes.
  const bend = Math.max(0, snow - floor + 36 * scale)
  // The left bough ends at x=354. Below y=820 the snow shows through
  // again, so a lane swung forward around the horn can reveal detached
  // boots. Ignore this boundary when the crop hides the entire bush.
  const bankLimit =
    !portrait && width / 2 > (836 - 354) * scale ? height / 2 + (820 - 941 / 2) * scale - top : Infinity
  function slope(x) {
    if (portrait) return 0
    const distance = Math.min(x, width - x)
    const within = 836 + (distance - width / 2) / scale
    return bend * ease((326 - within) / 287)
  }
  return {
    floor,
    stop,
    size: Math.min(size, stop * 1.5),
    airSize: Math.min(airSize, stop * 1.5),
    slope,
    bankLimit,
  }
}
