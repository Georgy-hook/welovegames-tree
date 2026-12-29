import { arcade, coinLimit, rulesFor } from '../../shared/arcade.mjs'
import { motionAllowed } from '../motion.js'
import { MISS_MS } from '../../shared/memory.mjs'
import { lightsFinishTime } from './lightsFeedback.js'

// The closest possible next meal is three steps away. A longer snake
// needs more time to carry the face, up to that next bite.
export function swallowTime({ body, interval }) {
  return Math.min(450 + 24 * body.length, interval * 3 - 15)
}

// All times are visual holds after settlement, never part of a timed record.
// Gift catch already leaves 400 ms after its last scheduled landing.
export function finishTime(g, contactDelay = 0) {
  switch (g.kind) {
    case 'snake':
      return contactDelay + (motionAllowed() && g.grew ? swallowTime(g) + 60 : 110)
    case 'memory':
      if (g.memoryFx?.outcome === 'miss') return motionAllowed() ? MISS_MS : 340
      return motionAllowed() ? 620 : 410
    case 'lights':
      return g.lightFx?.wave ? lightsFinishTime : 390
    case 'match':
      return g.matchFx ? g.matchFx.duration + 80 : 290
    case 'snow':
      // Let either player's last impact and its short tail finish before
      // the result cue replaces them. A missed final target needs no hold.
      return g.hit || (g.hitCell ?? -1) >= 0 ? 600 : 0
    default:
      return 0
  }
}

// The medal target in a duel is a score. A normal duel only needs a lead,
// so it has no fixed target to count down to.
export function roundProgress(g) {
  const { goal } = rulesFor(g.kind, g.medal)
  if (!goal) return null
  const field = {
    memory: 'pairs',
    snake: 'count',
    match: 'score',
    catch: 'caught',
    lights: 'cleared',
    snow: 'mine',
  }[g.kind]
  const value = Math.max(0, Math.min(g[field] ?? 0, goal))
  return { value, goal, left: goal - value }
}

export function nextReward(entries, time) {
  let left = coinLimit
  let next = 0,
    refund = 0
  for (const [at, coins] of entries) {
    if (at <= time) continue
    left -= coins
    if (!next || at < next) {
      next = at
      refund = coins
    } else if (at === next) refund += coins
  }
  return { left, next, refund }
}

// A reward animation should show what can still be paid for this run,
// including partial gains and protected coins after a snowball.
export function rewardChange(total, delta, left) {
  return Math.min(total, left) - Math.min(total - delta, left)
}

export function recordLabel(kind, value, t) {
  if (kind === 'snow') return value + '/12'
  if (kind === 'catch') return value + '/' + arcade.catch.gifts
  if (kind === 'match')
    return (
      value +
      (value === 1 ? t(' ход', ' move') : value < 5 ? t(' хода', ' moves') : t(' ходов', ' moves'))
    )
  const seconds = (value / 1000).toFixed(2)
  return t(seconds.replace('.', ',') + ' с', seconds + 's')
}

// Transport latency is useful for same-frame packets. A parked tab or a
// delayed acknowledgement may instead be seconds old. Estimate its age
// using the game's synchronized clock, then run only on monotonic time.
export function payoutDeadlines(list, received, latency, stamp, serverNow) {
  const age = Math.max(
    latency || 0,
    Number.isFinite(stamp) && Number.isFinite(serverNow) ? serverNow - stamp : 0,
  )
  return list
    .filter(([remaining]) => remaining > age)
    .map(([remaining, amount]) => [received + remaining - age, amount])
}
