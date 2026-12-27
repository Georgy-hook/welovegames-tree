// Rows are newest first. Several lots can close on the same server tick.
// Pin an actionable card until it leaves, even when a fresher batch arrives.
export function nextBanner(previous, owner, rows, dismissId) {
  if (!owner || !rows?.length) return null
  const cursor = previous?.owner === owner ? previous : null
  if (
    cursor?.active &&
    cursor.active !== dismissId &&
    rows.some((row) => row.id === cursor.active && !row.read)
  )
    return cursor
  if (cursor?.head === rows[0].id && !cursor.active) return cursor
  let active = null
  for (const row of rows) {
    if (row.id === cursor?.head) break
    if (!row.read) {
      active = row.id
      break
    }
  }
  return { owner, head: rows[0].id, active }
}

// A bid can only increase. Keep a stale order book from claiming a player
// is still winning, without invalidating a later, higher bid on the same lot.
export function lotChange(lot, alerts) {
  const last = alerts?.find((row) => row.lotId === lot.id)
  if (last?.closed) return 'closed'
  if (last?.kind === 'auctionOutbid' && last.amount >= lot.bid) return 'outbid'
}

export function auctionTarget({ kind, lotId, id }, enabled = true) {
  if (kind === 'auctionOutbid' && enabled) return ['social', { tab: 'auction', lotId, alertId: id }]
  const target = { tab: 'genes', alertId: id, alertKind: kind }
  if (kind === 'auctionWon') target.vialId = lotId
  return ['bag', target]
}
