import { randomInt } from 'node:crypto'

const size = 12
const wrap = (n) => (n + size) % size
const x = (cell) => cell % size
const y = (cell) => Math.floor(cell / size)

function foodSpot(body) {
  // Avoid dropping a snack under the snake or right in front of its nose.
  const distance = (a, b) => Math.min(wrap(a - b), wrap(b - a))
  const [head] = body
  const options = []
  for (let i = 0; i < size * size; i++) {
    if (body.includes(i)) continue
    const steps = distance(x(i), x(head)) + distance(y(i), y(head))
    if (steps >= 3 && steps <= 9) options.push(i)
  }
  return options[randomInt(options.length)]
}

export function snake(g, { send, finish }) {
  const s = (g.state = {
    body: [77, 76, 75, 74, 73],
    food: 57,
    dir: 1,
    count: 0,
    level: 1,
    interval: 295,
    value: 3,
    earned: 0,
    tick: 0,
  })
  const queue = []
  g.deadline = Date.now() + 92_000
  g.move = (dir) => {
    const prev = queue.at(-1) ?? s.dir
    if (Number.isInteger(dir) && dir >= 0 && dir < 4 && queue.length < 2 && dir % 2 !== prev % 2)
      queue.push(dir)
  }

  function step() {
    if (Date.now() >= g.deadline) return finish(g, 'timeout', s.earned)
    s.dir = queue.shift() ?? s.dir
    const [head] = s.body
    const col = wrap(x(head) + [0, 1, 0, -1][s.dir])
    const row = wrap(y(head) + [-1, 0, 1, 0][s.dir])
    const next = row * size + col
    // Moving onto the outgoing tip is safe: it leaves on the same tick.
    if (s.body.slice(0, -1).includes(next)) return finish(g, 'crash', s.earned)
    s.previousTail = s.body.at(-1)
    s.grew = s.food === next
    s.body.unshift(next)
    s.tick++
    if (s.food !== next) s.body.pop()
    else {
      s.lastFood = next
      s.food = -1
      s.earned += s.value
      if (++s.count === 10) return finish(g, 'win', s.earned)
      s.level = s.count >= 7 ? 3 : s.count >= 3 ? 2 : 1
      s.interval = [295, 255, 215][s.level - 1]
      s.value = (s.count + 1) % 3 === 0 ? 5 : 3
      s.food = foodSpot(s.body)
    }
    send(g)
    g.timer = setTimeout(step, Math.min(s.interval, Math.max(0, g.deadline - Date.now())))
  }
  send(g)
  g.timer = setTimeout(step, 2000)
}
