import { projectBranch } from './growth.js'
import { depthAt } from './support.js'

// Use the existing needle-only readback. A little tolerance bridges the
// transparent gaps inside a spray without reacting to the sky beside it.
export function hitsNeedles(surface, model, x, y) {
  if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return false
  if (surface?.pixels) {
    const u = Math.floor(x * surface.width)
    const v = Math.floor(y * surface.height)
    for (let j = -4; j <= 4; j++) {
      for (let i = -4; i <= 4; i++) {
        if (depthAt(surface, u + i, v + j)) return true
      }
    }
    return false
  }
  // The worker keeps its depth map off the main thread. The 2D fallback
  // has none. Test the projected boughs of this particular seed in both.
  const across = (x - 0.5) * 80
  const up = (1 - y) * 100
  return model.branches.some((branch) => {
    const tip = projectBranch(branch)
    const dx = (tip.x - 0.5) * 80
    const dy = (1 - tip.y) * 100 - branch.origin
    const height = up - branch.origin
    const dot = (across * dx + height * dy) / (dx * dx + dy * dy || 1)
    const t = Math.max(0, Math.min(1, dot))
    return (across - t * dx) ** 2 + (height - t * dy) ** 2 <= (branch.needles * 0.6) ** 2
  })
}

// The glass already travels between branch hooks in followMount. Bind the
// pointer target and any animated Twitch print to that exact pose instead of
// restarting two CSS layout transitions per button on every world update.
const tracking = new WeakMap()

// Keep the contact point in world units. The wind and pointer paths can
// read a moving glass without measuring or invalidating the DOM.
const physical = new WeakMap()

export function glassMount(node) {
  const seat = physical.get(node)
  if (seat) return seat
  // The flattened tree has no readback. Its glass still swings in the
  // same 80 x 100 space and percentages are independent of zoom.
  const size = parseFloat(node.style.width) * 0.8
  const x = parseFloat(node.style.left) * 0.8 - 40
  const y = 100 - parseFloat(node.style.top) + size / 2
  if (size > 0 && Number.isFinite(x + y)) return { x, y, z: 0, size }
}

export function setGlassMount(node, seat) {
  if (seat) physical.set(node, seat)
  else physical.delete(node)
}

export function hitPosition(node, target) {
  const pose = tracking.get(node)
  return pose ? { x: 0.5 + pose.x / 80, y: 1 - (pose.y - pose.size / 2) / 100 } : target
}

// Expand taps only into empty space. A stationary button has no tracking
// entry, so its native centre is the correct fallback even if the worker has
// already sent the destination of the next refit.
export function nearbyOrnament(buttons, targets, box, x, y, radius = 17) {
  let nearest,
    best = radius
  for (const [i, { id, point, home }] of targets.entries()) {
    const button = buttons[i]
    if (button?.dataset.ornament !== String(id)) continue
    const p = hitPosition(button, home?.point ?? point)
    const d = Math.hypot(box.left + box.width * p.x - x, box.top + box.height * p.y - y)
    if (d < best) {
      best = d
      nearest = id
    }
  }
  return nearest
}

export function resetHitPose(node) {
  if (!tracking.delete(node)) return
  node.style.removeProperty('translate')
  node.style.removeProperty('scale')
}

export function syncHitPose({ node, mount }, pose) {
  if (pose === mount) return resetHitPose(node)
  // Mounts use upward world Y at the hook. Buttons are centred on the
  // belly, with downward Y. Percentages follow zoom without reading layout.
  const x = (pose.x - mount.x) / mount.size
  const y = (mount.y - pose.y + (pose.size - mount.size) / 2) / mount.size
  const scale = pose.size / mount.size
  if (!x && !y && scale === 1) return resetHitPose(node)
  tracking.set(node, pose)
  node.style.translate = 100 * x - 50 + '% ' + (100 * y - 50) + '%'
  node.style.scale = scale === 1 ? '' : String(scale)
}
