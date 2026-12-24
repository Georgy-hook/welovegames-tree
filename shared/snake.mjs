import { rulesFor } from './arcade.mjs'

export const size = 12
export const powerSteps = 20
export const leafTrim = (body) => Math.min(3, Math.max(0, body.length - 4))
const wrap = (n) => (n + size) % size
export const col = (cell) => cell % size
export const row = (cell) => Math.floor(cell / size)

export function ahead(cell, dir) {
  const x = wrap(col(cell) + [0, 1, 0, -1][dir])
  const y = wrap(row(cell) + [-1, 0, 1, 0][dir])
  return y * size + x
}

// Server queue and local preview both check against the last intended direction.
export function queueTurn(queue, current, dir) {
  const prev = queue.at(-1) ?? current
  if (Number.isInteger(dir) && dir >= 0 && dir < 4 && queue.length < 2 && dir % 2 !== prev % 2)
    queue.push(dir)
}

// Preview the path up to two cells ahead. A departing tail tip is safe.
// Stop at a pickup because the next length or protection can change there.
export function danger(frame, turns) {
  let head = frame.body[0]
  let dir = frame.dir
  for (let i = 0; i < 2; i++) {
    dir = turns[i] ?? dir
    head = ahead(head, dir)
    if (head === frame.food || head === frame.power?.cell) return
    const index = frame.body.indexOf(head)
    if (index >= 0 && index < frame.body.length - 1 - i) return frame.shield > i ? undefined : head
  }
}

// Map the server's timer onto the local monotonic clock. Keep a single frame
// of slack so fast connections usually render only the authoritative packet.
export function stepTiming(g) {
  const sentAt = g.end - g.remaining
  const lag = Math.max(0, g.received - sentAt)
  const boundary = g.tick ? sentAt + g.interval : g.end - rulesFor('snake', g.medal).seconds * 1000
  const due = boundary + 16
  return {
    due,
    cutoff: boundary - lag,
    // A pickup waits for confirmation. Fit its glide into the remaining
    // time before the next prediction instead of jumping halfway through.
    catchUp: Math.max(g.interval * 0.4, Math.min(g.interval, due - g.received)),
  }
}

// Only consume commands expected to reach the server by the upcoming step.
// Near the cutoff we cannot reliably tell which way the head will move.
export function turnPlan(g, sent, cutoff) {
  const queue = [...g.queued]
  const later = []
  let uncertain = false
  for (const { seq, dir, at } of sent) {
    if (seq <= g.ack) continue
    if (!queue.length && dir % 2 !== g.dir % 2 && Math.abs(at - cutoff) <= 16) uncertain = true
    if (at <= cutoff) queueTurn(queue, g.dir, dir)
    else later.push(dir)
  }
  const dir = queue[0] ?? g.dir
  const after = queue.slice(1)
  for (const turn of later) queueTurn(after, dir, turn)
  return {
    dir: uncertain ? null : dir,
    // A turn sent after the cutoff starts one tile beyond the pending
    // straight step. The arrow and collision warning must use that same path.
    before: queue.length || after.length ? [dir, ...after].slice(0, 2) : [],
    after,
  }
}

// Never predict rewards, pickups, or a collision. If a packet is late the client
// can continue for one empty cell, then wait for the real board.
export function glide(g, dir) {
  const next = ahead(g.body[0], dir)
  if (next === g.food || next === g.power?.cell || g.body.includes(next)) return g
  return {
    ...g,
    tick: g.tick + 1,
    dir,
    // An empty step still spends one shield charge. This frame can be
    // retained after confirmation, so danger() must see the new balance.
    shield: Math.max(0, g.shield - 1),
    grew: false,
    previousTail: g.body.at(-1),
    body: [next, ...g.body.slice(0, -1)],
  }
}
