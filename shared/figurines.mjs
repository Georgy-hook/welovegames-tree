export const gnomeIds = Object.freeze([
  'gnome',
  'gnome2',
  'gnome3',
  'gnome4',
  'gnome5',
  'gnome6',
  'gnome7',
  'gnome8',
])
export const gnomeColors = Object.freeze([
  'red',
  'amber',
  'lemon',
  'pine',
  'aqua',
  'blue',
  'violet',
  'rose',
])

export const isGnome = (id) => gnomeIds.includes(id)
export const figureType = (id) => (isGnome(id) ? 'gnome' : id)
export function gnomeColor(id, colors) {
  if (!isGnome(id)) return 'red'
  const color = colors?.[id]
  return gnomeColors.includes(color) ? color : 'red'
}

// Three bits per slot, in permanent palette order. Red is implicit. This
// keeps all eight hats in one optional 24-bit number on joins and visits.
export function packGnomeColors(colors) {
  let bits = 0
  for (let i = 0; i < gnomeIds.length; i++) {
    const index = gnomeColors.indexOf(colors[gnomeIds[i]])
    if (index > 0) bits |= index << (i * 3)
  }
  return bits
}

export function unpackGnomeColors(bits) {
  const colors = {}
  for (const [i, id] of gnomeIds.entries()) {
    const index = (bits >>> (i * 3)) & 7
    if (index) colors[id] = gnomeColors[index]
  }
  return colors
}

// Append only. The compact roster uses one bit per position.
export const figureIds = Object.freeze([
  'juice',
  'tabula',
  'welovegames',
  'bigrussianmum',
  'dmitry_bale',
  'lamb',
  'frog',
  ...gnomeIds,
])

export function figureMask(ids) {
  let mask = 0
  for (let i = 0; i < figureIds.length; i++) {
    if (ids.includes(figureIds[i])) mask |= 1 << i
  }
  return mask
}

// Use the same order for packed rosters and postcards, independent of move order.
export function packFigurePoses(poses) {
  const rows = []
  for (const [index, id] of figureIds.entries()) {
    const pose = poses[id]
    // Keep the four-column wire format. A pair of nulls denotes an automatic seat.
    if (pose) rows.push(index, pose.x ?? null, pose.y ?? null, pose.angle)
  }
  return rows
}

export function unpackFigurePoses(rows) {
  const poses = {}
  for (let i = 0; i < rows.length; i += 4) {
    const id = figureIds[rows[i]]
    const x = rows[i + 1]
    const y = rows[i + 2]
    const angle = rows[i + 3]
    if (id) poses[id] = x === null && y === null ? { angle } : { x, y, angle }
  }
  return poses
}
