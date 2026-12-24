// Compare simple decision rules, not human win rates. Only the server
// handlers play. Fake wall time models steady input without a real socket.
import { mock } from 'node:test'
import assert from 'node:assert/strict'
import { match } from '../server/match.mjs'
import { memory } from '../server/memory.mjs'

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
  const g = { medal }
  let verdict
  begin(g, {
    random,
    send() {},
    finish(g, result) {
      assert(!verdict)
      verdict = result
      clearTimeout(g.timer)
    },
  })
  let inputs = 0
  while (!verdict) {
    const s = g.state
    if (s.blocked) {
      mock.timers.tick(560)
      continue
    }
    const pick = decide(s)
    mock.timers.tick(pace)
    if (!verdict) {
      g.move(pick, s.turn)
      observe?.(s)
    }
    assert(++inputs < 120)
  }
  mock.timers.tick(65000)
  return verdict === 'win'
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
      if (s.first != null && known == null && s.hintReady) return 16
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

mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100000 })
try {
  const rate = (n) => Math.round((1000 * n) / rounds) / 10 + '%'
  for (const medal of [false, true]) {
    const results = { random: 0, request: 0, max: 0 }
    for (let i = 1; i <= rounds; i++) {
      const request = tiles(i, medal, 'request')
      const best = tiles(i, medal, 'max')
      assert(request || best, 'No winning line for deal ' + i)
      if (!medal) assert(request)
      results.request += Number(request)
      results.max += Number(best)
      results.random += Number(tiles(i, medal, 'random'))
    }
    console.log(
      'match',
      medal ? 'medal' : 'normal',
      rounds,
      'solvable;',
      Object.entries(results)
        .map(([k, v]) => k + ' ' + rate(v))
        .join(', '),
    )
    for (const capacity of [2, 3, 4, 6]) {
      let wins = 0
      for (let i = 1; i <= rounds; i++) wins += Number(pairs(i, medal, capacity))
      console.log('memory', medal ? 'medal' : 'normal', rounds, 'capacity', capacity, 'win', rate(wins))
    }
  }
} finally {
  mock.timers.reset()
}
