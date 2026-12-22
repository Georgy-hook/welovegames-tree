import { WORLD_TREE } from '../shared/ornaments.mjs'
import { growth } from '../src/tree/growth.js'
import { arrange, visiblePosition } from '../src/tree/layout.js'

// Validate against exactly the hooks shown in the browser, including the
// size for the new count. Moving an existing toy releases its own location.
export function branchPoint(tree, item, point) {
  const layout = arrange(tree.items, tree.height, item, growth(tree))
  const requested = visiblePosition(point, 1, 0, false)
  if (layout.blocked(requested)) return null
  const { x, y } = layout.nearest(requested)
  // When moving a toy, pin only neighbours that already had to relocate
  // after growth. Otherwise one may jump back to its newly freed old hook.
  return { x, y, repairs: layout.start ? layout.repairs : [] }
}

// Copies use the least crowded real hook, regardless of the contributor's
// private tree height, species or saved coordinates. Never retire a neighbour.
export function findRoom({ items, height }) {
  const model = growth({ ...WORLD_TREE, height })
  const { x, y } = arrange(items, height, { id: 'copy' }, model).suggest()
  return { x, y }
}
