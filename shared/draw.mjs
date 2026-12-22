export const HOUR = 60 * 60 * 1000
export const HOURLY_COINS = 50

// The server draws in this order. A gift pays coins only if the bag is full.
const prize = 100
const wins = {
  coins: { chance: 8, coins: prize },
  gift: { chance: 3, coins: prize },
  jackpot: { chance: 1, coins: 500 },
}
const winChance = Object.values(wins).reduce((sum, entry) => sum + entry.chance, 0)
export const DRAW = {
  ...wins,
  miss: { chance: 100 - winChance, coins: 0 },
}
