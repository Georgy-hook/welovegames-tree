import { arcade, coinLimit } from '../../shared/arcade.mjs'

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
