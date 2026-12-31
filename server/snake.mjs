import { randomInt } from 'node:crypto'
import { runSnake } from '../shared/snakeRound.mjs'

// Keep existing clients on the live server clock, including event-loop delays.
export function snake(g, { send, finish, random = randomInt }) {
  runSnake(g, { send, finish, random, now: Date.now, schedule: setTimeout, cancel: clearTimeout })
}
