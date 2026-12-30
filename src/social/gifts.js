import { defaultLook } from '../../shared/baubles.mjs'
import { priority, stacks } from '../collection.js'

// Keep unique drawings easy to find even in a full bag of channel emotes.
// Resolve each image once per snapshot, including originals received as gifts.
export function giftSlots(items, lookup) {
  return stacks(items)
    .map(({ item, count }) => ({ item, count, entry: lookup(item) }))
    .sort(
      (a, b) =>
        Number(!!b.entry.painted) - Number(!!a.entry.painted) ||
        priority(a.entry) - priority(b.entry) ||
        Number(a.item.x != null) - Number(b.item.x != null),
    )
}

// A re-sorted or promoted slot is not consent to give away a different original.
export function selectedGift(slots, selected) {
  if (!selected) return
  const slot = slots.find(
    ({ item: i }) =>
      i.id === selected.id &&
      i.key === selected.key &&
      (i.x == null) === (selected.x == null) &&
      i.shared === selected.shared,
  )
  if (!slot) return
  const saved = defaultLook(selected)
  const current = defaultLook(slot.item)
  if (saved.shape === current.shape && saved.finish === current.finish) return slot
}
