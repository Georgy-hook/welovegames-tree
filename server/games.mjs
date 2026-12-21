import { randomInt, randomUUID } from 'node:crypto'

const LIMIT = 150
const WINDOW = 300_000

// Exactly one active game per player, across all of their tabs.
export function attachGames(io, { player, reward }) {
  const games = new Map()
  const payments = new Map()
  let waiting = null

  function send(g, extra = {}) {
    g.socket.emit('game', {
      id: g.id,
      kind: g.kind,
      ...g.state,
      remaining: Math.max(0, g.deadline - Date.now()),
      ...extra,
    })
  }

  function remove(g) {
    clearTimeout(g.timer)
    if (waiting === g) waiting = null
    games.delete(g.pid)
  }

  function finish(g, result, score) {
    remove(g)
    const now = Date.now()
    const history = (payments.get(g.pid) ?? []).filter((p) => p.time > now - WINDOW)
    const balance = LIMIT - history.reduce((n, p) => n + p.amount, 0)
    const coins = Math.min(balance, score)
    if (coins) {
      try {
        reward(g.pid, coins)
      } catch (error) {
        console.error('Game reward failed', error)
        send(g, { result: 'failed', coins: 0 })
        return
      }
      history.push({ time: now, amount: coins })
      payments.set(g.pid, history)
      setTimeout(() => {
        if (payments.get(g.pid) === history) payments.delete(g.pid)
      }, WINDOW).unref()
    }
    send(g, { result, coins, capped: coins < score })
  }

  io.on('connection', (socket) => {
    const pid = socket.data.playerId
    const current = () => {
      const g = games.get(pid)
      if (g?.socket === socket) return g
    }
    function leave() {
      const g = current()
      if (!g) return
      remove(g)
      // A departing opponent is replaced in place, keeping scores and timers.
      g.quit?.()
    }
    socket.on('disconnect', leave)
    socket.on('game:leave', leave)
    socket.on('game:start', (kind) => {
      if (!['memory', 'snow', 'snake'].includes(kind)) return
      if (games.has(pid)) {
        socket.emit('game', { kind, result: 'busy', coins: 0 })
        return
      }
      const g = { id: randomUUID(), pid, socket, kind, state: {}, deadline: 0 }
      games.set(pid, g)
      if (kind === 'memory') memory(g)
      if (kind === 'snake') snake(g)
      if (kind === 'snow') {
        if (waiting) {
          const other = waiting
          waiting = null
          clearTimeout(other.timer)
          duel(other, g)
        } else {
          waiting = g
          g.state.searching = true
          g.deadline = Date.now() + 8000
          send(g)
          g.timer = setTimeout(() => {
            waiting = null
            duel(g, null)
          }, 8000)
        }
      }
    })
    socket.on('game:move', (id, move, turn) => {
      const g = current()
      if (g && id === g.id && Number.isInteger(move)) g.move?.(move, turn)
    })
  })

  function memory(g) {
    const deck = Array.from({ length: 16 }, (_, i) => 1 + (i % 8))
    for (let i = 15; i > 0; i--) {
      const j = randomInt(i + 1)
      ;[deck[i], deck[j]] = [deck[j], deck[i]]
    }
    const s = (g.state = { cards: Array(16).fill(0), pairs: 0, tries: 0 })
    let first = null
    let blocked = false
    let last = 0
    g.deadline = Date.now() + 60_000
    const expired = () => finish(g, 'timeout', s.pairs * 2)
    g.timer = setTimeout(expired, 60_000)
    send(g)
    g.move = (i) => {
      const now = Date.now()
      if (blocked || s.cards[i] !== 0 || now - last < 90 || now >= g.deadline) return
      last = now
      s.cards[i] = deck[i]
      if (first === null) first = i
      else {
        s.tries++
        const other = first
        first = null
        if (deck[other] === deck[i]) {
          if (++s.pairs === 8) return finish(g, 'win', 30)
        } else {
          blocked = true
          clearTimeout(g.timer)
          g.timer = setTimeout(
            () => {
              const left = g.deadline - Date.now()
              if (left <= 0) return expired()
              s.cards[other] = s.cards[i] = 0
              blocked = false
              send(g)
              g.timer = setTimeout(expired, left)
            },
            Math.min(650, g.deadline - now),
          )
        }
      }
      send(g, { blocked })
    }
  }

  function snake(g) {
    const s = (g.state = { body: [77, 76, 75], food: 57, dir: 1, count: 0 })
    const queue = []
    g.deadline = Date.now() + 92_000
    g.move = (dir) => {
      const prev = queue.at(-1) ?? s.dir
      if (dir >= 0 && dir < 4 && queue.length < 2 && dir % 2 !== prev % 2) queue.push(dir)
    }
    function step() {
      if (Date.now() >= g.deadline) return finish(g, 'timeout', 3 * s.count)
      s.dir = queue.shift() ?? s.dir
      const head = s.body[0]
      const x = ((head % 12) + [0, 1, 0, -1][s.dir] + 12) % 12
      const y = (Math.floor(head / 12) + [-1, 0, 1, 0][s.dir] + 12) % 12
      const next = y * 12 + x
      if (s.body.slice(0, -1).includes(next)) return finish(g, 'crash', 3 * s.count)
      s.body.unshift(next)
      if (s.food !== next) s.body.pop()
      else {
        s.food = -1
        if (++s.count === 10) return finish(g, 'win', 30)
        do s.food = randomInt(144)
        while (s.body.includes(s.food))
      }
      send(g)
      g.timer = setTimeout(step, 295 - 13 * s.count)
    }
    send(g)
    g.timer = setTimeout(step, 2000)
  }

  function duel(a, b) {
    const seats = [a, b]
    const scores = [0, 0]
    const names = seats.map((g) => g && player(g.pid).name)
    let turn = 0,
      target = -1,
      winner = null,
      hitCell = -1
    let timer, botTimer, opened
    const each = (fn) =>
      seats.forEach((g, i) => {
        if (g) fn(g, i)
      })

    function render(done = false) {
      each((g, i) => {
        g.state = {
          rival: seats[1 - i] ? names[1 - i] : null,
          mine: scores[i],
          theirs: scores[1 - i],
          turn,
          target,
          hitCell,
          hit: winner === null ? null : winner === i,
        }
        if (!done) return send(g)
        const lead = scores[i] - scores[1 - i]
        finish(g, lead === 0 ? 'draw' : lead > 0 ? 'win' : 'loss', scores[i] * 2 + (lead > 0 ? 8 : 0))
      })
    }

    function resolve(i) {
      clearTimeout(timer)
      clearTimeout(botTimer)
      if (i !== null) scores[i]++
      winner = i
      hitCell = i === null ? -1 : target
      target = -1
      render(turn === 12)
      if (turn < 12) timer = setTimeout(pop, randomInt(600, 1100))
    }
    function bot(i) {
      botTimer = setTimeout(() => resolve(i), randomInt(500, 1050))
    }
    function pop() {
      turn++
      winner = null
      hitCell = -1
      target = randomInt(9)
      opened = Date.now()
      render()
      timer = setTimeout(() => resolve(null), 1650)
      const empty = seats.indexOf(null)
      if (empty >= 0) bot(empty)
    }
    each((g, i) => {
      let attempted = 0
      g.move = (cell, round) => {
        if (target < 0 || turn !== round || attempted === turn || cell < 0 || cell > 8) return
        attempted = turn
        if (cell === target && Date.now() - opened >= 90) resolve(i)
        else send(g, { missed: true })
      }
      g.quit = () => {
        seats[i] = null
        if (!seats[1 - i]) {
          clearTimeout(timer)
          clearTimeout(botTimer)
        } else {
          render()
          if (target >= 0) bot(i)
        }
      }
    })
    render()
    timer = setTimeout(pop, 1900)
  }
}
