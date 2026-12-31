import { rulesFor } from './arcade.mjs'

export const size = 12
export const powerSteps = 20
export const finalStretch = (count, medal) => count >= rulesFor('snake', medal).goal - 1
// A new target spawns 3–9 cells away with wrapping. Leave a few moves for
// going around the body. Slowing the snake does not consume any extra steps.
export const streakSteps = 12
export const leafTrim = (body) => Math.min(3, Math.max(0, body.length - 4))
const wrap = (n) => (n + size) % size
export const col = (cell) => cell % size
export const row = (cell) => Math.floor(cell / size)

// Ignore sub-finger tremor and give a short diagonal time to resolve. A
// pointerup can be the first event that crosses the threshold.
export function swipeDirection(dx, dy) {
  const x = Math.abs(dx)
  const y = Math.abs(dy)
  const major = Math.max(x, y)
  if (major < 7 || (major < 18 && major < Math.min(x, y) * 1.25)) return
  return x > y ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0
}

export function ahead(cell, dir) {
  const x = wrap(col(cell) + [0, 1, 0, -1][dir])
  const y = wrap(row(cell) + [-1, 0, 1, 0][dir])
  return y * size + x
}

// Only confirmed meals extend a streak. Replayed acknowledgements, glides
// and missing packets must not invent a meal or count the same one twice.
export function mealStreak(record, { id, count, tick, grew }) {
  if (record?.id !== id) record = null
  if (!grew || !count || (record && (tick <= record.tick || count <= record.count))) return record
  const kept = record && count === record.count + 1 && tick - record.tick <= streakSteps
  return { id, count, tick, chain: kept ? record.chain + 1 : 1 }
}

// Pair the exit and entrance on the rim through the whole crossing.
// Prefer the seam being traversed to another just around a corner.
export function edgeCrossing(frame, turns, center, hazard) {
  let head = frame.body[0]
  let dir = frame.dir
  const axis = (cell) => (dir % 2 ? col(cell) : row(cell))
  if (center.tick < frame.tick && Math.abs(axis(head) - axis(frame.body[1])) > 1)
    return { exit: frame.body[1], entry: head, dir }
  for (let i = 0; i < 2; i++) {
    dir = turns[i] ?? dir
    const next = ahead(head, dir)
    if (Math.abs(axis(head) - axis(next)) > 1) return { exit: head, entry: next, dir }
    if (next === hazard) break
    head = next
  }
}

// A cell starts moving on the player's screen before its direction is sealed.
// This covers 40 ms past the centre + 100 ms transit + 25 ms of jitter. The
// server clock and the number of moves in a round are identical for everyone.
export const commitDelay = 165
export const cornerGrace = 40
export function intervalFor(medal, count, slow) {
  const level = count >= 7 ? 2 : count >= 3 ? 1 : 0
  return (medal ? [260, 225, 190] : [295, 255, 215])[level] + (slow ? 90 : 0)
}

// One optional straight slot aligns an early turn with the requested centre.
// It does not count as a command. No U-turns, duplicate directions or macros.
export function queueTurn(queue, current, dir, offset = 0) {
  const prev = queue.at(-1) ?? current
  if (!Number.isInteger(dir) || dir < 0 || dir > 3 || dir % 2 === prev % 2) return false
  if (queue.length >= (queue[0] === current ? 3 : 2)) return false
  if (offset > Math.max(1, queue.length)) return false
  if (!queue.length && offset === 1) queue.push(current)
  queue.push(dir)
  return true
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

// Only predict the geometry needed to keep moving through a pickup. Coins,
// notifications, newly spawned objects and the result await a server packet.
export function glide(g, dir) {
  const next = ahead(g.body[0], dir)
  const hit = g.body.slice(0, -1).indexOf(next)
  if (hit >= 0 && !g.shield) return g
  const grew = next === g.food
  const count = grew ? g.count + 1 : g.count
  const power = finalStretch(count, g.medal) ? null : g.power
  const picked = next === power?.cell ? power.kind : null
  const body = [next, ...g.body]
  let previousTail = body.at(-1)
  if (!grew) body.pop()
  if (hit >= 0) {
    previousTail = g.body[hit]
    body.length = hit + 1
  }
  if (picked === 'leaf') {
    const trim = leafTrim(body)
    if (trim) previousTail = body[body.length - trim]
    body.length -= trim
  }
  const slow = picked === 'snow' ? 16 : Math.max(0, g.slow - 1)
  const expired = power?.steps === 1 || (power?.kind === 'leaf' && !leafTrim(body))
  return {
    ...g,
    tick: g.tick + 1,
    dir,
    body,
    previousTail,
    grew,
    count,
    slow,
    shield: hit >= 0 ? 0 : picked === 'shield' ? 32 : Math.max(0, g.shield - 1),
    power: !power || picked || expired ? null : { ...power, steps: power.steps - 1 },
    food: grew ? -1 : g.food,
    interval: intervalFor(g.medal, count, slow),
  }
}

// nextRemaining is measured against the immutable deadline, so a delayed or
// repeated snapshot of the same step never resets the animation phase.
export function project(g, sent, now, previous = g) {
  let frame = g
  // The frame describes the destination. Effects on the board belong to
  // the last centre actually reached, even if a packet arrived mid-glide.
  let center = previous.tick === g.tick - 1 ? previous : g
  let due = g.end - g.nextRemaining - commitDelay
  const turns = [...g.queued]
  for (const { seq, tick, dir } of sent) {
    if (seq <= g.ack || tick < g.tick || tick > g.tick + 4) continue
    const index = Math.max(0, tick - g.tick - 1, turns.length)
    while (turns.length < index) turns.push(turns.at(-1) ?? g.dir)
    if (dir % 2 !== (turns.at(-1) ?? g.dir) % 2) turns.push(dir)
  }
  const goal = rulesFor('snake', g.medal).goal
  let straight = false
  let blocked = false
  // At the fastest speed a server packet can arrive during the following
  // glide. Stop after two unconfirmed steps if the connection actually stalls.
  while (frame.count < goal && now >= due && due < g.end - commitDelay && frame.tick < g.tick + 2) {
    const dir = turns[0] ?? frame.dir
    const next = glide(frame, dir)
    if (next === frame) {
      blocked = true
      break
    }
    straight = dir === frame.dir
    turns.shift()
    center = frame
    frame = next
    due += frame.interval
    if (frame.count === goal) break
  }
  const start = due - frame.interval
  if (now >= due) center = frame
  // Leave 15 ms for transport jitter. On a slow link, preview a turn at
  // the next centre instead of promising a corner already sealed in transit.
  const grace = Math.min(cornerGrace, commitDelay - (g.latency ?? 0) - 15)
  const late = straight && now - start <= grace
  const full =
    turns.length >= 2 ||
    (turns.length === 1 && !straight && frame.tick > g.tick && now - start < commitDelay)
  const finished = frame.count === goal || now >= g.end - commitDelay
  const wait = finished || blocked || frame.tick === g.tick + 2 || due >= g.end - commitDelay
  // Even the last predicted step can reach a pickup before the result.
  const wake = wait && center.tick === frame.tick ? null : due
  return { frame, center, start, turns, late, full, finished, wake }
}

export function steerAt(g, sent, now, dir, stamp = now) {
  const { frame, turns, late, full, finished, start } = project(g, sent, now)
  if (full || finished || !Number.isInteger(dir) || dir < 0 || dir > 3) return
  const previous = turns.at(-1) ?? frame.dir
  if (dir % 2 === previous % 2) return
  // Once a corner is committed, the second key in a quick pair is always
  // for the next cell. Never replace a deliberate turn with another one.
  // A queued touch on a busy phone is a warning that the outbound event
  // may also be delayed by a frame. Only claim a late corner when there
  // is room for that jitter. Fast taps retain the full grace window.
  const queued = Math.max(0, Math.min(60, now - stamp))
  const inTime = now - start + (g.latency ?? 0) + queued <= commitDelay - 15
  return frame.tick + (late && inTime && !turns.length ? 0 : 1 + turns.length)
}

// The server sends a pickup only once it has committed the move. On a
// fast connection the sprite can still be gliding towards this cell.
export function contactDelay(g, now) {
  if (!g.grew && !g.picked && !g.saved) return 0
  if (g.result && g.result !== 'win') return 0
  return Math.max(0, Math.min(g.interval, Math.ceil(g.end - g.nextRemaining - commitDelay - now)))
}
