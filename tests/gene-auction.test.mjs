import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createStore } from '../server/store.mjs'
import { donorTraits, GENE_VIAL_LIMIT, graftPreview } from '../shared/genes.mjs'
import {
  AUCTION_ALERT_LIMIT,
  AUCTION_DURATION,
  AUCTION_LIMIT,
  AUCTION_MAX_PRICE,
  auctionPreview,
  auctionStatus,
} from '../shared/geneAuction.mjs'

function market(t, disk = false) {
  let time = 1700000000000
  let seq = 0
  let path = ':memory:'
  let dir
  if (disk) {
    const work = fileURLToPath(new URL('../work/', import.meta.url))
    mkdirSync(work, { recursive: true })
    dir = mkdtempSync(join(work, 'gene-auction-'))
    path = join(dir, 'test.sqlite')
  }
  const open = (geneAuction = true) =>
    createStore(path, [], undefined, () => time, undefined, { geneAuction })
  let store = open()
  t.after(() => {
    store.close()
    if (!dir) return
    for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(path + suffix, { force: true })
    rmdirSync(dir)
  })
  const player = () => store.login().result.id
  function donor() {
    const id = player()
    store.act(id, { type: 'buy', key: 'syringe' })
    return id
  }
  function list(id, price = 90) {
    const action = {
      type: 'auctionList',
      price,
      preview: auctionPreview(store.me(id)),
      requestId: 'list' + seq++,
    }
    const result = store.act(id, action)
    assert.equal(result.auction, true)
    assert.equal(result.public, false)
    const lot = store.auction().find((lot) => lot.from === id)
    assert.equal(lot.id, result.result.id)
    assert.equal(lot.expires, time + AUCTION_DURATION)
    return { lot, action }
  }
  function offer(id, lot, price) {
    return {
      type: price == null ? 'auctionBuy' : 'auctionBid',
      price: price ?? lot.price,
      id: lot.id,
      previous: lot.bid,
      preview: auctionPreview(store.me(id), lot),
      requestId: 'offer' + seq++,
    }
  }
  return {
    get store() {
      return store
    },
    player,
    donor,
    list,
    offer,
    advance(delta) {
      time += delta
    },
    restart(enabled) {
      store.close()
      store = open(enabled)
    },
    open,
  }
}

test('A bid is escrowed once; only a fresh confirmation can outbid or buy', (t) => {
  const { store, donor, player, list, offer } = market(t)
  const seller = donor(),
    first = player(),
    second = player()
  const { lot, action } = list(seller)
  const bid = offer(first, lot, 25)
  const buy = offer(second, lot)
  assert.equal(store.act(seller, action).auction, undefined)
  assert.throws(() => store.act(seller, offer(seller, lot, 1)), /AUCTION_OWN/)
  assert.equal(store.act(first, bid).geneNotices, undefined)
  assert.equal(store.act(first, bid).auction, undefined)
  assert.equal(store.me(first).coins, 125)
  assert.throws(() => store.act(first, { ...bid, price: 30 }), /INVALID/)
  assert.throws(() => store.act(second, buy), /AUCTION_STALE/)
  assert.throws(
    () => store.act(seller, { type: 'auctionCancel', id: lot.id, requestId: 'cancel' }),
    /AUCTION_BID/,
  )
  const [active] = store.auction()
  assert.equal(active.leader, first)
  assert.throws(() => store.act(first, offer(first, active, 30)), /AUCTION_LEADER/)
  assert.throws(() => store.act(second, offer(second, active, 25)), /AUCTION_PRICE/)
  const bumped = store.act(second, offer(second, active, 80))
  assert.deepEqual(bumped.ids, new Set([first, second]))
  assert.deepEqual(bumped.geneNotices, [{ to: first, kind: 'auctionOutbid', amount: 25 }])
  assert.equal(store.me(first).coins, 150)
  const [outbid] = store.me(first, bumped).auctionAlerts
  assert.ok(outbid.id)
  assert.deepEqual(outbid, {
    id: outbid.id,
    lotId: lot.id,
    kind: 'auctionOutbid',
    amount: 25,
    at: lot.createdAt,
    expires: lot.expires,
    name: lot.name,
    closed: false,
    read: false,
  })
  assert.equal(store.me(second).coins, 70)
  const confirmed = offer(second, store.auction()[0])
  assert.throws(() => store.act(second, { ...confirmed, price: 1 }), /AUCTION_PRICE/)
  const sold = store.act(second, confirmed)
  assert.deepEqual(sold.ids, new Set([seller, second]))
  assert.deepEqual(sold.geneNotices, [{ to: seller, kind: 'auctionSold', amount: 90 }])
  const replay = store.act(second, confirmed)
  assert.equal(replay.auction, undefined)
  assert.equal(replay.geneNotices, undefined)
  assert.equal(store.me(second).auctionAlerts, undefined)
  const alerts = store.me(seller).auctionAlerts
  assert.equal(alerts.length, 1)
  assert.deepEqual(alerts[0], {
    ...outbid,
    id: alerts[0].id,
    kind: 'auctionSold',
    amount: 90,
    closed: true,
    name: store.me(second).name,
  })
  assert.equal(store.me(second).coins, 60)
  assert.equal(store.me(seller).coins, 165)
  assert.equal(store.me(second).grafts, 0)
  assert.equal(store.me(second).geneVials.length, 1)
  assert.deepEqual(store.auction(), [])
  assert.throws(() => store.act(first, offer(first, active)), /AUCTION_STALE/)
})

test('Ten slots, one lot per seller, valid prices and cancellation before bids only', (t) => {
  const { store, donor, list, offer, player } = market(t)
  const id = donor()
  const action = { type: 'auctionList', price: 1, preview: auctionPreview(store.me(id)) }
  assert.throws(() => store.act(id, action), /INVALID/)
  for (const price of [0, 1.1, '2', -1, AUCTION_MAX_PRICE + 1])
    assert.throws(() => store.act(id, { ...action, price, requestId: 'bad' }), /AUCTION_PRICE/)
  assert.throws(
    () => store.act(id, { ...action, preview: 'wrong', requestId: 'stale' }),
    /AUCTION_STALE/,
  )
  const { lot } = list(id, 1)
  assert.throws(() => list(id), /AUCTION_OWN/)
  for (let i = 1; i < AUCTION_LIMIT; i++) list(donor(), AUCTION_MAX_PRICE)
  const waiting = donor()
  assert.throws(() => list(waiting), /AUCTION_FULL/)
  assert.equal(store.me(waiting).syringes, 1)
  const cancel = { type: 'auctionCancel', id: lot.id, requestId: 'cancel' }
  assert.throws(() => store.act(waiting, cancel), /AUCTION_OWN/)
  assert.equal(store.act(id, cancel).geneNotices, undefined)
  store.act(id, cancel)
  assert.equal(store.me(id).syringes, 1)
  const { lot: cheap } = list(waiting, 1)
  const buyer = player()
  assert.throws(() => store.act(buyer, offer(buyer, cheap, 1)), /AUCTION_PRICE/)
  store.act(buyer, offer(buyer, cheap))
  assert.equal(store.me(buyer).coins, 149)
  assert.equal(store.auction().length, AUCTION_LIMIT - 1)
})

test('A direct gift cannot occupy the last reserved slot or duplicate a pending purchase', (t) => {
  const { store, donor, list, offer, player } = market(t)
  const seller = donor(),
    target = player(),
    other = donor()
  const { lot } = list(seller)
  store.act(target, offer(target, lot, 3))
  store.act(seller, { type: 'buy', key: 'syringe' })
  const send = { type: 'sendGene', to: target }
  assert.throws(() => store.act(seller, send), /GENE_DUPLICATE/)
  for (let i = 1; i < GENE_VIAL_LIMIT; i++) store.act(donor(), send)
  assert.throws(() => store.act(other, send), /GENE_FULL/)
  const extra = list(other).lot
  assert.throws(() => store.act(target, offer(target, extra)), /GENE_FULL/)
  const current = store.auction().find((entry) => entry.id === lot.id)
  store.act(target, offer(target, current))
  assert.equal(store.me(target).geneVials.length, GENE_VIAL_LIMIT)
  assert.equal(store.me(target).coins, 60)
})

test('A preview binds the buyer’s graft state; a sale preserves the original donor traits', (t) => {
  const { store, donor, list, offer, player } = market(t)
  const seller = donor(),
    buyer = player()
  const { lot } = list(seller)
  const initial = offer(buyer, lot)
  store.act(seller, { type: 'profile', name: 'New Name' })
  assert.notEqual(store.me(seller).name, lot.name)
  for (const id of [seller, buyer]) {
    store.act(donor(), { type: 'sendGene', to: id })
    const tree = store.me(id)
    const [vial] = tree.geneVials
    store.act(id, {
      type: 'graft',
      id: vial.id,
      trait: 'tips',
      preview: graftPreview(tree, vial, 'tips'),
    })
  }
  assert.throws(() => store.act(buyer, initial), /AUCTION_STALE/)
  assert.deepEqual(store.auction(), [lot])
  const same = { ...lot, id: buyer, secondary: null, grafts: 1 }
  assert.equal(auctionStatus(same, lot, [lot]), 'GRAFT_SAME')
  assert.equal(auctionStatus({ ...same, grafts: 3 }, lot, [lot]), 'GRAFT_FULL')
  const other = player()
  store.act(other, offer(other, lot))
  const [won] = store.me(other).geneVials
  assert.deepEqual(won, {
    id: lot.id,
    name: lot.name,
    from: seller,
    createdAt: lot.createdAt,
    ...donorTraits(lot),
  })
})

test('Restart preserves escrow and atomically closes multiple lots at the exact deadline', (t) => {
  const m = market(t, true)
  const seller = m.donor(),
    idle = m.donor(),
    buyer = m.player()
  const { lot, action } = m.list(seller)
  const second = m.list(m.donor()).lot
  m.list(idle)
  for (const entry of [lot, second]) m.store.act(buyer, m.offer(buyer, entry, 40))
  m.advance(AUCTION_DURATION - 1)
  m.restart()
  assert.equal(m.store.auction().length, 3)
  m.advance(1)
  m.restart()
  assert.deepEqual(m.store.auction(), [])
  assert.equal(m.store.me(idle).syringes, 1)
  const [returned] = m.store.me(idle).auctionAlerts
  assert.equal(returned.kind, 'auctionReturned')
  assert.equal(returned.amount, 0)
  assert.equal(returned.name, '')
  assert.equal(returned.closed, true)
  assert.equal(m.store.me(seller).coins, 115)
  assert.equal(m.store.me(buyer).coins, 70)
  assert.equal(m.store.me(buyer).geneVials.length, 2)
  const alerts = m.store.me(buyer).auctionAlerts
  assert.deepEqual(
    alerts.map((alert) => alert.lotId),
    [second.id, lot.id],
  )
  assert.notEqual(alerts[0].id, alerts[1].id)
  for (const alert of alerts) {
    assert.equal(alert.kind, 'auctionWon')
    assert.equal(alert.closed, true)
    assert.equal(alert.at, lot.expires)
    assert.equal(alert.amount, 40)
    const vial = m.store.me(buyer).geneVials.find((v) => v.id === alert.lotId)
    assert.equal(alert.name, vial.name)
    assert.ok(!('expires' in vial))
  }
  m.store.act(buyer, { type: 'readAuction', id: alerts[1].id, through: true })
  m.restart()
  assert.deepEqual(m.store.me(buyer).auctionAlerts, [alerts[0], { ...alerts[1], read: true }])
  assert.equal(m.store.act(seller, action).auction, undefined)
  m.store.cleanup()
  assert.equal(m.store.me(seller).coins, 115)
})

test('Disabling trading on restart refunds both sides without creating a vial', (t) => {
  const m = market(t, true)
  const seller = m.donor(),
    buyer = m.player()
  const { lot } = m.list(seller)
  m.store.act(buyer, m.offer(buyer, lot, 45))
  m.restart(false)
  assert.equal(m.store.me(seller).auctionAlerts, undefined)
  assert.equal(m.store.me(buyer).auctionAlerts, undefined)
  assert.equal(m.store.me(seller).syringes, 1)
  assert.equal(m.store.me(buyer).coins, 150)
  assert.deepEqual(m.store.me(buyer).geneVials, [])
  m.restart()
  assert.deepEqual(m.store.auction(), [])
})

test('Concurrent SQLite clients cannot replace an unseen bid or buy a sold lot twice', (t) => {
  const m = market(t, true)
  const seller = m.donor(),
    bidder = m.player(),
    buyer = m.player(),
    late = m.player()
  const { lot } = m.list(seller)
  const second = m.open()
  try {
    const pending = m.offer(buyer, second.auction()[0], 38)
    m.store.act(bidder, m.offer(bidder, lot, 20))
    assert.throws(() => second.act(buyer, pending), /AUCTION_STALE/)
    const last = m.offer(late, m.store.auction()[0])
    const sale = second.act(buyer, m.offer(buyer, second.auction()[0]))
    assert.equal(sale.public, false)
    assert.deepEqual(sale.ids, new Set([buyer, bidder, seller]))
    assert.deepEqual(sale.geneNotices, [
      { to: bidder, kind: 'auctionOutbid', amount: 20 },
      { to: seller, kind: 'auctionSold', amount: 90 },
    ])
    assert.throws(() => m.store.act(late, last), /AUCTION_STALE/)
    assert.equal(m.store.me(late).coins, 150)
    assert.equal(m.store.me(bidder).coins, 150)
    assert.equal(m.store.me(buyer).coins, 60)
    assert.equal(m.store.me(seller).coins, 165)
    assert.equal(m.store.me(buyer).geneVials[0].id, lot.id)
    assert.equal(m.store.me(buyer).auctionAlerts, undefined)
    assert.equal(m.store.me(bidder).auctionAlerts[0].closed, true)
    assert.equal(m.store.me(bidder).auctionAlerts[0].amount, 20)
  } finally {
    second.close()
  }
})

test('Unrelated rewards cannot overflow a pending refund or sale', (t) => {
  const { store, list, player, donor, offer } = market(t)
  const seller = donor(),
    bidder = player(),
    other = player()
  const max = Number.MAX_SAFE_INTEGER
  store.reward(seller, max - 75 - 90)
  store.reward(bidder, max - 150)
  assert.throws(() => list(seller, 91), /INVALID/)
  assert.equal(store.me(seller).syringes, 1)
  const { lot } = list(seller)
  store.act(bidder, offer(bidder, lot, 40))
  for (const id of [seller, bidder]) assert.throws(() => store.reward(id, 1), /INVALID/)
  store.act(other, offer(other, store.auction()[0]))
  assert.equal(store.me(seller).coins, max)
  assert.equal(store.me(bidder).coins, max)
})

test('A missed confirmation at expiry cannot steal the lead or release escrow twice', (t) => {
  const m = market(t)
  const seller = m.donor(),
    bidder = m.player(),
    buyer = m.player()
  const { lot } = m.list(seller, 151)
  m.store.act(bidder, m.offer(bidder, lot, 90))
  const current = m.store.auction()[0]
  const offer = m.offer(buyer, current)
  assert.throws(() => m.store.act(buyer, offer), /COINS/)
  assert.equal(m.store.me(bidder).coins, 60)
  m.advance(AUCTION_DURATION)
  const events = m.store.settle()
  assert.equal(events.auction, true)
  assert.deepEqual(events.ids, new Set([seller, bidder]))
  assert.deepEqual(events.geneNotices, [
    { to: seller, kind: 'auctionSold', amount: 90 },
    { to: bidder, kind: 'auctionWon', amount: 90 },
  ])
  assert.equal(events.public, false)
  assert.throws(() => m.store.act(buyer, offer), /AUCTION_STALE/)
  assert.equal(m.store.me(bidder).geneVials.length, 1)
  assert.equal(m.store.me(seller).coins, 165)
  assert.equal(m.store.me(buyer).coins, 150)
  assert.equal(m.store.settle(), undefined)
})

test('Unsold lots notify only their sellers once, with no coin payout', (t) => {
  const m = market(t)
  const sellers = [m.donor(), m.donor()]
  for (const id of sellers) m.list(id)
  m.advance(AUCTION_DURATION)
  const events = m.store.settle()
  assert.deepEqual(
    new Set(events.geneNotices),
    new Set(sellers.map((to) => ({ to, kind: 'auctionReturned', amount: 0 }))),
  )
  assert.equal(m.store.cleanup().geneNotices, undefined)
})

test('Read markers are private and bounded by an observed ID even if newer bids share its timestamp', (t) => {
  const { store, list, donor, player, offer } = market(t)
  const seller = donor(),
    first = player(),
    second = player()
  list(seller)
  const bid = (id, price) => store.act(id, offer(id, store.auction()[0], price))
  for (let i = 1; i <= 6; i++) bid(i % 2 ? first : second, i)
  const before = store.me(first).auctionAlerts
  assert.deepEqual(
    before.map((alert) => alert.amount),
    [5, 3, 1],
  )
  const read = { type: 'readAuction', id: before[1].id, requestId: 'read' }
  const event = store.act(first, read)
  assert.equal(event.auction, undefined)
  assert.equal(event.public, false)
  assert.equal(event.geneNotices, undefined)
  assert.deepEqual(event.ids, new Set([first]))
  const flags = () => store.me(first).auctionAlerts.map((alert) => alert.read)
  assert.deepEqual(flags(), [false, true, false])
  assert.throws(() => store.act(first, { ...read, through: true }), /INVALID/)
  assert.throws(() => store.act(first, { type: 'readAuction', id: read.id, through: 1 }), /INVALID/)
  assert.throws(() => store.act(first, { type: 'readAuction', id: read.id, to: second }), /INVALID/)
  assert.equal(store.act(first, read).ids.size, 0)
  assert.equal(store.act(first, { type: 'readAuction', id: read.id }).ids.size, 0)
  assert.equal(store.act(second, { type: 'readAuction', id: read.id, through: true }).ids.size, 0)
  assert.ok(store.me(second).auctionAlerts.every((a) => !a.read))
  bid(first, 7)
  bid(second, 8)
  store.act(first, { type: 'readAuction', id: before[0].id, through: true })
  assert.deepEqual(flags(), [false, true, true, true])
  for (const view of [store.player(first), store.tree(first), ...store.players(), ...store.auction()]) {
    assert.ok(!('auctionAlerts' in view))
  }
  for (let i = 9; i <= 2 * (AUCTION_ALERT_LIMIT + 4); i++) bid(i % 2 ? first : second, i)
  const recent = store.me(first).auctionAlerts
  assert.equal(recent.length, 20)
  assert.equal(new Set(recent.map((alert) => alert.id)).size, 20)
  assert.equal(store.act(first, { type: 'readAuction', id: before[0].id, through: true }).ids.size, 0)
  assert.deepEqual(store.me(first).auctionAlerts, recent)
})
