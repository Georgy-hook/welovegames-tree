import { discoveryCount } from './discoveries.mjs'

// A spark comes from a distinct discovery, never a repeated action, payment or date.
// Five of the seven existing finds are sufficient, in any order.
export const lanterns = Object.freeze(
  [
    { key: 'berry', goal: 1, ru: 'Рябина', en: 'Rowan' },
    { key: 'ice', goal: 2, ru: 'Ледяная звезда', en: 'Ice star' },
    { key: 'aurora', goal: 2, ru: 'Северное сияние', en: 'Aurora' },
  ].map(Object.freeze),
)
export const defaultLights = 'honey'
export const sparkLimit = lanterns.reduce((n, item) => n + item.goal, 0)

export function lanternLevel(tree, index) {
  const count = tree?.clearing?.[index]
  return Number.isSafeInteger(count) ? Math.min(lanterns[index].goal, Math.max(0, count)) : 0
}

export function clearingStatus(tree) {
  const levels = lanterns.map((_, i) => lanternLevel(tree, i))
  const spent = levels.reduce((n, level) => n + level, 0)
  const earned = Math.min(sparkLimit, discoveryCount(tree))
  return { levels, earned, spent, available: Math.max(0, earned - spent) }
}

// When the bag is empty, prefer a partly filled lantern that a single
// tap can finish. Offer a specific action, never spend on the player's behalf.
export function readyLantern(tree) {
  const { levels, available } = clearingStatus(tree)
  if (!available) return null
  const ready = lanterns.filter(({ goal }, i) => goal - levels[i] === 1)
  return (ready.find(({ goal }) => goal > 1) ?? ready[0])?.key ?? null
}

// This is a read-only projection until the server accepts one explicit action.
// Check the previously displayed count so two tabs can't fill two slots with one intent.
export function lightClearing(player, action) {
  const { type, key, before } = action
  const index = lanterns.findIndex((item) => item.key === key)
  if (type === 'lights') {
    if (key !== defaultLights && (index < 0 || lanternLevel(player, index) < lanterns[index].goal))
      return null
    return { lights: key }
  }
  if (type !== 'kindle' || index < 0) return null
  const { levels, available } = clearingStatus(player)
  if (!available || levels[index] !== before || before >= lanterns[index].goal) return null
  levels[index]++
  return levels[index] === lanterns[index].goal
    ? { clearing: levels, lights: key, food: player.food + 1 }
    : { clearing: levels }
}
