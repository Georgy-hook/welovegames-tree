export const bagRowsVersion = 1

// Objects in the inventory are flat. Be conservative about unknown fields:
// an unfamiliar shape or a changed flag must not be mistaken for an old toy.
function sameToy(a, b) {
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

// One contiguous replacement covers buying, selling, placing, reshaping and
// giving. An unchanged bag is just a sequence number. If most of the list
// changed, a complete inventory is both simpler and smaller.
export function bagPacket(previous, me, sequence) {
  if (!previous?.length || !me.items.length) return { me }
  const after = me.items
  const limit = Math.min(previous.length, after.length)
  let start = 0
  while (start < limit && sameToy(previous[start], after[start])) start++
  if (start === limit && previous.length === after.length) {
    const { items, ...profile } = me
    return { me: profile, bag: sequence }
  }
  let end = 0
  while (
    start + end < limit &&
    sameToy(previous[previous.length - 1 - end], after[after.length - 1 - end])
  )
    end++
  if (!start && !end) return { me }
  const { items, ...profile } = me
  return {
    me: profile,
    bag: [sequence, start, previous.length - start - end, ...items.slice(start, items.length - end)],
  }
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
    seq++
    current = { ...me, items }
    apply({ me: current })
  })
}
