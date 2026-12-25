import { WORLD_TREE } from '../shared/ornaments.mjs'
import { growth } from '../src/tree/growth.js'
import { rememberPlacement } from '../src/tree/perches.js'
import { arrange, visiblePosition } from '../src/tree/layout.js'

// Validate against exactly the hooks shown in the browser, including the
// size for the new count. Moving an existing toy releases its own location.
export function branchPoint(tree, item, point) {
  const layout = arrange(tree.items, tree.height, item, growth(tree, { lights: false }))
  const requested = visiblePosition(point, 1, 0, false)
  if (layout.blocked(requested)) return null
  const { x, y } = layout.nearest(requested)
  // When moving a toy, pin only neighbours that already had to relocate
  // after growth. Otherwise one may jump back to its newly freed old hook.
  return { x, y, repairs: layout.start ? layout.repairs : [] }
}

// Only height, species and crown move the hooks of the fixed world seed.
// Changes to color, secondary and tips can reuse the geometry and its
// WeakMap projections. Always repack against the live decorations.
let worldModel
const incoming = { id: Symbol('copy') }

// Copies use the least crowded real hook, regardless of the contributor's
// private tree height, species or saved coordinates. Never retire a neighbour.
export function findRoom({ items, height, genome }) {
  const species = genome?.species ?? WORLD_TREE.species
  const crown = genome?.crown
  if (
    !worldModel ||
    worldModel.height !== height ||
    worldModel.species !== species ||
    worldModel.crown !== crown
  ) {
    if (worldModel && worldModel.height !== height) rememberPlacement(worldModel)
    worldModel = growth({ ...WORLD_TREE, height, species, crown }, { lights: false })
  }
  const { x, y } = arrange(items, height, incoming, worldModel).suggest()
  return { x, y }
}
