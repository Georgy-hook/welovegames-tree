// Compare simple decision rules, not human win rates. Only the server
// handlers play. Fake wall time models steady input without a real socket.
import { mock } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { attachGames } from '../server/games.mjs'
import { match } from '../server/match.mjs'
import { memory } from '../server/memory.mjs'
import { coinWindow, kinds, rulesFor } from '../shared/arcade.mjs'
import { HINT as LIGHT_HINT, RESTORE, projectLamps } from '../shared/lights.mjs'
import { HINT, MISS_MS } from '../shared/memory.mjs'
import { choose, toggle } from './arcade-strategy.mjs'

const rounds = Number(process.argv[2] ?? 10000)
assert(Number.isInteger(rounds) && rounds >= 10 && rounds <= 100000)

// Identical per-game streams let several strategies face the same deals.
// Used by the offline benchmark only.
function draws(seed) {
  return (bound) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor((seed / 2 ** 32) * bound)
  }
}

function play(begin, medal, random, decide, pace, observe) {
  const start = Date.now()
  const g = { medal }
  let verdict
  begin(g, {
    random,
    send() {},
    finish(g, result, coins) {
      assert(!verdict)
      verdict = { won: result === 'win', coins, ms: Date.now() - start }
      clearTimeout(g.timer)
    },
  })
  let inputs = 0
  while (!verdict) {
    const s = g.state
    if (s.blocked) {
      mock.timers.tick(Math.min(MISS_MS, g.deadline - Date.now()))
      continue
    }
    const pick = decide(s)
    mock.timers.tick(Math.min(pace, g.deadline - Date.now()))
    if (!verdict) {
      g.move(pick, s.turn)
      observe?.(s)
    }
    assert(++inputs < 120)
  }
  return verdict
}

function tiles(seed, medal, strategy) {
  const pick = draws(seed + 200000)
  return play(
    match,
    medal,
    draws(seed),
    (s) => {
      const value = (c) => c.length * (s.allBonus || s.board[c[0]] === s.bonus ? 2 : 1)
      if (strategy === 'random') return s.choices[pick(s.choices.length)][0]
      if (strategy === 'request') return s.choices.find(([i]) => s.board[i] === s.bonus)[0]
      return s.choices.reduce((a, b) => (value(a) >= value(b) ? a : b))[0]
    },
    2400,
  )
}

function pairs(seed, medal, capacity) {
  const seen = new Map()
  const tried = new Set()
  const guess = draws(seed + 200000)
  return play(
    memory,
    medal,
    draws(seed),
    (s) => {
      // Keep only the most recent unpaired locations and faces.
      for (const i of seen.keys()) if (s.cards[i] && i !== s.first) seen.delete(i)
      const hidden = s.cards.flatMap((v, i) => (v ? [] : [i]))
      const known = hidden.find(
        (i) =>
          seen.has(i) &&
          (s.first != null
            ? seen.get(i) === s.cards[s.first]
            : hidden.some((j) => j !== i && seen.get(i) === seen.get(j))),
      )
      // Use the hint only for a pair that the player cannot recall.
      if (s.first != null && s.hint != null) return s.hint
      if (s.first != null && known == null && s.hintReady) return HINT
      const unknown = hidden.filter((i) => !seen.has(i))
      const pool = unknown.length ? unknown : hidden
      const choice = known ?? pool.find((i) => !tried.has(i)) ?? pool[guess(pool.length)]
      tried.add(choice)
      return choice
    },
    650,
    (s) => {
      for (let i = 0; i < s.cards.length; i++) {
        if (!s.cards[i] || s.cards.indexOf(s.cards[i]) !== s.cards.lastIndexOf(s.cards[i])) continue
        seen.delete(i)
        seen.set(i, s.cards[i])
      }
      while (seen.size > capacity) seen.delete(seen.keys().next().value)
    },
  )
}

// Prefer the most lit lamps after the next tap. The two profiles differ
// only in remembering up to three failed moves after restoring a board.
function lampPick(g, failed, seed) {
  if (g.hint != null) return g.hint
  if (g.canRestore) return RESTORE
  if (g.medal ? g.hintsLeft : g.hintAt == null || g.remaining <= g.hintAt) return LIGHT_HINT
  const counts = g.lamps.map((_, i) =>
    failed.includes(i) ? -1 : projectLamps(g, [i]).filter(Boolean).length,
  )
  const best = Math.max(...counts)
  const options = counts.flatMap((n, i) => (n === best ? [i] : []))
  return options[(seed + g.turn) % options.length]
}

// Check every idle game and sample the other four via public client packets.
// The server still draws its own courses, food, bot delays and lamp puzzles.
// No real socket, persistence or global replacement of the random source.
function sample(kind, medal, profile, seed) {
  const io = new EventEmitter()
  const socket = new EventEmitter()
  const payments = []
  attachGames(io, {
    player: () => ({ name: 'sample' }),
    reward: (_, coins) => payments.push(coins),
  })
  let packet
  socket.data = { playerId: 'sample' }
  socket.on('game', (g) => {
    packet = g
  })
  io.emit('connection', socket)
  const start = Date.now()
  const rules = rulesFor(kind, medal)
  const failed = []
  socket.emit('game:start', kind, seed, medal)
  const tick = (ms) => mock.timers.tick(ms)
  let steps = 0
  while (!packet.result) {
    assert(++steps <= 1000, 'No result: ' + kind + ' ' + profile)
    const g = packet
    const move = (cell, token = g.turn) => socket.emit('game:move', g.id, cell, token)
    if (profile === 'idle') {
      // Allow the bot to shoot before the target expires.
      tick(kind === 'snow' && g.target >= 0 ? Math.min(20, g.remaining) : g.remaining)
    } else if (kind === 'lights') {
      if (g.blocked) tick(Math.min(520, g.remaining))
      else {
        const delay = Math.min(2200, g.remaining)
        tick(delay)
        if (packet.result) continue
        const pick =
          profile === 'shortest'
            ? toggle(g)
            : lampPick({ ...g, remaining: g.remaining - delay }, failed, seed)
        move(pick)
        if (profile === 'remember 3' && pick < LIGHT_HINT) {
          if (packet.distance < g.distance) failed.length = 0
          else failed.push(pick)
          if (failed.length > 3) failed.shift()
        }
      }
    } else if (kind === 'snake') {
      const direction = choose(g, profile === 'direct' ? 1 : 0)
      if (direction != null) move(direction, g.ack + 1)
      tick(Math.min(g.remaining, g.remaining - g.nextRemaining))
      // The server holds a fatal straight step briefly for a late correction.
      if (packet === g) tick(100)
    } else if (kind === 'catch') {
      const row = g.rows[0]
      if (profile === 'parked' && !g.wave) move(g.lane, 1)
      if (row && profile === 'perfect') move(row.lane, g.ack + 1)
      if (row && profile === 'skip 1/5' && (row.kind === 'shield' || g.giftsLeft % 5))
        move(row.lane, g.ack + 1)
      tick(row ? g.remaining - rules.seconds * 1000 + row.at : g.remaining)
    } else if (g.searching || g.target < 0) tick(g.remaining)
    else {
      // Bound the timing error of the bot's earlier shot to one 10 ms step.
      for (let ms = 0; ms < profile && packet.target >= 0; ms += 10) tick(10)
      if (packet.target >= 0) move(g.target)
    }
  }
  const { result, coins, badge } = packet
  assert(['win', 'draw', 'loss', 'crash', 'timeout'].includes(result))
  assert.deepEqual(payments, coins ? [coins] : [])
  const won = result === 'win'
  assert.equal(badge, medal && won && (kind !== 'snow' || packet.mine >= rules.goal))
  if (profile === 'idle') {
    assert(!won)
    assert.equal(coins, 0)
  }
  if (profile === 'shortest' || profile === 'perfect') {
    assert(won)
    assert.equal(coins, rules.max)
    if (kind === 'catch') assert.equal(packet.caught, rules.gifts)
  }
  const ms = Date.now() - start
  tick(coinWindow)
  return { won, badge, coins, ms }
}

function report(kind, medal, profile, n, playRound) {
  const rules = rulesFor(kind, medal)
  let wins = 0,
    badges = 0,
    coins = 0,
    ms = 0
  for (let seed = 1; seed <= n; seed++) {
    const round = playRound(seed)
    assert(Number.isInteger(round.coins) && round.coins >= 0 && round.coins <= rules.max)
    assert(round.ms > 0)
    wins += Number(round.won)
    if (round.badge) badges++
    coins += round.coins
    ms += round.ms
  }
  const rate = (v) => ((100 * v) / n).toFixed(1) + '%'
  console.log(
    kind,
    medal ? 'medal' : 'normal',
    profile,
    'n=' + n,
    'win',
    rate(wins),
    ...(kind === 'snow' && medal ? ['badge', rate(badges)] : []),
    'mean',
    (ms / n / 1000).toFixed(1) + 's',
    (coins / n).toFixed(1),
    'coins',
  )
}

mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100000 })
try {
  for (const medal of [false, true]) {
    for (const kind of kinds) sample(kind, medal, 'idle', 1)
    const requested = new Uint8Array(rounds + 1)
    for (const strategy of ['random', 'request', 'max'])
      report('match', medal, strategy, rounds, (seed) => {
        const run = tiles(seed, medal, strategy)
        if (strategy === 'request') {
          requested[seed] = Number(run.won)
          if (!medal) assert(run.won)
        }
        if (strategy === 'max') assert(requested[seed] || run.won, 'No winning line for deal ' + seed)
        return run
      })
    for (const capacity of [2, 3, 4, 6])
      report('memory', medal, 'capacity ' + capacity, rounds, (seed) => pairs(seed, medal, capacity))
    for (const [kind, profiles] of Object.entries({
      catch: ['parked', 'skip 1/5', 'perfect'],
      lights: ['greedy', 'remember 3', 'shortest'],
      snow: [430, 650, 750],
      snake: ['direct', 'careful'],
    })) {
      for (const profile of profiles)
        report(kind, medal, kind === 'snow' ? profile + 'ms' : profile, Math.min(500, rounds), (seed) =>
          sample(kind, medal, profile, seed),
        )
    }
  }
} finally {
  mock.timers.reset()
}
