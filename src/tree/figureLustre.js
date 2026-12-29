import { pulseLight } from '../nightLight.js'
import { motionAllowed } from '../motion.js'

// Each piece borrows the alpha of its own 126 px shadow, whether the source
// was a field print or a fresh pose. No WebGL redraw or pixel read is needed.
const reflections = new WeakMap()

export function reflectPose(mask, canvas) {
  const reflection = reflections.get(canvas)
  if (!reflection || !mask.width || !mask.height) return
  const { width, height } = mask
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.globalCompositeOperation = 'copy'
  ctx.drawImage(mask, 0, 0)
  // Subtract the same silhouette a little further from the light at each
  // tap. The exposed lip stays bright, the body gets a much softer bounce,
  // and a hole in a handle or between fingers never catches stray light.
  ctx.globalCompositeOperation = 'destination-out'
  const dx = -reflection.side * height * 0.15
  const dy = height * (0.18 - Math.abs(reflection.side) * 0.09)
  ctx.globalAlpha = 0.42
  ctx.drawImage(mask, dx * 0.17, dy * 0.17)
  ctx.globalAlpha = 0.52
  ctx.drawImage(mask, dx * 0.48, dy * 0.48)
  ctx.globalAlpha = 0.57
  ctx.drawImage(mask, dx, dy)
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-in'
  ctx.fillStyle = reflection.tint
  ctx.fillRect(0, 0, width, height)
}

export function releaseLustre(canvas) {
  const reflection = reflections.get(canvas)
  if (!reflection) return
  reflection.animation?.cancel()
  reflections.delete(canvas)
  delete canvas.dataset.channel
}

// Screen blending adds most light in the shaded folds and preserves white
// glaze. Encode the energy into the tint so moving a piece within one pool
// never restarts its opacity animation.
export function lightCeramic(game, part, shade) {
  const { x, y, height } = part.previous
  const canvas = part.lustre
  const light = game.nightLight?.(x, y, height)
  if (!light) return releaseLustre(canvas)
  const { r, g, b, side, channel = 2 } = light
  const exposure = 1 - 0.23 * shade
  const encode = (value) => Math.round(255 * exposure * (1 - Math.exp(-2.8 * value)))
  const tint = 'rgb(' + encode(r) + ' ' + encode(g) + ' ' + encode(b) + ')'
  const direction = Math.round(side * 40) / 40
  let reflection = reflections.get(canvas)
  if (!reflection) {
    reflection = {}
    reflections.set(canvas, reflection)
  }
  if (reflection.tint !== tint || reflection.side !== direction) {
    reflection.tint = tint
    reflection.side = direction
    reflectPose(part.shadow.firstElementChild, canvas)
  }
  const moving = !!reflection.animation && reflection.animation.playState !== 'idle'
  if (reflection.channel === channel && (channel == null || moving === motionAllowed())) return
  reflection.animation?.cancel()
  reflection.channel = channel
  canvas.dataset.channel = channel ?? 'steady'
  // Nearby porches and the fixed street lamp do not follow the tree pulse.
  if (channel == null) {
    reflection.animation = null
    canvas.style.opacity = 0.65
    return
  }
  reflection.animation = pulseLight(canvas, channel, channel === 2 ? 0.39 : 0.26, 0.93)
}
