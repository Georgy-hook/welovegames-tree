export const bagRowsVersion = 2
const privateLists = ['friends', 'geneVials', 'geneHistory']

// Objects in the inventory are flat. Be conservative about unknown fields:
// an unfamiliar shape or a changed flag must not be mistaken for an old toy.
function sameRow(a, b) {
  if (a === b) return true
  if (a.id !== b.id) return false
  let size = 0
  for (const key in a) {
    if (a[key] !== b[key]) return false
    size++
  }
  for (const key in b) size--
  return size === 0
}

// One contiguous replacement also handles clearing or refilling an empty bag.
// Keep the sequence alive so a toy change never forces a full social update.
function itemDelta(previous, after, sequence) {
  const limit = Math.min(previous.length, after.length)
  let start = 0
  while (start < limit && sameRow(previous[start], after[start])) start++
  if (start === limit && previous.length === after.length) return sequence
  let end = 0
  while (
    start + end < limit &&
    sameRow(previous[previous.length - 1 - end], after[after.length - 1 - end])
  )
    end++
  return [sequence, start, previous.length - start - end, ...after.slice(start, after.length - end)]
}

export function bagPacket(previous, me, sequence) {
  if (!previous || previous.id !== me.id) return { me }
  const { items, ...profile } = me
  for (const key of privateLists) {
    const before = previous[key]
    const next = me[key]
    // Omission means reuse on a delta only. [] explicitly clears a list.
    // A snapshot without a formerly present field must reset the basis.
    if (before && !next) return { me }
    if (!before || before.length !== next.length) continue
    let i = 0
    while (i < next.length && (key === 'friends' ? before[i] === next[i] : sameRow(before[i], next[i])))
      i++
    if (i === next.length) delete profile[key]
  }
  return { me: profile, bag: itemDelta(previous.items, items, sequence) }
}

export function listenState(socket, apply) {
  let seq = 0,
    current,
    waiting = false
  function recover() {
    if (waiting) return
    waiting = true
    socket.emit('syncBag')
  }
  socket.on('state', (packet) => {
    const { me, bag } = packet
    if (bag === undefined) {
      // The first packet on every transport, a repair and every legacy
      // update have a full list. Never carry a splice across accounts.
      if (me) {
        current = me
        waiting = false
        seq = 0
      }
      return apply(packet)
    }
    if (waiting) return
    const edit = Array.isArray(bag)
    if (
      !current ||
      current.id !== me?.id ||
      !Array.isArray(current.items) ||
      (edit ? bag[0] : bag) !== seq + 1
    )
      return recover()
    let items = current.items
    if (edit) {
      const [, start, count, ...replacement] = bag
      if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(count) ||
        start < 0 ||
        count < 0 ||
        start + count > items.length ||
        replacement.some((toy) => !toy?.id)
      )
        return recover()
      items = items.slice()
      items.splice(start, count, ...replacement)
    }
    const next = { ...me, items }
    for (const key of privateLists) {
      if (key in me) {
        if (!Array.isArray(me[key])) return recover()
      } else if (key in current) next[key] = current[key]
    }
    seq++
    current = next
    apply({ me: current })
  })
}
