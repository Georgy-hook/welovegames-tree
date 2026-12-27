import {
  AUCTION_DURATION,
  AUCTION_LIMIT,
  AUCTION_MAX_PRICE,
  auctionPreview,
  auctionStatus,
} from '../shared/geneAuction.mjs'
import { GENE_VIAL_LIMIT } from '../shared/genes.mjs'

function notice(events, to, kind, amount) {
  const notices = (events.geneNotices ??= [])
  notices.push({ to, kind, amount })
}

// This module runs entirely inside the store's BEGIN IMMEDIATE transaction.
// The ten rows are also the escrow ledger: no timers, player scans or
// second copy of the active bids in memory.
export function createGeneAuction({ db, sql, check, now, makeVial, enabled }) {
  db.exec(`CREATE TABLE IF NOT EXISTS gene_auction (
    id TEXT PRIMARY KEY, seller TEXT NOT NULL UNIQUE, vial TEXT NOT NULL,
    expires INTEGER NOT NULL, price INTEGER NOT NULL CHECK(price BETWEEN 1 AND ${AUCTION_MAX_PRICE}),
    leader TEXT, bid INTEGER NOT NULL DEFAULT 0,
    CHECK((leader IS NULL AND bid=0) OR (leader IS NOT NULL AND leader<>seller AND bid>0 AND bid<price))
  )`)

  const deadline = () => sql('SELECT min(expires) AS at FROM gene_auction').get().at ?? Infinity
  function reserved(id, from) {
    return from === undefined
      ? sql('SELECT count(*) AS n FROM gene_auction WHERE leader=?').get(id).n
      : sql('SELECT count(*) AS n FROM gene_auction WHERE leader=? AND seller=?').get(id, from).n
  }
  function exposure(id) {
    return sql(`SELECT coalesce(sum(CASE WHEN seller=? THEN price ELSE bid END),0) AS coins
                FROM gene_auction WHERE seller=? OR leader=?`).get(id, id, id).coins
  }
  function view(time = now()) {
    if (!enabled) return []
    return sql(
      'SELECT vial,expires,price,bid,leader FROM gene_auction WHERE expires>? ORDER BY expires,rowid',
    )
      .all(time)
      .map(({ vial, ...terms }) => ({ ...JSON.parse(vial), ...terms }))
  }

  function close(lot, seller, buyer, amount) {
    if (buyer) {
      const inventory = (buyer.geneVials ??= [])
      check(inventory.length < GENE_VIAL_LIMIT, 'GENE_FULL')
      const { expires, price, bid, leader, ...vial } = lot
      inventory.push(vial)
      seller.coins += amount
    } else seller.syringes++
    sql('DELETE FROM gene_auction WHERE id=?').run(lot.id)
  }

  // Disabling the feature must release both sides of every reservation.
  // Several lots can share a winner or a seller, so use the same tx.edit.
  function settle({ time, events, edit }) {
    const due = sql('SELECT vial,leader,bid FROM gene_auction WHERE expires<=?').all(
      enabled ? time : Number.MAX_SAFE_INTEGER,
    )
    for (const { vial, leader, bid } of due) {
      const lot = JSON.parse(vial)
      const seller = edit(lot.from)
      const winner = leader ? edit(leader) : null
      check(seller && (!leader || winner))
      if (!enabled && winner) winner.coins += bid
      close(lot, seller, enabled ? winner : null, bid)
      if (enabled) {
        notice(events, lot.from, winner ? 'auctionSold' : 'auctionReturned', bid)
        if (winner) notice(events, leader, 'auctionWon', bid)
      }
      events.auction = true
    }
  }

  function act(p, a, { time, events, edit }) {
    check(enabled, 'AUCTION_DISABLED')
    check(typeof a.requestId === 'string' && a.requestId.length > 0)
    const lots = view(time)
    events.auction = true
    if (a.type === 'auctionList') {
      check(!lots.some((lot) => lot.from === p.id), 'AUCTION_OWN')
      check(lots.length < AUCTION_LIMIT, 'AUCTION_FULL')
      check(p.syringes > 0, 'SYRINGE')
      check(Number.isInteger(a.price) && a.price >= 1 && a.price <= AUCTION_MAX_PRICE, 'AUCTION_PRICE')
      check(a.preview === auctionPreview(p), 'AUCTION_STALE')
      const vial = makeVial(p, time)
      const expires = time + AUCTION_DURATION
      sql('INSERT INTO gene_auction(id,seller,vial,expires,price) VALUES(?,?,?,?,?)').run(
        vial.id,
        p.id,
        JSON.stringify(vial),
        expires,
        a.price,
      )
      p.syringes--
      events.deadline = Math.min(events.deadline ?? Infinity, expires)
      return { id: vial.id, price: a.price }
    }

    const lot = lots.find((entry) => entry.id === a.id)
    check(lot, 'AUCTION_STALE')
    if (a.type === 'auctionCancel') {
      check(lot.from === p.id, 'AUCTION_OWN')
      check(!lot.leader, 'AUCTION_BID')
      close(lot, p)
      return { id: lot.id }
    }
    const buy = a.type === 'auctionBuy'
    check(buy || a.type === 'auctionBid')
    check(a.previous === lot.bid && a.preview === auctionPreview(p, lot), 'AUCTION_STALE')
    const blocked = auctionStatus(p, lot, lots)
    check(!blocked, blocked)
    const leading = lot.leader === p.id
    check(buy || !leading, 'AUCTION_LEADER')
    check(
      Number.isInteger(a.price) &&
        (buy ? a.price === lot.price : a.price > lot.bid && a.price < lot.price),
      'AUCTION_PRICE',
    )
    const cost = a.price - (leading ? lot.bid : 0)
    check(p.coins >= cost, 'COINS')
    p.coins -= cost
    if (lot.leader && !leading) {
      edit(lot.leader).coins += lot.bid
      notice(events, lot.leader, 'auctionOutbid', lot.bid)
    }
    if (buy) {
      close(lot, edit(lot.from), p, lot.price)
      // The buyer already sees the result of the explicit buyout action.
      notice(events, lot.from, 'auctionSold', lot.price)
    } else sql('UPDATE gene_auction SET bid=?, leader=? WHERE id=?').run(a.price, p.id, lot.id)
    return { id: lot.id, price: a.price }
  }

  return { act, settle, deadline, view, reserved, exposure }
}
