import { randomInt } from 'node:crypto'
import { snakeSimulation } from '../shared/snakeRound.mjs'

const grace = 15_000
const clockSlop = 25
const maxTurns = 1024

// Only directions and timing cross the wire. Recreate every position, pickup
// and the result from the server's own seed, once per finished game.
function replay(sim, turns, elapsed) {
  if (!Array.isArray(turns) || turns.length > maxTurns) return false
  let lastSeq = 0
  for (const turn of turns) {
    if (!Array.isArray(turn) || turn.length !== 4) return false
    for (const value of turn) if (!Number.isSafeInteger(value)) return false
    const [at, dir, seq, tick] = turn
    if (at < sim.time || at > elapsed || dir < 0 || dir > 3 || seq <= lastSeq || tick < 1) return false
    sim.advance(at)
    if (sim.result || tick < sim.state.tick || tick > sim.state.tick + 3) return false
    sim.move(dir, { seq, tick })
    lastSeq = seq
  }
  sim.advance(elapsed)
  return sim.result !== null && sim.time === elapsed
}

export function startLocalSnake(g, { send, finish, random = randomInt }) {
  const seed = random(0x100000000)
  const sim = snakeSimulation(g.medal, seed)
  const started = Date.now()
  g.deadline = started + sim.duration
  // Keep the published start separate from the two arrays mutated by replay.
  // A rejected receipt must never expose an unverified, half-played board.
  g.state = { ...sim.state, body: sim.state.body.slice(), queued: [], snakeSeed: seed }
  const fail = () => finish(g, 'failed', 0)
  g.timer = setTimeout(fail, sim.duration + grace)
  g.verifySnake = (turns, elapsed) => {
    g.verifySnake = null
    // A delayed timer on a busy server must not extend the submission window.
    const age = Date.now() - started
    if (
      !Number.isSafeInteger(elapsed) ||
      elapsed < 0 ||
      elapsed > sim.duration ||
      age + clockSlop < elapsed ||
      age - elapsed > grace ||
      age >= sim.duration + grace ||
      !replay(sim, turns, elapsed)
    )
      return fail()
    // Keep the original deadline. Ranking still uses server time at settlement.
    g.state = sim.state
    finish(g, sim.result, sim.score)
  }
  send(g)
}
