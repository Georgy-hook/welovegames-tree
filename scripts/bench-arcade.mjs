// node scripts/bench-arcade.mjs --players 300 --seconds 95
// Includes bot decisions and JSON encoding in the same event loop as attachGames.
// Add --network for real loopback WebSockets with an isolated in-memory store.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { attachGames } from '../server/games.mjs'
import { coinLimit, kinds, rulesFor } from '../shared/arcade.mjs'
import { choose } from './arcade-strategy.mjs'

const { values } = parseArgs({
  options: {
    network: { type: 'boolean', default: false },
    phone: { type: 'boolean', default: false },
    players: { type: 'string', default: '300' },
    seconds: { type: 'string', default: '15' },
  },
})
const count = Number(values.players)
const seconds = Number(values.seconds)
if (values.phone)
  assert(
    values.network && count > 1 && seconds >= 60,
    '--phone needs --network, at least 2 players and at least 60 seconds',
  )
assert(Number.isSafeInteger(count) && count > 0, 'Expected --players N (positive integer)')
assert(
  Number.isSafeInteger(seconds) && seconds > 0 && seconds * 1000 <= 2 ** 31 - 1,
  'Expected --seconds N (positive integer within timer range)',
)

const outcomes = {
  memory: ['win', 'loss', 'timeout'],
  snow: ['win', 'loss', 'draw'],
  snake: ['win', 'crash', 'timeout'],
  match: ['win', 'loss', 'timeout'],
  lights: ['win', 'timeout'],
  catch: ['win', 'timeout'],
}
assert.deepEqual([...kinds].sort(), Object.keys(outcomes).sort(), 'Missing benchmark scenario')
const games = Object.fromEntries(
  kinds.map((kind) => [
    kind,
    {
      players: 0,
      starts: 0,
      medalStarts: 0,
      badges: 0,
      inputs: 0,
      events: 0,
      jsonBytes: 0,
      finished: 0,
      rewards: 0,
      coins: 0,
      capped: 0,
      results: {},
    },
  ]),
)

const failure = Promise.withResolvers()
const fail = failure.reject
async function wait(promise, stage) {
  const timeout = setTimeout(() => fail(Error('Timeout awaiting ' + stage)), 30_000)
  try {
    return await Promise.race([promise, failure.promise])
  } finally {
    clearTimeout(timeout)
  }
}

function localClients() {
  const io = new EventEmitter()
  const paid = new Map()
  attachGames(io, {
    player: (name) => ({ name }),
    reward(pid, coins) {
      assert(!paid.has(pid), 'Duplicate reward')
      assert(Number.isSafeInteger(coins) && coins > 0)
      paid.set(pid, coins)
    },
  })
  return Array.from({ length: count }, (_, index) => {
    const pid = 'bot-' + index
    const socket = new EventEmitter()
    socket.data = { playerId: pid }
    io.emit('connection', socket)
    return {
      socket,
      checkReward(coins) {
        assert.equal(coins, paid.get(pid) ?? 0, 'Reward mismatch for ' + pid)
        paid.delete(pid)
      },
      checkBalance() {
        assert(!paid.has(pid), 'Unreported reward for ' + pid)
      },
    }
  })
}

function checkOutcome(g) {
  const { kind, medal, result, coins, wallet } = g
  const { goal, max, moves } = rulesFor(kind, medal)
  assert(outcomes[kind].includes(result), kind + ' unexpected result ' + result)
  if (kind === 'snow') {
    assert.equal(result, g.mine > g.theirs ? 'win' : g.mine === g.theirs ? 'draw' : 'loss')
  } else {
    const progress = {
      memory: g.pairs,
      snake: g.count,
      match: g.score,
      lights: g.cleared,
      catch: g.caught,
    }
    assert.equal(result === 'win', progress[kind] >= goal, kind + ' goal mismatch')
    if (result === 'loss') assert.equal(g.turn, moves, kind + ' move limit mismatch')
  }
  assert.equal(g.badge, medal && result === 'win' && (kind !== 'snow' || g.mine >= goal))
  assert(Number.isSafeInteger(coins) && coins >= 0 && coins <= max, kind + ' invalid reward')
  assert(wallet.reduce((sum, [, amount]) => sum + amount, 0) <= coinLimit, 'Wallet exceeded limit')
  if (coins) assert.equal(wallet.at(-1)?.[1], coins, kind + ' wallet mismatch')
}

let stopping = false
function connect({ socket, checkReward, checkBalance }, index) {
  const kind = kinds[index % kinds.length]
  const stats = games[kind]
  const seat = stats.players++
  const ready = Promise.withResolvers()
  let timer,
    id,
    seen,
    seq,
    medal,
    request = 0,
    finished = 0,
    earned = 0
  function start() {
    stats.starts++
    medal = (seat + request) % 2 === 1
    if (medal) stats.medalStarts++
    seen = []
    seq = 0
    id = null
    socket.emit('game:start', kind, ++request, medal)
    return ready.promise
  }
  function receive(g) {
    clearTimeout(timer)
    stats.events++
    stats.jsonBytes += Buffer.byteLength(JSON.stringify(g))
    assert.equal(g.kind, kind)
    assert.equal(g.request, request)
    assert.equal(g.medal, medal)
    assert(request > finished, kind + ' sent a packet after completion')
    assert(g.id, kind + ' missing id: ' + g.result)
    id ??= g.id
    assert.equal(g.id, id)
    ready.resolve()
    if (g.result != null) {
      checkOutcome(g)
      checkReward?.(g.coins)
      earned += g.coins
      if (g.coins) stats.rewards++
      if (g.badge) stats.badges++
      stats.coins += g.coins
      if (g.capped) stats.capped++
      stats.results[g.result] = (stats.results[g.result] ?? 0) + 1
      stats.finished++
      finished++
      if (!stopping) timer = setTimeout(start, 350)
      return
    }
    if (stopping) return
    const move = choose(g, seat, seen)
    if (move == null) return
    const token = kind === 'catch' || kind === 'snake' ? ++seq : g.turn
    assert(Number.isInteger(move) && Number.isSafeInteger(token))
    const jitter = (seat * 137 + (g.turn ?? seq) * 73 + request * 29) % 211
    const delay = kind === 'snake' ? 65 + (jitter % 95) : kind === 'snow' ? 165 + jitter : 285 + jitter
    timer = setTimeout(() => {
      stats.inputs++
      socket.emit('game:move', id, move, token)
    }, delay)
  }
  function packet(g) {
    try {
      receive(g)
    } catch (error) {
      fail(error)
    }
  }
  const echo = (ack) => ack()
  socket.on('game:echo', echo)
  socket.on('game', packet)
  return {
    start,
    drain() {
      clearTimeout(timer)
      // Ordered reply after leave includes any in-flight final packets and
      // state updates. One socket per account, so no cross-tab wallet push.
      socket.emit('game:leave', request)
      const reply = new Promise((resolve) => socket.once('game:wallet', resolve))
      socket.emit('game:balance')
      return reply
    },
    verify() {
      assert(id, kind + ' missing start response')
      if (seconds > 92) assert(finished, kind + ' received no final result')
      checkBalance(earned)
    },
    stop() {
      clearTimeout(timer)
      socket.off('game', packet)
      socket.off('game:echo', echo)
      if (!values.network) socket.emit('disconnect')
    },
  }
}

const lag = monitorEventLoopDelay({ resolution: 1 })
async function run(clients, connectMs, viewer) {
  const bots = clients.map(connect)
  const controller = new AbortController()
  lag.enable()
  const started = performance.now()
  try {
    await wait(Promise.all(bots.map((bot) => bot.start())), 'first games')
    const ready = performance.now()
    const [, phoneResult] = await Promise.race([
      Promise.all([sleep(seconds * 1000, undefined, { signal: controller.signal }), viewer?.play()]),
      failure.promise,
    ])
    stopping = true
    lag.disable()
    const end = performance.now()
    await wait(Promise.all(bots.map((bot) => bot.drain())), 'balance replies')
    for (const bot of bots) bot.verify()
    report((end - started) / 1000, connectMs, Math.round(ready - started), phoneResult)
  } finally {
    controller.abort()
    stopping = true
    lag.disable()
    for (const bot of bots) bot.stop()
  }
}

function report(elapsed, connectMs, firstGamesMs, phone) {
  const totals = {}
  for (const key of Object.keys(games.memory)) {
    if (key !== 'results') totals[key] = Object.values(games).reduce((n, g) => n + g[key], 0)
  }
  const ms = (ns) => +(ns / 1e6).toFixed(2)
  console.log(
    JSON.stringify(
      {
        transport: values.network ? 'websocket' : 'EventEmitter',
        connectMs,
        firstGamesMs,
        seconds: +elapsed.toFixed(3),
        balancesVerified: values.network ? count : undefined,
        // In mixed runs the automated population is reported separately from
        // the one live browser so packet counts and balance totals remain clear.
        ...(phone && { connections: count, phone }),
        totals,
        games,
        eventsPerSecond: Math.round(totals.events / elapsed),
        jsonBytesPerSecond: Math.round(totals.jsonBytes / elapsed),
        eventLoopDelayMs: {
          resolutionMs: 1,
          samples: lag.count,
          p95: ms(lag.percentile(95)),
          p99: ms(lag.percentile(99)),
          max: ms(lag.max),
        },
      },
      null,
      2,
    ),
  )
}

if (values.network) {
  const { withNetwork } = await import('./arcade-clients.mjs')
  await withNetwork(count - Number(values.phone), run, fail, wait, values.phone)
} else await run(localClients())
