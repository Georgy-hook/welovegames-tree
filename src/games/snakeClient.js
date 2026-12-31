import { snakeSimulation } from '../../shared/snakeRound.mjs'

// Only the first board and the receipt come from the network. The local
// clock never depends on packet latency, React renders or the frame rate.
export function playSnake(initial, start, publish, submit, clock = performance) {
  const { id, request, medal, snakeSeed } = initial
  const sim = snakeSimulation(medal, snakeSeed)
  const turns = []
  let timer
  let stopped = false
  let sentTick = 0

  function stop() {
    stopped = true
    clearTimeout(timer)
  }

  function schedule() {
    timer = setTimeout(advance, Math.max(1, Math.ceil(start + sim.next - clock.now())))
  }

  function advance(dir, token) {
    if (stopped) return
    const next = sim.next
    sim.advance(Math.floor(clock.now() - start))
    const s = sim.state
    if (
      token &&
      !sim.result &&
      turns.length < 1024 &&
      token.tick >= s.tick &&
      token.tick <= s.tick + 3 &&
      token.seq > s.ack
    ) {
      turns.push([sim.time, dir, token.seq, token.tick])
      sim.move(dir, token)
    }
    if (sim.result) {
      stop()
      submit(turns, sim.time)
      return
    }
    // Key presses normally keep the pending timer. A last-moment rescue can
    // commit a step immediately. Publish only the latest frame after a stall.
    if (!token || next !== sim.next) {
      clearTimeout(timer)
      schedule()
    }
    if (sentTick === s.tick) return
    sentTick = s.tick
    publish({
      id,
      request,
      medal,
      kind: 'snake',
      ...s,
      body: s.body.slice(),
      queued: s.queued.slice(),
      power: s.power && { ...s.power },
      remaining: sim.duration - sim.time,
    })
  }

  schedule()
  return { end: start + sim.duration, turn: advance, stop }
}
