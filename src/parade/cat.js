import { findToy, touchToy } from './treeEffects.js'
import { ease, mix, arc, clamp } from './math.js'

export const cat = { 'cat-paw': ['toy1'], 'cat-chase': ['toy1'], 'cat-ambush': ['snowball'] }
const pawX = 275 / 320 - 0.5
const pawY = 0.5 - 63 / 320
const feet = 140 / 320

function gallop(s, x, size, face = 1) {
  const phase = (s.time * 2.35) % 1
  const lift = 0.09 * Math.max(0, Math.cos((phase - 0.125) * Math.PI * 2))
  s.sprite('kitten', 'cat', Math.floor(phase * 4), x, s.floor - size * (feet + lift), size, 0, 1, face)
}

function swat(s) {
  const { p, floor, w, side, layer, game, local, sprite, prop } = s
  // Reacquire after a resize, then on takeoff and contact. The player
  // may have fed the tree or lost the target to a visitor in the meantime.
  const touch = !s.struck && p >= 0.52
  if (s.layout !== local || (!s.jumped && p >= 0.46) || touch) {
    s.layout = local
    s.jumped = p >= 0.46
    const toy = findToy(game, side)
    s.target = toy && { ...local(toy), element: toy.element }
  }
  const toy = s.target
  const point = toy || { x: Math.min(0.4 * w, s.stop + 0.73 * s.size), y: floor - s.size * 0.93 }
  const size = Math.max(s.size * 0.52, Math.min(s.size, (floor - point.y + 3) / (feet + pawY)))
  const targetX = point.x - size * pawX
  const rest = targetX - size * 0.18
  if (touch) {
    s.struck = true
    if (toy) {
      touchToy(toy.element, side)
      layer.dataset.touched = 'true'
    } else s.cue('bells', 0.52)
  }

  if (!toy) {
    const arrive = ease(p / 0.32),
      leave = clamp((p - 0.52) / 0.36)
    const drop = clamp((p - 0.52) / 0.14)
    const bounce = 0.4 * arc((p - 0.66) / 0.09) + 0.16 * arc((p - 0.75) / 0.065)
    const x = mix(-size * 0.2, point.x, arrive) + leave * (w + size - point.x)
    const y =
      mix(floor - 0.18 * size, point.y - 0.16 * size, arrive) + drop * drop * 0.91 * size - bounce * size
    prop('spare', 'toy1', x, y, 0.34 * size, 450 * arrive + leave * 620)
  }
  if (p < 0.29) return gallop(s, mix(-size, rest, 1 - (1 - p / 0.29) ** 1.55), size)
  if (p > 0.72) {
    const q = (p - 0.72) / 0.28
    return gallop(s, mix(rest, -size, q * q * 0.55 + 0.45 * q), size, -1)
  }

  const jump = arc((p - 0.462) / 0.116)
  const reach = jump * (floor - point.y - size * (feet + pawY) + 3)
  const pose =
    p < 0.31
      ? 4
      : p < 0.34
        ? 5
        : p < 0.393
          ? 6
          : p < 0.417
            ? 8
            : p < 0.437
              ? 9
              : p < 0.462
                ? 7
                : p < 0.49
                  ? 11
                  : p < 0.548
                    ? 10
                    : p < 0.576
                      ? 9
                      : p < 0.607
                        ? 7
                        : p < 0.68
                          ? 6
                          : 5
  const x = mix(rest, targetX, ease((p - 0.462) / 0.05) * ease((0.6 - p) / 0.06))
  sprite('kitten', 'cat', pose, x, floor - size * feet - reach, size)
}

export function playCat(s) {
  if (s.id === 'cat-paw') return swat(s)
  const { w, p, floor, size, prop, sprite } = s
  if (s.id === 'cat-chase') {
    const x = mix(-size * 1.72, w + size, p)
    const bounce = Math.abs(Math.sin(p * Math.PI * 7))
    prop(
      'ball',
      'toy1',
      x + size * (0.84 + 0.27 * Math.sin(16 * p)),
      floor - size * (0.19 + 0.57 * bounce),
      size * 0.4,
      810 * p,
    )
    gallop(s, x, size)
    s.cue('wave', 0.44)
    return
  }
  const x = mix(mix(-size, s.stop, ease(p / 0.25)), w + size, ease((p - 0.6) / 0.4))
  const bx =
    mix(w + size, s.stop + size * 0.23, clamp((p - 0.13) / 0.37)) -
    ease((p - 0.5) / 0.32) * (s.stop + size)
  prop(
    'snow',
    'snowball',
    bx,
    floor - size * (0.235 + arc((p - 0.5) / 0.3) * 0.74),
    size * 0.51,
    -800 * p,
  )
  if (p < 0.25 || p > 0.6) gallop(s, x, size)
  else {
    const leap = arc((p - 0.43) / 0.14)
    const frame = p < 0.28 ? 4 : p < 0.43 ? 7 : p < 0.496 ? 11 : p < 0.55 ? 0 : 7
    sprite('kitten', 'cat', frame, x, floor - size * (feet + 0.72 * leap), size, leap * 9)
  }
  s.cue('frost', 0.48)
}
