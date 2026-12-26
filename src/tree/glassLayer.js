import { resetHitPose, syncHitPose, setGlassMount } from './hitPose.js'
import { isPaintUrl } from '../../shared/paint.mjs'
import { decalFrame } from './decal.js'
import { seatY } from './mounts.js'

const fittedPaint = new WeakSet()
function restoreAngle(node) {
  // While GL owns the face there is no inherited CSS transform to update.
  // Restore its last angle in the same task as the fallback becomes visible.
  if (node.dataset.projected != null && node.dataset.turn != null)
    node.style.setProperty('--glass-yaw', node.dataset.turn + 'deg')
}

function project(node, visible) {
  if (!visible) restoreAngle(node)
  node.toggleAttribute('data-projected', visible)
}
function clear(node) {
  if (!node) return
  setGlassMount(node, null)
  resetHitPose(node)
  node.removeAttribute('data-solid')
  fittedPaint.delete(node)
  restoreAngle(node)
  node.removeAttribute('data-projected')
  node.style.removeProperty('--print-size')
  node.style.removeProperty('--print-y')
}

function show(node, shape) {
  const wrap = node.firstElementChild
  const painted = wrap?.hasAttribute?.('data-painted') || isPaintUrl(wrap?.dataset?.src)
  // Hover and drag reuse a preview button across successive designs.
  if (node.dataset.solid === shape && fittedPaint.has(node) === painted) return
  if (painted) fittedPaint.add(node)
  else fittedPaint.delete(node)
  const print = decalFrame(shape, painted)
  node.dataset.solid = shape
  node.style.setProperty('--print-size', print.size * 100 + '%')
  node.style.setProperty('--print-y', -print.y * 100 + '%')
}

// The native buttons remain the authority for focus, hits and animated emotes.
// In the normal view these are direct calls. For an offscreen canvas only the
// changes made by a completed frame cross the thread boundary.
export function glassLayer(root) {
  return {
    clear,
    show,
    nodes: () =>
      new Map(
        Array.from(root.querySelectorAll('[data-ornament]'), (node) => [node.dataset.ornament, node]),
      ),
    star: () => root.querySelector('.winter-star'),
    top(button, name) {
      if (button && name) {
        if (button.dataset.solid !== name) button.dataset.solid = name
      } else clear(button)
    },
    project,
    position(toy, pose) {
      setGlassMount(toy.node, pose)
      syncHitPose(toy, pose)
    },
    depth(node, pose, z) {
      setGlassMount(node, z === pose.z ? pose : { ...pose, z })
    },
    cover(test) {
      for (const bulb of root.querySelectorAll('.winter-bulb'))
        bulb.toggleAttribute('data-covered', test(Number(bulb.dataset.x), Number(bulb.dataset.y)))
    },
    reset() {
      for (const bulb of root.querySelectorAll('.winter-bulb[data-covered]'))
        bulb.removeAttribute('data-covered')
    },
  }
}

// The tree spans 100 vertical units. Check only the ornaments touching
// the bulb's horizontal band, retaining the exact circular boundary.
const band = (y) => Math.max(0, Math.min(9, Math.floor(y / 10)))
function lightBands(toys) {
  const rows = Array.from({ length: 10 }, () => [])
  for (const { mount } of toys.values()) {
    const y = mount.y - 0.58 * mount.size
    const radius = 0.47 * Math.abs(mount.size)
    const circle = { x: mount.x, y, r2: radius ** 2 }
    const last = band(y + radius)
    for (let i = band(y - radius); i <= last; i++) rows[i].push(circle)
  }
  return rows
}

export function coverLights(layer, toys, star) {
  let rows
  layer.cover((u, v) => {
    const x = u * 0.8 - 40
    const y = 100 - v
    if (star && y > seatY - 1 && Math.abs(x) < 2) return true
    rows ??= lightBands(toys)
    return !!rows[band(y)]?.some((m) => (m.x - x) ** 2 + (m.y - y) ** 2 < m.r2)
  })
}

// The worker keeps stable handles for the life of each ornament. The common
// tree has one non-interactive crest. Neither DOM elements nor events cross.
export function recordGlass(send, height) {
  const markers = new Map()
  const changed = new Set()
  const offsets = new Map()
  let cover,
    top,
    bulbs = []
  const crest = {}
  function clear(marker) {
    if (!marker) return
    if (marker === crest) {
      top = null
      return
    }
    marker.shape = null
    marker.print = false
    marker.anchor = marker.sent = null
    changed.add(marker)
    offsets.delete(marker)
  }
  return {
    clear,
    star: () => crest,
    top(_, name) {
      top = name ?? null
    },
    nodes(config) {
      const current = new Map()
      for (const { id } of config.items) {
        const key = String(id)
        let marker = markers.get(key)
        if (!marker) markers.set(key, (marker = { key }))
        current.set(key, marker)
      }
      for (const key of markers.keys()) if (!current.has(key)) markers.delete(key)
      return current
    },
    show(marker, shape) {
      if (marker.shape === shape) return
      marker.shape = shape
      changed.add(marker)
    },
    project(marker, print) {
      if (marker.print === print) return
      marker.print = print
      changed.add(marker)
    },
    position({ node, mount }, pose) {
      // Projected prints move entirely on the GPU. Don't invalidate styles
      // for 150 invisible hit targets on every subpixel step. A native
      // face or final alignment still follows the exact mount.
      const moving = pose !== mount
      if (moving && node.print && node.anchor === mount && node.sent) {
        const d =
          Math.max(Math.abs(node.sent.x - pose.x), Math.abs(node.sent.y - pose.y)) +
          Math.abs(node.sent.size - pose.size)
        if (d * height() < 45) return
      }
      // The first solid frame can arrive after React already moved the
      // button to another branch. Include that initial absolute pose too.
      const aligned =
        node.sent?.x === pose.x &&
        node.sent?.y === pose.y &&
        node.sent?.size === pose.size &&
        node.sent?.z === pose.z
      if (!aligned && (moving || node.moving || node.anchor !== mount)) {
        offsets.set(node, [node.key, pose.x, pose.y, pose.size, pose.z])
      }
      node.sent = pose
      node.anchor = mount
      node.moving = moving
    },
    lights(next) {
      bulbs = next
    },
    cover(test) {
      cover = bulbs.map(({ x, y }) => test(x, y))
    },
    present() {
      if (!changed.size && !offsets.size && !cover && top === undefined) return
      send({
        type: 'glass',
        labels: Array.from(changed, ({ key, shape, print }) => [key, shape, print]),
        poses: [...offsets.values()],
        top,
        cover,
      })
      changed.clear()
      offsets.clear()
      cover = top = undefined
    },
    reset() {
      markers.clear()
      changed.clear()
      offsets.clear()
    },
  }
}

function alignFlat(node, mount) {
  const point = mount.flat
  if (!point) return resetHitPose(node)
  const size = mount.diameter * 0.8 * (point.scale ?? 1)
  syncHitPose(
    { node, mount },
    {
      x: (point.x - 0.5) * 80,
      y: (1 - point.y) * 100 + size / 2,
      size,
    },
  )
}

export function receiveGlass(root) {
  const layer = glassLayer(root)
  let buttons = new Map()
  const anchors = new WeakMap()
  return {
    collect({ items, diameter }) {
      buttons = layer.nodes()
      for (const { id, point, home } of items) {
        const node = buttons.get(String(id))
        if (!node) continue
        const start = home?.point ?? point
        const size = (home?.diameter ?? diameter) * 0.8 * (start.scale ?? 1)
        const x = (start.x - 0.5) * 80
        const y = (1 - start.y) * 100 + size / 2
        let mount = anchors.get(node)
        if (!mount) {
          mount = { x, y, size, pose: null }
          anchors.set(node, mount)
        }
        // While a mesh is unavailable the native face still follows the
        // latest hook, even when its layout box stays at the original one.
        mount.flat = home && (home.point !== point || home.diameter !== diameter) ? point : null
        mount.diameter = diameter
        const moved = mount.x !== x || mount.y !== y || mount.size !== size
        mount.x = x
        mount.y = y
        mount.size = size
        if (!mount.pose) alignFlat(node, mount)
        // When React moves the box, keep a solid face at the last drawn pose.
        else if (moved) syncHitPose({ node, mount }, mount.pose)
      }
    },
    apply({ labels, poses, top, cover }) {
      if (top !== undefined) layer.top(layer.star(), top)
      for (const [id, shape, print] of labels) {
        const node = buttons.get(id)
        if (!node) continue
        if (!shape) {
          const mount = anchors.get(node)
          layer.clear(node)
          if (mount) {
            mount.pose = null
            alignFlat(node, mount)
          }
        } else {
          layer.show(node, shape)
          layer.project(node, !!print)
        }
      }
      // Absolute coordinates remain meaningful even if React has committed a
      // more recent target than the one the worker was drawing towards.
      for (const [id, x, y, size, z = 0] of poses) {
        const node = buttons.get(id)
        const mount = anchors.get(node)
        if (!mount || !node.dataset.solid) continue
        mount.pose = { x, y, size, z }
        layer.position({ node, mount }, mount.pose)
      }
      if (cover) {
        let i = 0
        for (const bulb of root.querySelectorAll('.winter-bulb'))
          bulb.toggleAttribute('data-covered', !!cover[i++])
      }
    },
    clear() {
      for (const node of buttons.values()) {
        anchors.delete(node)
        layer.clear(node)
      }
      buttons.clear()
      layer.clear(layer.star())
      layer.reset()
    },
  }
}
