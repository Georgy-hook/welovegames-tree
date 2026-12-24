import { randomInt } from 'node:crypto'
import { arcade, rulesFor } from '../shared/arcade.mjs'

const shields = [5, 17, 29, 41]
const waves = arcade.catch.gifts + shields.length
const lanes = [0, 1, 2, 3, 4]
const pick = (items) => items[randomInt(items.length)]

function course(duration) {
  let previous = 2
  return Array.from({ length: waves }, (_, i) => {
    // Smooth ramp from 1.2 s between catches to 0.6 s. Reserve the final
    // 400 ms for feedback. Short gaps never ask for long crossings.
    const progress = i / (waves - 1)
    const at = Math.round(2100 + (duration - 2500) * progress + 14500 * progress * (1 - progress))
    const fall = Math.round(2100 - 850 * progress)
    const range = i < 3 ? 1 : i < 12 || i >= 33 ? 2 : 3
    const lane = pick(lanes.filter((x) => x !== previous && Math.abs(x - previous) <= range))
    const kind = shields.includes(i) ? 'shield' : 'gift'
    const snow = []
    const count = i < 2 ? 0 : i < 14 ? 1 : i < 32 ? 2 : 3
    while (snow.length < count) {
      // Frequent snow on the old lane rewards moving off a previous catch.
      snow.push(
        !snow.length && randomInt(2)
          ? previous
          : pick(lanes.filter((x) => x !== lane && !snow.includes(x))),
      )
    }
    previous = lane
    return { at, fall, lane, kind, snow }
  })
}

export function catchRun(g, { send, finish }) {
  const { seconds, max, goal } = rulesFor('catch', g.medal)
  const duration = seconds * 1000
  const start = Date.now() + 3000
  g.deadline = start + duration
  const rows = course(duration)
  const s = (g.state = {
    lane: 2,
    ack: 0,
    wave: 0,
    rows: [],
    caught: 0,
    giftsLeft: arcade.catch.gifts,
    streak: 0,
    best: 0,
    hits: 0,
    shield: 0,
    earned: 0,
    event: null,
    delta: 0,
    risk: false,
  })

  function resolve(row) {
    const before = s.earned
    const distance = Math.abs(row.lane - s.lane)
    const protectedRow = s.shield > 0
    if (protectedRow) s.shield--
    if (row.kind === 'gift') s.giftsLeft--
    if (row.kind === 'shield' && !distance) {
      s.shield = 3
      s.event = 'shield'
    } else if (row.kind === 'gift' && s.ack > 0 && distance <= Number(protectedRow)) {
      s.caught++
      s.best = Math.max(s.best, ++s.streak)
      const bonus = s.streak % 4 === 0
      s.earned = Math.min(max, s.earned + (s.caught % 2) + Number(bonus))
      s.event = bonus ? 'bonus' : 'gift'
    } else if (!protectedRow && row.snow.includes(s.lane)) {
      // Bank one coin per four gifts, even through the hardest part of the run.
      s.earned = Math.max(Math.floor(s.caught / 4), s.earned - 1)
      s.hits++
      s.streak = 0
      s.event = 'snow'
    } else {
      if (row.kind === 'gift') s.streak = 0
      s.event = 'miss'
    }
    s.delta = s.earned - before
    s.landed = s.lane
    s.wave++
  }

  // Judge on absolute server time, including if input beats an overdue
  // timer out of the event loop. Never replay a burst of stale snapshots.
  function step() {
    const now = Date.now()
    while (s.wave < waves && start + rows[s.wave].at <= now) resolve(rows[s.wave])
    s.rows = rows.slice(s.wave, s.wave + 3)
    s.risk = !!s.rows[0]?.snow.length && !s.shield && s.earned > Math.floor(s.caught / 4)
    if (now >= g.deadline) return finish(g, s.caught >= goal ? 'win' : 'timeout', s.earned)
    send(g)
    const next = s.rows.length ? start + s.rows[0].at : g.deadline
    g.timer = setTimeout(step, Math.max(0, next - Date.now()))
  }

  g.move = (lane, seq) => {
    if (!lanes.includes(lane) || !Number.isSafeInteger(seq) || seq <= s.ack) return
    const now = Date.now()
    if (!s.rows.length || now >= g.deadline) return
    if (now >= start + s.rows[0].at) {
      clearTimeout(g.timer)
      step()
      if (!s.rows.length) return
    }
    // A valid first command can explicitly select the starting lane.
    s.lane = lane
    s.ack = seq
  }
  step()
}
