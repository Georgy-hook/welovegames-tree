// Append only. The compact roster uses one bit per position.
export const figureIds = Object.freeze([
  'juice',
  'tabula',
  'welovegames',
  'bigrussianmum',
  'dmitry_bale',
  'lamb',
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
    if (pose) rows.push(index, pose.x, pose.y, pose.angle)
  }
  return rows
}

export function unpackFigurePoses(rows) {
  const poses = {}
  for (let i = 0; i < rows.length; i += 4) {
    const id = figureIds[rows[i]]
    if (id) poses[id] = { x: rows[i + 1], y: rows[i + 2], angle: rows[i + 3] }
  }
  return poses
}
