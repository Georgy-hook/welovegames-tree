// A row can move when someone connects, withdraws or sends a replacement.
// Never transfer consent to a different offer, even from the same player.
export function tradeSelection(groups, mode, id) {
  const match = groups[mode].find((row) => row.player.id === id)
  return { mode, id, offerId: match?.offer?.id }
}

export function resolveTrade(groups, selection) {
  const { mode, id, offerId } = selection
  const options = groups[mode]
  const index = options.findIndex(
    (row) => row.player.id === id && (!offerId || row.offer?.id === offerId),
  )
  return { options, index, row: options[index] }
}
