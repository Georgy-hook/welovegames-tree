import { rulesFor } from './arcade.mjs'
import {
  ahead,
  col,
  finalStretch,
  leafTrim,
  powerSteps,
  row,
  size,
  queueTurn,
  intervalFor,
  commitDelay,
} from './snake.mjs'

const cycle = ['shield', 'snow', 'leaf']
const axis = (a, b) => Math.min(Math.abs(a - b), size - Math.abs(a - b))
const distance = (a, b) => axis(col(a), col(b)) + axis(row(a), row(b))

function spot(body, other, min, max, random) {
  const options = []
  for (let i = 0; i < size * size; i++) {
    if (body.includes(i) || (other != null && distance(i, other) < 2)) continue
    const steps = distance(i, body[0])
    if (steps >= min && steps <= max) options.push(i)
  }
  return options[random(options.length)]
}

// Once per round, choose the finish by actual moves, not distance through
// the tail. Each visited cell has a simple path that never doubles back.
// The old tail may vacate a passage, but food must be visible immediately.
function finishSpot(s, medal, remaining, random) {
  const freeAt = new Uint8Array(size * size)
  for (let i = 0; i < s.body.length; i++) freeAt[s.body[i]] = s.body.length - i
  const seen = new Uint8Array(size * size)
  const head = s.body[0]
  seen[head] = 1
  let frontier = [head]
  const options = []
  let elapsed = 0
  for (let step = 1; step <= 9 && frontier.length; step++) {
    // The effect loses a step on the ninth bite, before the next interval.
    elapsed += intervalFor(medal, s.count, s.slow > step)
    if (elapsed >= remaining && options.length) break
    const queued = s.queued[step - 1]
    const next = []
    for (const cell of frontier) {
      for (let dir = 0; dir < 4; dir++) {
        if (queued != null && queued !== dir) continue
        const to = ahead(cell, dir)
        if (seen[to] || freeAt[to] > step) continue
        seen[to] = 1
        next.push(to)
        if (!freeAt[to] && distance(head, to) >= 3) options.push(to)
      }
    }
    frontier = next
  }
  // A queued collision may already be unavoidable. Keep a valid target
  // even then, e.g. if a shield saves the following step.
  return options.length ? options[random(options.length)] : spot(s.body, null, 3, 9, random)
}

// The same rules drive legacy live sockets, the local board and server replays.
// A round owns at most one scheduled callback (a step or a short rescue window).
export function runSnake(g, { send, finish, random, now, schedule, cancel }) {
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
  let nextPowerMeal = 1
  const queue = s.queued
  // A last-moment turn can reach us just after the tick on mobile.
  // Wait only on an otherwise fatal straight step. A commanded turn
  // into the snake is final, and the round clock never pauses.
  let rescueUntil = 0
  g.deadline = now() + seconds * 1000 + countdown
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
    cancel(g.timer)
    if (now() >= rescueUntil) return crash()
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
    // Leave only the last emote on the board. Already earned effects run on.
    if (finalStretch(s.count, g.medal)) {
      s.power = null
      return
    }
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
        nextPowerMeal = s.count + 1
      }
    }
    if (s.count >= nextPowerMeal && !s.power && s.tick >= spawnAt) {
      // Skip a redundant pickup if the previous effect is still active.
      for (let i = 0; i < cycle.length; i++) {
        const kind = cycle[rotation++ % cycle.length]
        if (kind === 'shield' && s.shield) continue
        if (kind === 'snow' && s.slow) continue
        if (kind === 'leaf' && !leafTrim(s.body)) continue
        s.power = { kind, cell: spot(s.body, s.food, 4, 7, random), steps: powerSteps }
        break
      }
    }
  }

  function step() {
    s.grew = false
    s.picked = null
    s.trimmed = 0
    s.saved = false
    if (now() >= g.deadline) return finish(g, 'timeout', s.earned)
    const straight = !queue.length
    s.dir = queue.shift() ?? s.dir

    const next = ahead(s.body[0], s.dir)
    // Moving onto the outgoing tip is safe: it leaves on the same tick.
    const hit = s.body.indexOf(next)
    if (hit >= 0 && hit < s.body.length - 1) {
      if (!s.shield) {
        if (!straight) return crash()
        const stamp = now()
        rescueUntil = Math.min(stamp + 100, g.deadline)
        g.timer = schedule(crash, Math.max(0, rescueUntil - stamp))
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
        s.power = null
        s.interval = intervalFor(g.medal, s.count, Math.max(0, s.slow - 1))
        s.nextRemaining = g.deadline - now() - s.interval
        return finish(g, 'win', s.earned)
      }
      s.level = s.count >= 7 ? 3 : s.count >= 3 ? 2 : 1
      s.value = (s.count + 1) % 3 === 0 ? 5 : 3
      s.food = finalStretch(s.count, g.medal)
        ? finishSpot(s, g.medal, g.deadline - now(), random)
        : spot(s.body, s.power?.cell, 3, 9, random)
    }
    powers(next)
    s.interval = intervalFor(g.medal, s.count, s.slow)
    s.nextRemaining = g.deadline - now() - s.interval
    g.timer = schedule(step, Math.min(s.interval, Math.max(0, g.deadline - now())))
    send(g)
  }
  send(g)
  g.timer = schedule(step, countdown)
}

// Mulberry32 uses only 32-bit integer operations. Zero is a valid seed.
function seededDraw(seed) {
  let state = seed >>> 0
  return (limit) => {
    state = (state + 0x6d2b79f5) >>> 0
    let x = Math.imul(state ^ (state >>> 15), state | 1)
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61)
    return Math.floor((((x ^ (x >>> 14)) >>> 0) * limit) / 0x100000000)
  }
}

// All times are integer milliseconds since the countdown began. Advance to
// each input timestamp before applying it, so ties always run the tick first.
// No wall clock, background timers or tick packets on replay.
export function snakeSimulation(medal, seed) {
  const g = { medal }
  let pending
  const sim = {
    time: 0,
    next: Infinity,
    result: null,
    score: 0,
    advance(ms) {
      if (sim.result || !Number.isSafeInteger(ms) || ms < sim.time) return
      while (sim.next <= ms) {
        sim.time = sim.next
        const action = pending
        cancel()
        action()
        if (sim.result) return
      }
      sim.time = ms
    },
    move(dir, token) {
      if (!sim.result) g.move(dir, token)
    },
  }
  function cancel() {
    pending = undefined
    sim.next = Infinity
  }
  runSnake(g, {
    now: () => sim.time,
    random: seededDraw(seed),
    schedule(action, delay) {
      pending = action
      sim.next = sim.time + delay
    },
    cancel,
    send() {},
    finish(_, result, coins) {
      sim.result = result
      sim.score = coins
      cancel()
    },
  })
  sim.state = g.state
  sim.duration = g.deadline
  return sim
}
