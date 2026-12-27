import { donorTraits, graftPreview, graftStatus, GENE_VIAL_LIMIT } from './genes.mjs'

export const AUCTION_LIMIT = 10
export const AUCTION_ALERT_LIMIT = 20
export const AUCTION_MAX_PRICE = 9999
export const AUCTION_DURATION = 15 * 60 * 1000

// A listing locks only the seller's heritable traits. A buyer also confirms
// the exact lot, current bid, buyout and the result on their own tree.
export function auctionPreview(me, lot) {
  if (!lot) return JSON.stringify(donorTraits(me))
  return JSON.stringify([lot.id, lot.price, lot.bid, graftPreview(me, lot, 'all')])
}

export function auctionStatus(me, lot, lots) {
  if (lot.from === me.id) return 'AUCTION_OWN'
  const vials = me.geneVials ?? []
  if (vials.some((v) => v.from === lot.from)) return 'GENE_DUPLICATE'
  // The leader already reserved one slot on this lot, including when
  // paying only the remaining balance to buy it out.
  let occupied = vials.length
  for (const other of lots) if (other.id !== lot.id && other.leader === me.id) occupied++
  if (occupied >= GENE_VIAL_LIMIT) return 'GENE_FULL'
  return graftStatus(me, lot, 'all')
}
