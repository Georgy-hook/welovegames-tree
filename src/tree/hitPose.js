// The glass already travels between branch hooks in followMount. Bind the
// pointer target and any animated Twitch print to that exact pose instead of
// restarting two CSS layout transitions per button on every world update.
const tracking = new WeakMap()

export function hitPosition(node, target) {
  const pose = tracking.get(node)
  return pose ? { x: 0.5 + pose.x / 80, y: 1 - (pose.y - pose.size / 2) / 100 } : target
}

// Expand taps only into empty space. A stationary button has no tracking
// entry, so its native centre is the correct fallback even if the worker has
// already sent the destination of the next refit.
export function nearbyOrnament(buttons, targets, box, x, y) {
  let nearest,
    best = 17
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
