import { size } from '../../shared/snake.mjs'
import { delta, steps } from './snakePath.js'

const gulp = 85
const snout = 0.44
const wrap = (v) => v - Math.floor(v / size) * size
const mirror = (v) => (v < 0.6 ? size : v > size - 0.6 ? -size : 0)

// While the move is still a prediction, only ease the existing snack in
// front of the snout. The actual swallow starts with the same pose.
export function approachSnack(node, phase, [head, neck]) {
  const pull = phase * phase
  const push = snout * pull * 100
  node.style.transform =
    'translate(' +
    push * (head.x - neck.x) +
    '%, ' +
    push * (head.y - neck.y) +
    '%) scale(' +
    (1 - 0.42 * pull) +
    ')'
}

// Follow the samples actually painted, including corner corrections. Measuring
// from the neck (not a fraction of the current length) keeps a leaf pickup
// from pulling the swallowed face backwards when it trims the tail.
export function swallowPose(bite, elapsed, samples, shiftX, shiftY) {
  const intake = elapsed < gulp
  const progress = Math.max(0, (elapsed - gulp) / (bite.duration - gulp))
  const index = progress * bite.last
  const last = Math.min(samples.length - 1, bite.last)
  if (index >= last) return
  const i = Math.floor(index)
  const a = samples[i]
  const b = samples[i + 1]
  const mouth = Math.max(0, 1 - elapsed / gulp)
  const offset = intake ? 0.26 + (snout - 0.26) * mouth : 0
  const x = a.x + (index - i) * delta(a.x, b.x) + offset * bite.dx
  const y = a.y + (index - i) * delta(a.y, b.y) + offset * bite.dy
  const throat = Math.min(1, index / (steps * 0.85))
  const tip = Math.min(1, (last - index) / (steps * 0.9))
  // The straight-path fast path translates the whole carriage. Wrap in
  // viewport coordinates, then undo that translation exactly once.
  const cx = wrap(x + 0.5 + shiftX)
  const cy = wrap(y + 0.5 + shiftY)
  return {
    x: cx - shiftX,
    y: cy - shiftY,
    wx: mirror(cx),
    wy: mirror(cy),
    index,
    intake,
    scale: intake ? 0.26 + mouth * 0.32 : (0.32 + throat * 0.34) * (0.5 + tip * 0.5),
    opacity: intake ? Math.min(1, mouth * 2) : 0.92 * throat * tip,
  }
}

// Touch just the links under the wave. Scale their existing art so neither
// the centres nor the server hitboxes move. Include split sprites at seams.
export function swell(parts, index, previous) {
  const radius = steps * 0.94
  const start = Math.max(1, Math.ceil(Math.min(index ?? previous, previous) - radius))
  const end = Math.min(parts.length - 1, Math.floor(Math.max(index ?? previous, previous) + radius))
  for (let i = start; i <= end; i++) {
    const weight = index == null ? 0 : Math.max(0, 1 - ((i - index) / radius) ** 2) ** 2
    const tail = parts[i].part === 'tail'
    const width = (tail ? 0.21 : 0.58) * weight
    const scale = width ? 'scale(' + (1 + width) + ',' + (1 + width * 0.45) + ')' : ''
    for (const { node } of parts[i].nodes) node.firstElementChild.style.transform = scale
  }
}

export function carryFace(layer, pose) {
  const { x, y, wx, wy, scale, opacity, intake } = pose
  // Duck beneath the head while passing through the scarf. The face stays
  // upright, just like the uncollected emote.
  layer.style.zIndex = intake ? 65 : 63
  layer.style.opacity = opacity
  for (let i = 0; i < layer.children.length; i++) {
    const copy = layer.children[i]
    const hidden = !!((i & 1 && !wx) || (i & 2 && !wy))
    if (copy.hidden !== hidden) copy.hidden = hidden
    if (hidden) continue
    const tx = (x + (i & 1 ? wx : 0)) * 100
    const ty = (y + (i & 2 ? wy : 0)) * 100
    copy.style.transform = 'translate(' + tx + '%, ' + ty + '%) scale(' + scale + ')'
  }
}
