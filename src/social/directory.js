import Fuse from 'fuse.js'

const en = "`qwertyuiop[]asdfghjkl;'zxcvbnm,."
const ru = 'ёйцукенгшщзхъфывапролджэячсмитьбю'
const keyboard = new Map([...(en + ru)].map((c, i) => [c, (ru + en)[i]]))
const normalize = (text) => text.trim().toLowerCase().replaceAll('ё', 'е')
const score = (name, query) =>
  name === query ? 0 : name.startsWith(query) ? 1 : name.includes(query) ? 2 : Infinity

export function rank(players, key) {
  let place = 0
  return [...players]
    .sort((a, b) => b[key] - a[key] || a.id.localeCompare(b.id))
    .map((player, index, list) => {
      if (!index || list[index - 1][key] !== player[key]) place = index + 1
      return { player, place }
    })
}

// Search names independently of rank. Reuse the index for all three boards and the lab.
export function directory(players) {
  const records = players.map((p) => ({
    id: p.id,
    exact: p.name.trim().toLowerCase(),
    name: normalize(p.name),
    twitch: normalize(p.twitchName || ''),
  }))
  const fuse = new Fuse(records, {
    keys: ['name', 'twitch'],
    threshold: 0.34,
    includeScore: true,
    ignoreLocation: true,
    shouldSort: false,
  })
  return (query, eligible) => {
    const handle = query.trim().startsWith('@')
    const raw = query.trim().replace(/^@/, '').trim().toLowerCase()
    const term = normalize(raw)
    if (!term) return null
    const swapped = normalize([...raw].map((c) => keyboard.get(c) || c).join(''))
    const hits = new Map()
    for (const { id, name, twitch, exact } of records) {
      if (eligible && !eligible.has(id)) continue
      const match = Math.min(
        handle && twitch === raw ? -2 : Infinity,
        exact === raw ? -1 : Infinity,
        score(name, term),
        score(twitch, term),
        swapped.length > 1 ? 3 + Math.min(score(name, swapped), score(twitch, swapped)) : Infinity,
      )
      if (Number.isFinite(match)) hits.set(id, match)
    }
    // Don't crowd a short exact prefix ("кол") with loose hits ("кот").
    if (term.length >= 4 || (term.length === 3 && !hits.size)) {
      for (const { item, score } of fuse.search(term)) {
        if ((!eligible || eligible.has(item.id)) && !hits.has(item.id)) hits.set(item.id, 6 + score)
      }
    }
    return hits
  }
}

export function matches(rows, hits, online = false) {
  if (!hits && !online) return rows
  const filtered = rows.filter(
    ({ player }) => (!online || player.online) && (!hits || hits.has(player.id)),
  )
  if (hits) filtered.sort((a, b) => hits.get(a.player.id) - hits.get(b.player.id))
  return filtered
}

export function hybrid(recipient, donor) {
  return {
    ...recipient,
    species: donor.species,
    secondary: recipient.color === donor.color ? null : donor.color,
  }
}
