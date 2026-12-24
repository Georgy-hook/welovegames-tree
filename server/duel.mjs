import { randomInt } from 'node:crypto'
import { arcade } from '../shared/arcade.mjs'

const ROUNDS = arcade.snow.rounds
const READY = 1900
const MIN_REACTION = 90
const MAX_CREDIT = 160

// Three short server-timed round trips fit inside the 1900 ms warm-up.
// Ignore reply contents. A single stall or missing ack earns no extra time.
export function sampleTransport(g, active) {
  if (!g.socket?.timeout) return
  const samples = []
  function probe() {
    const start = Date.now()
    g.socket.timeout(580).emit('game:echo', (error) => {
      if (!active()) return
      const elapsed = Date.now() - start
      if (!error && elapsed >= 0 && elapsed <= 580) samples.push(elapsed)
      else return
      if (samples.length < 3) probe()
      else g.rtt = Math.min(...samples)
    })
  }
  probe()
}

function credit(seat) {
  return Math.min(MAX_CREDIT, Math.max(0, (seat?.rtt || 0) - 40))
}

export function duel(a, b, { player, send, finish }) {
  const seats = [a, b]
  const names = seats.map((g) => g && player(g.pid).name)
  const scores = [0, 0]
  const streak = [0, 0]
  const best = [0, 0]
  const fastest = [null, null]
  const shots = [null, null]
  const slip = randomInt(4, ROUNDS)
  let timer, botTimer, botShot, opened, pendingTimer, pendingHit, credits
  let turn = 0
  let duration = READY
  let deadline = Date.now() + READY
  let target = -1
  let next = randomInt(9)
  let winner = null
  let hitCell = -1
  let replaced = false
  let done = false

  function render() {
    seats.forEach((g, i) => {
      if (!g) return
      const other = 1 - i
      const hint = winner === i && !done && streak[i] % 3 === 0
      g.deadline = deadline
      g.state = {
        rival: seats[other] ? names[other] : null,
        replaced,
        mine: scores[i],
        theirs: scores[other],
        turn,
        duration,
        target,
        hitCell,
        hit: winner === null ? null : winner === i,
        missed: target >= 0 && !!shots[i],
        missedCell: shots[i]?.cell ?? -1,
        tooSoon: !!shots[i]?.early,
        rivalMissed: target >= 0 && !!shots[other],
        streak: streak[i],
        bestStreak: best[i],
        fastest: fastest[i],
        hintRow: hint ? Math.floor(next / 3) : null,
      }
      if (!done) return send(g)
      const lead = scores[i] - scores[other]
      finish(g, lead === 0 ? 'draw' : lead > 0 ? 'win' : 'loss', scores[i] * 2 + (lead > 0 ? 8 : 0))
    })
  }

  function cancel() {
    clearTimeout(timer)
    clearTimeout(botTimer)
    clearTimeout(pendingTimer)
    pendingHit = null
    botShot = null
  }

  function resolve(i, at = Date.now()) {
    if (done || target < 0) return
    cancel()
    streak[0] = i === 0 ? streak[0] + 1 : 0
    streak[1] = i === 1 ? streak[1] + 1 : 0
    if (i !== null) {
      scores[i]++
      best[i] = Math.max(best[i], streak[i])
      const elapsed = at - opened
      fastest[i] = Math.min(fastest[i] ?? elapsed, elapsed)
    }
    winner = i
    hitCell = i === null ? -1 : target
    // Pick privately before revealing a row. Never repeat the last target.
    next = (target + randomInt(1, 9)) % 9
    target = -1
    done = turn === ROUNDS
    const hint = i !== null && streak[i] % 3 === 0
    duration = done ? 0 : hint ? 1000 : randomInt(590, 965) - Math.floor(turn / 4) * 55
    deadline = Date.now() + duration
    if (!done) timer = setTimeout(pop, duration)
    render()
  }

  function decide() {
    if (pendingHit) resolve(pendingHit.i, pendingHit.at)
    else resolve(null)
  }

  function hit(i, now) {
    // When the faster connection arrives first, wait only the measured
    // difference. An earlier corrected response can still win. Never extend
    // the target's deadline, reveal a pending hit, or accept a second throw.
    const other = 1 - i
    const difference = credits[other] - credits[i]
    if (difference <= 0 || !seats[other] || shots[other]) return resolve(i, now)
    const until = Math.min(deadline, now + difference)
    pendingHit = { i, at: now, until }
    pendingTimer = setTimeout(decide, until - now)
  }

  function miss(i, cell, early) {
    if (pendingHit) return decide()
    shots[i] = { cell, early }
    if (shots[1 - i]) return resolve(null)
    render()
  }

  function botThrow() {
    if (!botShot || done || target < 0) return
    const { i } = botShot
    botShot = null
    if (Date.now() >= deadline) return resolve(null)
    if (turn === slip) return miss(i, (target + 1) % 9, false)
    resolve(i)
  }

  function bot(i) {
    // The bot commits before seeing any human input. A lead slows it down.
    const stage = Math.floor((turn - 1) / 4)
    const lead = Math.max(-2, Math.min(2, scores[i] - scores[1 - i]))
    const delay = randomInt(730, 1010) - stage * 90 + lead * (lead < 0 ? 45 : 80) + credits[1 - i]
    const at = Date.now() + delay
    if (at >= deadline) return
    botShot = { i, at }
    botTimer = setTimeout(botThrow, delay)
  }

  function pop() {
    if (done) return
    if (!turn) credits = seats.map(credit)
    turn++
    winner = null
    hitCell = -1
    shots.fill(null)
    target = next
    opened = Date.now()
    duration = 1650 - Math.floor((turn - 1) / 4) * 180
    deadline = opened + duration
    timer = setTimeout(decide, duration)
    const empty = seats.indexOf(null)
    if (empty >= 0) bot(empty)
    render()
  }

  seats.forEach((g, i) => {
    if (!g) return
    g.move = (cell, round) => {
      if (done || seats[i] !== g || target < 0 || turn !== round || shots[i]) return
      if (!Number.isInteger(cell) || cell < 0 || cell > 8) return
      const now = Date.now()
      if (now >= deadline || (pendingHit && now >= pendingHit.until)) return decide()
      if (pendingHit?.i === i) return
      // Incoming events can run before an overdue timer after an event loop stall.
      if (botShot && now >= botShot.at) {
        clearTimeout(botTimer)
        botThrow()
        if (target < 0) return
      }
      const early = now - opened < MIN_REACTION
      if (early || cell !== target) return miss(i, cell, early)
      hit(i, now)
    }
    g.quit = () => {
      if (done || seats[i] !== g) return
      seats[i] = null
      if (!seats[1 - i]) {
        done = true
        cancel()
        return
      }
      replaced = true
      if (target >= 0 && (pendingHit || Date.now() >= deadline)) return decide()
      if (target >= 0 && !shots[i]) bot(i)
      render()
    }
  })
  timer = setTimeout(pop, READY)
  render()
}
