import { scenes } from './catalog.js'

// Only these flights stay entirely in the sky. Mail drops, the diving
// flamingo and the kitten reaching in front of the fir need both layers.
const sky = new Map([
  ['airmail-loop', 0.75],
  ['santa-bells', 0.55],
  ['santa-star', 0.5],
  ['flamingo-glide', 0.56],
])
// Conservative height in sprite widths, including leaps and props.
const path = new Map([
  ['cat-chase', 1.28],
  ['cat-ambush', 2.15],
  ['elf-juggle', 2.06],
  ['penguin-bells', 1.58],
  ['fox-hide', 1.51],
  ['keeper-hello', 1.6],
  ['keeper-window', 1.6],
  ['keeper-tea', 1.6],
  ['rabbit-hurdles', 2.2],
])
const wind = scenes.find((s) => s.actor === 'wind')

export function castSize(roll) {
  return roll < 0.7 ? 1 : roll < 0.97 ? 2 : 3
}

export function supportsCast(scene) {
  return sky.has(scene.id) || path.has(scene.id)
}

export function compatible(a, b) {
  return (
    (a.kind !== '3d' || b.kind !== '3d') &&
    ((sky.has(a.id) && path.has(b.id)) || (path.has(a.id) && sky.has(b.id)))
  )
}

export function companions(scene, count, random = Math.random) {
  if (count < 2) return []
  if (scene === wind) {
    const choices = scenes.filter((s) => path.has(s.id) && s.kind === '2d')
    const guest = choices[Math.floor(random() * choices.length)]
    return [guest, ...companions(guest, count - 1, random)]
  }
  const choices = scenes.filter((s) => compatible(scene, s))
  // Acts that cross between layers (e.g. the paw on the bauble) need
  // the field to themselves, even at the end of the shuffled deck.
  if (!choices.length) return []
  const guest = choices[Math.floor(random() * choices.length)]
  return count === 3 ? [guest, wind] : [guest]
}

export function fitCorridors(layout, scene, pair) {
  const { h, floor, size } = layout
  const gap = Math.min(12, h * 0.035)
  // Compute one horizon from the shared panorama, before an individual
  // visitor moves nearer to avoid the gramophone or dock. A full-size
  // double act is possible on most screens with a wide, mature tree.
  const base = layout.pathFloor
  const horn = layout.gramophone ?? layout.backHorn
  // Both acts know the fixed cabinet position. Split the sky using
  // the available depth there, not only the middle of the snowfield.
  const crossing = horn ? horn.bottom - layout.top - (horn.bottom - horn.top) * 0.13 : base
  // The sleigh passes below the tree tabs in the wide toolbar layout.
  const headroom = pair.keeper && layout.w > 2 * h ? 0.35 : pair.minimum
  const divide = Math.min(
    pair.sky * h,
    h * 0.43,
    Math.max(headroom * h, Math.min(base, crossing) - layout.pathSize * pair.reach - gap),
  )
  if (path.has(scene.id)) {
    // The flight clears the horn on either pass. A visitor routed below
    // the cabinet can also use the extra depth without shrinking twice.
    const limit = horn ? Math.min(divide, horn.top - layout.top) : divide
    layout.size = Math.min(size, Math.max(0, floor - limit - gap) / pair.reach)
  } else if (sky.has(scene.id)) {
    layout.h = Math.min(h, divide / sky.get(scene.id))
    layout.size = Math.min(size, layout.h * 0.255)
  }
}

export function corridors(cast) {
  const ground = cast.find((s) => path.has(s.id))
  const air = cast.find((s) => sky.has(s.id))
  if (air && ground)
    return {
      sky: sky.get(air.id),
      reach: path.get(ground.id),
      keeper: ground.actor === 'keeper',
      minimum: ground.actor === 'keeper' ? 0.28 : path.get(ground.id) > 1.7 ? 0.31 : 0.37,
    }
}
