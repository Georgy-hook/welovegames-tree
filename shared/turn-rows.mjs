// Copies on the world tree are immutable and append-only. Personal toys
// can move between bags, so those always travel with their original ID.
export const turnRowsVersion = 1

export function packTurns(rows, positions) {
  return rows.map((row) => {
    const index = positions.get(row[0])
    // A turn may beat the world broadcast announcing a new ornament.
    return index === undefined ? row : index * 360 + row[1]
  })
}

export function readTurn(row, items) {
  if (Array.isArray(row)) return row
  if (!Number.isSafeInteger(row) || row < 0) return null
  const id = items?.[Math.floor(row / 360)]?.id
  return id ? [id, row % 360] : null
}
