import { stageFor, stages } from '../src/tree/stages.js'

// The same physical tree is used by the server, the player and stream spectators.
export const WORLD_TREE = Object.freeze({ seed: 30814134, species: 'fir', color: 'green' })

// Sky-high trees keep unlocking space after the last growth animation. The
// renderer stops adding whorls then, so don't shrink ornaments indefinitely.
const capacities = [12, 20, 32, 48, 72, 100]
const highStep = 440
const highPlaces = 10
const maximum = 150

function capacity(height) {
  const stage = stageFor(height)
  if (stage.next) return { limit: capacities[stage.index], next: stage.next }
  const steps = Math.floor((height - stages.at(-1).from) / highStep)
  const limit = Math.min(maximum, capacities.at(-1) + highPlaces * steps)
  return { limit, next: limit === maximum ? null : stage.from + highStep * (steps + 1) }
}

export const treeLimit = (height) => capacity(height).limit

export function treeSpace({ height, items }) {
  const { limit, next } = capacity(height)
  let count = 0
  for (const item of items) if (item.x != null) count++
  return { count, limit, next, full: count >= limit }
}
