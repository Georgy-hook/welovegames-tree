import { randomInt } from 'node:crypto'
import { arcade, rulesFor } from '../shared/arcade.mjs'
import { catchWindow, sledPosition, steerSled } from '../shared/catch.mjs'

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

  let slide = steerSled(null, s.lane, Date.now())
  let contact

  // Sample the old trajectory before replacing it and once at the cutoff.
  // This also works when the event loop skips over the entire contact window.
  function sample(row, now) {
    const rim = start + row.at - catchWindow
    if (now < rim) return
    const reach = Number(row.kind === 'gift' && s.shield > 0)
    if (!contact) {
      const x = sledPosition(slide, rim)
      // A tie goes to the lane we're moving towards. Math.ceil just past
      // the left midpoint yields -0, which differs from the wire value 0.
      const lane = slide.to < x ? Math.max(0, Math.ceil(x - 0.5)) : Math.round(x)
      contact = { lane, origin: lane, active: s.ack > 0 }
    }
    // Keep a catch even if the player immediately steers for the next row.
    // A late correction must actually reach the selected lane. Only a slide
    // already underway at contact may complete a longer crossing.
    if (Math.abs(contact.lane - row.lane) <= reach) return
    if (slide.start > rim && Math.abs(slide.to - contact.origin) > 1) return
    if (Math.abs(sledPosition(slide, now) - slide.to) > 0.5) return
    const caught = Math.abs(slide.to - row.lane) <= reach
    const dodged = row.snow.includes(contact.lane) && !row.snow.includes(slide.to)
    if (caught || dodged) {
      contact.lane = slide.to
      contact.active = s.ack > 0
    }
  }

  function resolve(row) {
    sample(row, start + row.at)
    const { lane, active } = contact
    contact = null
    const before = s.earned
    const distance = Math.abs(row.lane - lane)
    const protectedRow = s.shield > 0
    if (protectedRow) s.shield--
    if (row.kind === 'gift') s.giftsLeft--
    if (row.kind === 'shield' && !distance) {
      s.shield = 3
      s.event = 'shield'
    } else if (row.kind === 'gift' && active && distance <= Number(protectedRow)) {
      s.caught++
      s.best = Math.max(s.best, ++s.streak)
      const bonus = s.streak % 4 === 0
      s.earned = Math.min(max, s.earned + (s.caught % 2) + Number(bonus))
      s.event = bonus ? 'bonus' : 'gift'
    } else if (!protectedRow && row.snow.includes(lane)) {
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
    s.landed = lane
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
    sample(s.rows[0], now)
    if (lane !== s.lane) slide = steerSled(slide, lane, now)
    s.lane = lane
    s.ack = seq
    if (contact && lane === contact.lane) contact.active = true
  }
  step()
}
