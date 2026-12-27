import test from 'node:test'
import assert from 'node:assert/strict'
import { auctionTarget, lotChange, nextBanner } from '../src/social/auctionQueue.js'

const bid = { id: 'a', lotId: 'oak', kind: 'auctionOutbid', amount: 8, closed: false, read: false }
const win = { id: 'b', lotId: 'fir', kind: 'auctionWon', closed: true, read: false }
const sale = { id: 'c', lotId: 'pine', kind: 'auctionSold', closed: true, read: false }

test('One banner for an offline batch, no replay after hiding it or resyncing', () => {
  const backlog = [{ ...sale, read: true }, win, bid]
  const a = nextBanner(null, 'first', backlog)
  assert.equal(a.active, win.id)
  const hidden = nextBanner(a, 'first', backlog, win.id)
  assert.equal(hidden.active, null)
  assert.equal(nextBanner(hidden, 'first', structuredClone(backlog)), hidden)
  assert.equal(nextBanner(hidden, 'other', backlog).active, win.id)
  assert.equal(nextBanner(hidden, 'first', []), null)
  assert.equal(nextBanner(a, undefined, backlog), null)
  assert.equal(win.read, false)
})

test('Incoming sales cannot replace the target under a finger, even across a reconnect', () => {
  const first = nextBanner(null, 'p', [bid])
  const batch = [sale, win, bid]
  assert.equal(nextBanner(first, 'p', batch), first)
  const second = nextBanner(first, 'p', batch, bid.id)
  assert.equal(second.active, sale.id)
  assert.equal(nextBanner(second, 'p', batch, bid.id), second)
  const otherTab = [{ ...sale, read: true }, win, bid]
  assert.equal(nextBanner(second, 'p', otherTab).active, null)
  assert.equal(nextBanner(first, 'p', [sale, win]).active, sale.id)
  assert.equal(nextBanner(first, 'p', [win, { ...bid, read: true }]).active, win.id)
})

test('Auction links use immutable lot and vial IDs, and do not guess an item on sale, return or shutdown', () => {
  assert.deepEqual(auctionTarget(bid), ['social', { tab: 'auction', lotId: bid.lotId, alertId: bid.id }])
  assert.deepEqual(auctionTarget(win), [
    'bag',
    { tab: 'genes', alertId: win.id, alertKind: win.kind, vialId: win.lotId },
  ])
  for (const event of [sale, { ...sale, kind: 'auctionReturned' }, bid]) {
    const [page, target] = auctionTarget(event, false)
    assert.equal(page, 'bag')
    assert.equal(target.tab, 'genes')
    assert.equal(target.vialId, undefined)
  }
})

test('A returned bid stops showing as the leader until the user actually wins a higher bid', () => {
  const lot = { id: bid.lotId, bid: bid.amount }
  assert.equal(lotChange(lot, [bid]), 'outbid')
  assert.equal(lotChange(lot, [{ ...bid, read: true }]), 'outbid')
  assert.equal(lotChange({ ...lot, bid: 9 }, [bid]), undefined)
  assert.equal(lotChange({ ...lot, id: 'other' }, [bid]), undefined)
  assert.equal(lotChange(lot, [{ ...win, lotId: lot.id }, bid]), 'closed')
})
