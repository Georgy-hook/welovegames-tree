import { projection } from './cameraMath.js'
import { seatY, topperHeight } from './mounts.js'

const hold = 2060
const rest = 3200
export const visitHold = 6000

// The live guest and the stored comparison arrive independently. Never attach
// a late reading to another guest or count a decoration change as growth.
export function visitChanged(treeKey, height, visit) {
  return (
    !!treeKey &&
    treeKey !== 'my' &&
    treeKey !== 'world' &&
    visit?.id === treeKey &&
    Number.isSafeInteger(height) &&
    Number.isSafeInteger(visit.from) &&
    Number.isSafeInteger(visit.to) &&
    visit.from > 0 &&
    visit.to <= height &&
    (visit.to > visit.from || (visit.to === visit.from && visit.newIds?.size > 0))
  )
}

// Use the same upward 80 × 100 coordinates as the glass hit areas. Include
// the extra star and halo on new toys without reading layout for each one.
export function glassBounds(frame, mount, fresh) {
  const x = frame.left + frame.width * (0.5 + mount.x / 80)
  const y = frame.top + frame.height * (1 - (mount.y - mount.size / 2) / 100)
  const radius = ((mount.size * frame.height) / 100) * (fresh ? 0.68 : 0.56) + (fresh ? 5 : 2)
  return { left: x - radius, top: y - radius, right: x + radius, bottom: y + radius }
}

// Each private tap gets an immediate answer. Count a public rush in one
// reading, with a quiet interval in between, instead of re-firing the flash.
// Keep the skipped centimetres for the next total, not a delayed animation.
export function nextReading(previous, treeKey, height, now, ownHeight) {
  const reading = previous?.reading
  const last = previous?.height
  const state = { treeKey, height, ownHeight }
  if (previous?.treeKey !== treeKey || !(last > 0) || height < last) return state
  const shared = treeKey === 'world'
  // Profile and public height can come in either order. The player's own
  // feed may interrupt a rest but never invent a height or double a flash.
  const fed = shared && ownHeight > previous.ownHeight
  const caughtUp = fed && reading && height > reading.to
  if (height === last && !caughtUp) {
    if (!fed) return previous
    const justShown = reading?.to === height && now - reading.at < 650
    return { ...state, reading, pending: justShown ? 0 : now + 2500 }
  }
  const personal = fed || previous.pending > now
  if (shared && reading && now < reading.until + rest && (!personal || now - reading.at < 650)) {
    if (now >= reading.until) return { ...state, reading }
    return { ...state, reading: { ...reading, to: height } }
  }
  const continuing = reading && now - reading.at < 1020
  const from = shared ? (reading?.to ?? last) : continuing ? reading.from : last
  return { ...state, reading: { from, last, to: height, at: now, until: now + hold } }
}

// Work in the same CSS pixels as the HUD. A close-up can crop the top or
// move the trunk sideways, so neither the screen centre nor the animated
// tree's current bounding box is a reliable endpoint for this measurement.
export function guidePosition(frame, tree, reading, labels, keepClear) {
  const { left, top, width, height } = frame
  if (!labels.length || !(height > 0 && width > 0 && tree.height > 0)) return null
  const tip = (100 - seatY - topperHeight(tree.topper) / 2) / 100
  const x = tree.left + tree.width / 2
  const y = tree.top + tip * tree.height
  const edge = tree.detail ? 22 : 6
  const sky = top + (tree.top < top ? Math.max(12, height * 0.06) : 7)
  const prior = projection(width / height, reading.last, { landscape: tree.landscape })
  const delta = top + (prior.top + prior.size * tip) * height - y
  const shift = tree.detail || delta < 1 || delta > 54 ? 0 : delta
  const fits = (l, t, r, b) =>
    l >= left + edge &&
    r <= left + width - edge &&
    t >= sky &&
    b <= top + height - 8 &&
    !keepClear.some(
      (box) => l < box.right + 8 && r > box.left - 8 && t < box.bottom + 8 && b > box.top - 8,
    )
  const clearance = (bottom) => Math.max(23, tree.height * 0.106, (bottom - tree.top) * 0.44) + 7
  // A return visit should retain the two readings whenever possible, even
  // if a narrow screen requires moving the badge slightly past a tick.
  function nearby({ w, h, compact, mid, stacked }) {
    const aim = Math.max(sky, y - mid)
    const rows = new Set([aim, sky])
    for (const box of keepClear) {
      rows.add(box.bottom + 9)
      rows.add(box.top - h - 9)
    }
    const candidates = [...rows].filter((row) => row >= sky && Math.abs(row - aim) <= 96)
    candidates.sort((a, b) => Math.abs(a - aim) - Math.abs(b - aim))
    for (const row of candidates) {
      const offset = row + h < tree.top - 8 ? 0 : clearance(row + h) + w / 2
      for (const side of [1, -1]) {
        const px = x + side * offset - w / 2
        if (fits(px, row, px + w, row + h)) {
          return { x: px - left, y: row - top, side: 'near', compact, stacked, rise: 0 }
        }
      }
    }
    return null
  }
  for (const label of labels) {
    const { w, h, compact, mid, stacked } = label
    const row = Math.max(sky, y - mid)
    const slide = y - mid < sky ? 0 : shift
    // Allow space for the star, uppermost boughs, and an ornament hanging
    // on either of them. A trimmed close-up can need much more clearance.
    const inset = clearance(row + h)
    for (const sign of [1, -1]) {
      const px = x + sign * (inset + 13) - (sign === 1 ? 0 : w)
      const l = px - (sign === 1 ? 13 : 0)
      const r = l + w + 13
      if (!fits(l, row, r, row + h)) continue
      const rise = slide && fits(l, row, r, row + h + slide) ? slide : 0
      return { x: px - left, y: row - top, side: sign === 1 ? 'right' : 'left', compact, stacked, rise }
    }
    const above = tree.top - h - 9
    if (fits(x - w / 2, above, x + w / 2, above + h)) {
      const rise = slide && fits(x - w / 2, above, x + w / 2, above + h + slide) ? slide : 0
      return { x: x - w / 2 - left, y: above - top, side: 'above', compact, stacked, rise }
    }
    if (reading.visit && !compact) {
      const alternate = nearby(label)
      if (alternate) return alternate
    }
  }
  return nearby(labels.at(-1))
}
