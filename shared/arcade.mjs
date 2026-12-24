// The menu, round clock and payout guard all read the same limits.
// A duel has a separate countdown on each throw. Warm-up time never counts.
export const arcade = {
  memory: { seconds: 60, max: 30, goal: 8 },
  snow: { max: 32, rounds: 12 },
  snake: { seconds: 90, max: 36, goal: 10 },
  match: { seconds: 60, max: 30, goal: 72, moves: 12 },
  lights: { seconds: 75, max: 30, goal: 3 },
  catch: { seconds: 45, max: 32, goal: 32, gifts: 44 },
}
const medals = {
  memory: { ...arcade.memory, seconds: 38, moves: 15 },
  snow: { ...arcade.snow, goal: 8 },
  snake: { ...arcade.snake, seconds: 65 },
  match: { ...arcade.match, seconds: 45, goal: 84, moves: 10 },
  lights: { ...arcade.lights, seconds: 60 },
  catch: { ...arcade.catch, goal: 39 },
}

export const kinds = Object.keys(arcade)
export function medalCount(records) {
  return kinds.filter((kind) => records?.[kind]?.medal > 0).length
}
export const coinLimit = 150
export const coinWindow = 300_000
export const rulesFor = (kind, medal) => (medal ? medals : arcade)[kind]
