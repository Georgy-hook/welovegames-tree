// The socket consumes ordered world updates before React paints them.
// Never use the visible tree (it may be a preview or a different account).
const worlds = new WeakMap()

export function rememberWorld(socket, items) {
  worlds.set(socket, items)
}

export function indexedItems(socket) {
  return worlds.get(socket)
}
