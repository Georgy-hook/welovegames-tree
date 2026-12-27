import { matches } from './directory.js'

// The roster can arrive after the account, and be reordered while choosing.
// Never resolve a vanished ID to the next row or hide offline recipients.
export function geneDirectory(players, self) {
  const people = new Map(players.filter((p) => p.id !== self).map((p) => [p.id, p]))
  const rows = Array.from(people.values(), (player) => ({ player }))
  const eligible = new Set(people.keys())
  return {
    recipient: (id) => people.get(id),
    friends: (ids = []) => ids.map((id) => people.get(id)).filter(Boolean),
    search: (find, query) => matches(rows, find(query, eligible)).map((row) => row.player),
  }
}
