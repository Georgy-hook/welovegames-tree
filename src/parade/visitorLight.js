import { fieldLight } from '../fieldLight.js'
import { clamp, ease } from './math.js'

// The rim points back toward the moon or sun, even when a guest tips
// upside down. Ignore small changes below a fraction of a rendered pixel.
export function rimLight(body, day) {
  const turn = Math.round(body.spin / 10)
  const pose = turn * 4 + (body.facing < 0 ? 2 : 0) + (day ? 1 : 0)
  if (body.rim === pose) return
  body.rim = pose
  const rad = (turn * Math.PI) / 18
  const x = -fieldLight(day).castX * 1.65
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  body.el.style.setProperty('--edge-x', ((x * c - 1.65 * s) * body.facing).toFixed(2) + 'px')
  body.el.style.setProperty('--edge-y', (-x * s - 1.65 * c).toFixed(2) + 'px')
}

// Keep the lamp on the painted paw. The blink and the passage behind
// the snowman both reverse the drawing, so soften the light at the cut.
export function foxLamp(id, { p, time }) {
  const power = 0.41 + 0.028 * Math.sin(time * 3.1)
  if (id === 'fox-star')
    return power * ease(Math.abs(p - 0.7525) / 0.025) + 0.21 * ease(1 - Math.abs(p - 0.49) / 0.09)
  if (id === 'fox-hide') return power * ease(Math.abs(p - 0.5) / 0.12)
  return power
}

// Use the original cel's alpha for a cheap, directional wash. The same
// transform as the visible track keeps the mask aligned at every scale.
// For pre-rendered 3D guests select exactly the current cell of the sheet.
export function shineSprite(body, lamp, torch = 0) {
  const target = body.track ?? body.el
  const energy = lamp ? Math.max(lamp.r, lamp.g, lamp.b) : 0
  body.illumination = energy
  const src = energy + torch >= 0.02 && (body.image?.src ?? body.el.src)
  if (!src || !body.opacity) {
    if (body.lit) target.removeAttribute('data-spill')
    body.lit = false
    return
  }
  const style = target.style
  if (!body.lit) target.setAttribute('data-spill', body.actor === 'fox' ? 'lantern' : '')
  body.lit = true
  if (body.litSource !== src) {
    style.setProperty('--spill-mask', 'url(' + JSON.stringify(src) + ')')
    body.litSource = src
  }
  if (body.sheet && body.litCell !== body.cell) {
    if (body.litCell == null) {
      style.setProperty('--spill-size', 'auto')
      style.setProperty('--spill-width', body.el.style.width)
      style.setProperty('--spill-height', body.el.style.height)
    }
    style.setProperty('--spill-cell', body.el.style.objectPosition)
    body.litCell = body.cell
  }
  // Keep the handheld light separate. Two opposing lamps must never
  // flip the gradient by 180 degrees as a visitor passes the post.
  if (body.actor === 'fox') {
    const power = Math.round(torch * 128)
    if (power !== body.litTorch) {
      style.setProperty('--lantern-power', power / 128)
      body.litTorch = power
    }
  }
  const angle = (Math.atan2(lamp?.side ?? 0, 0.54) * 180) / Math.PI
  const direction = Math.round(((angle - body.spin) * body.facing) / 4) * 4
  if (direction !== body.litAngle) {
    style.setProperty('--spill-angle', direction + 'deg')
    body.litAngle = direction
  }
  const r = Math.round(255 * clamp(lamp?.r ?? 0))
  const g = Math.round(255 * clamp(lamp?.g ?? 0))
  const b = Math.round(255 * clamp(lamp?.b ?? 0))
  const tint = (r << 16) | (g << 8) | b
  if (body.litTint !== tint) {
    style.setProperty('--spill-chroma', r + ' ' + g + ' ' + b)
    body.litTint = tint
  }
}
