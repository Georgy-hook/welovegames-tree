import { randomInt } from 'node:crypto'
import { rulesFor } from '../shared/arcade.mjs'
import {
  ahead,
  col,
  leafTrim,
  powerSteps,
  row,
  size,
  queueTurn,
  intervalFor,
  commitDelay,
} from '../shared/snake.mjs'

const cycle = ['shield', 'snow', 'leaf']
const axis = (a, b) => Math.min(Math.abs(a - b), size - Math.abs(a - b))
const distance = (a, b) => axis(col(a), col(b)) + axis(row(a), row(b))

function spot(body, other, min, max) {
  const options = []
  for (let i = 0; i < size * size; i++) {
    if (body.includes(i) || (other != null && distance(i, other) < 2)) continue
    const steps = distance(i, body[0])
    if (steps >= min && steps <= max) options.push(i)
  }
  return options[randomInt(options.length)]
}

export function snake(g, { send, finish }) {
  const { seconds, goal } = rulesFor('snake', g.medal)

  const countdown = 2000 + commitDelay
  const s = (g.state = {
    body: [77, 76, 75, 74, 73],
    food: 57,
    dir: 1,
    count: 0,
    level: 1,
    interval: intervalFor(g.medal, 0, 0),
    nextRemaining: seconds * 1000,
    value: 3,
    earned: 0,
    tick: 0,
    power: null,
    powers: 0,
    shield: 0,
    slow: 0,
    ack: 0,
    queued: [],
  })
  let rotation = 0
  let spawnAt = 0
  const queue = s.queued
  // A last-moment turn can reach us just after the tick on mobile.
  // Wait only on an otherwise fatal straight step. A commanded turn
  // into the snake is final, and the round clock never pauses.
  let rescueUntil = 0
  g.deadline = Date.now() + seconds * 1000 + countdown
  g.move = (dir, token) => {
    // Older clients send just the sequence. A target can reserve a future
    // corner but cannot fire a tick, rewind a move or change the clock.
    const targeted = token != null && typeof token === 'object'
    const seq = targeted ? token.seq : token
    const tick = targeted ? token.tick : s.tick + 1
    if (targeted && (!Number.isSafeInteger(tick) || seq == null)) return
    // Acknowledge even a rejected reversal or a full queue so the preview clears.
    if (seq != null) {
      if (!Number.isSafeInteger(seq) || seq <= s.ack) return
      s.ack = seq
    }
    if (tick < s.tick || tick > s.tick + 3) return
    if (!queueTurn(queue, s.dir, dir, rescueUntil ? 0 : tick - s.tick - 1)) return
    if (!rescueUntil || !queue.length) return
    clearTimeout(g.timer)
    if (Date.now() >= rescueUntil) return crash()
    rescueUntil = 0
    step()
  }

  function crash() {
    rescueUntil = 0
    finish(g, 'crash', s.earned)
  }

  function powers(next) {
    s.shield = Math.max(0, s.shield - 1)
    s.slow = Math.max(0, s.slow - 1)
    if (s.power) {
      if (s.power.cell === next && !s.grew) {
        s.picked = s.power.kind
        s.powers++
        if (s.picked === 'shield') s.shield = 32
        if (s.picked === 'snow') s.slow = 16
        if (s.picked === 'leaf') {
          s.trimmed = leafTrim(s.body)
          if (s.trimmed) s.previousTail = s.body[s.body.length - s.trimmed]
          s.body.length -= s.trimmed
        }
      }
      // Breaking a loop can leave nothing for a previously spawned leaf to cut.
      s.power.steps--
      const redundant = s.power.kind === 'leaf' && !leafTrim(s.body)
      if (s.power.cell === next || !s.power.steps || redundant) {
        s.power = null
        spawnAt = s.tick + 5
      }
    }
    if (s.count && !s.power && s.tick >= spawnAt) {
      // Skip a redundant pickup if the previous effect is still active.
      for (let i = 0; i < cycle.length; i++) {
        const kind = cycle[rotation++ % cycle.length]
        if (kind === 'shield' && s.shield) continue
        if (kind === 'snow' && s.slow) continue
        if (kind === 'leaf' && !leafTrim(s.body)) continue
        s.power = { kind, cell: spot(s.body, s.food, 4, 7), steps: powerSteps }
        break
      }
    }
  }

  function step() {
    s.grew = false
    s.picked = null
    s.trimmed = 0
    s.saved = false
    if (Date.now() >= g.deadline) return finish(g, 'timeout', s.earned)
    const straight = !queue.length
    s.dir = queue.shift() ?? s.dir

    const next = ahead(s.body[0], s.dir)
    // Moving onto the outgoing tip is safe: it leaves on the same tick.
    const hit = s.body.slice(0, -1).indexOf(next)
    if (hit >= 0) {
      if (!s.shield) {
        if (!straight) return crash()
        const now = Date.now()
        rescueUntil = Math.min(now + 100, g.deadline)
        g.timer = setTimeout(crash, Math.max(0, rescueUntil - now))
        return
      }
      s.saved = true
      // Shed the loop beyond the bite. Keep the chosen direction and the
      // next queued turn, with no overlapping segments on the following tick.
      s.shield = 0
      s.body.length = hit + 1
    }
    s.previousTail = s.body.at(-1)
    s.grew = s.food === next
    s.body.unshift(next)
    s.tick++
    if (!s.grew) s.body.pop()
    else {
      s.lastFood = next
      s.food = -1
      s.earned += s.value
      if (++s.count === goal) {
        // The win is settled now, but the client can complete this last
        // glide before covering the rink with the result.
        s.interval = intervalFor(g.medal, s.count, Math.max(0, s.slow - 1))
        s.nextRemaining = g.deadline - Date.now() - s.interval
        return finish(g, 'win', s.earned)
      }
      s.level = s.count >= 7 ? 3 : s.count >= 3 ? 2 : 1
      s.value = (s.count + 1) % 3 === 0 ? 5 : 3
      s.food = spot(s.body, s.power?.cell, 3, 9)
    }
    powers(next)
    s.interval = intervalFor(g.medal, s.count, s.slow)
    s.nextRemaining = g.deadline - Date.now() - s.interval
    g.timer = setTimeout(step, Math.min(s.interval, Math.max(0, g.deadline - Date.now())))
    send(g)
  }
  send(g)
  g.timer = setTimeout(step, countdown)
}
