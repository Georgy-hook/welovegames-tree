export const HOUR = 60 * 60 * 1000
export const HOURLY_COINS = 50

// A gift pays coins only if the bag is full.
const prize = 100
export const DRAW = {
  coins: { coins: prize },
  gift: { coins: prize },
  jackpot: { coins: 500 },
  miss: { coins: 0 },
}
