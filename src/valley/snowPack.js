// This is the loose snow on top of the player's permanent snow setting.
// Only recently disturbed surfaces need individual clocks.
export const snowTiers = 6
export const snowCells = snowTiers * 3
export const driftSeconds = 16
const clamp = (n) => Math.min(1, Math.max(0, n))
const rate = (weather) =>
  weather === 'blizzard' ? 1 / driftSeconds : -1 / ({ clear: 8, fog: 14, snow: 24 }[weather] ?? 8)

export function createSnowPack(weather, since = 0) {
  let speed = rate(weather)
  let depth = 0
  let tree = ''
  const cleared = new Map()
  const address = (key) => (key === 'gramophone' ? key : tree + '/' + key)
  const level = (key) => cleared.get(address(key))?.depth ?? depth

  function advance(time, next) {
    const now = Math.max(since, time)
    depth = clamp(depth + speed * (now - since))
    for (const [key, patch] of cleared) {
      const start = speed > 0 ? Math.max(since, patch.until) : since
      patch.depth = clamp(patch.depth + speed * Math.max(0, now - start))
      if (patch.depth >= depth) cleared.delete(key)
    }
    since = now
    if (next != null) speed = rate(next)
  }

  function dislodge(key, fraction) {
    const before = level(key)
    const amount = before * fraction
    if (amount > 0) {
      const id = address(key)
      cleared.delete(id)
      if (cleared.size >= 96) cleared.delete(cleared.keys().next().value)
      cleared.set(id, { depth: before - amount, until: since + 1 })
    }
    return amount
  }

  function shake(key, y = 0.5, x = 0.5) {
    if (key !== 'fir') return dislodge(key, 1)
    // Match the top-down height bands in the needle shader. Clear both
    // contributors at a boundary and let the next bough lose a little dust.
    const center = clamp(y) * snowTiers - 0.5
    // Centre column first, then the left and right sprays. A shake
    // near the trunk reaches both sides, a tap on a tip stays local.
    const side = clamp((Math.abs(x - 0.5) - 0.04) / 0.22)
    const near = 0.22 + 0.78 * clamp(2 * side)
    const far = 0.22 * (1 - side) ** 2
    const portions = [1 - 0.84 * side * side, x < 0.5 ? near : far, x > 0.5 ? near : far]
    // A repeat tap on a bare spot must not pull fresh puffs from its neighbours.
    const column = side < 0.5 ? 0 : x < 0.5 ? 1 : 2
    const tier = Math.min(snowTiers - 1, Math.max(0, Math.round(center)))
    const local = level('fir:' + (tier + column * snowTiers))
    if (!local) return 0
    portions[column] = 1
    let amount = 0
    for (let i = 0; i < snowTiers; i++) {
      const distance = Math.abs(i - center)
      const portion = clamp((1.45 - distance) / 0.95)
      if (!portion) continue
      for (let j = 0; j < portions.length; j++) {
        const part = dislodge('fir:' + (i + j * snowTiers), portion * portion * portions[j])
        amount = Math.max(amount, part)
      }
    }
    return Math.min(local, amount)
  }

  return {
    advance,
    level,
    shake,
    visit(id) {
      tree = id
    },
    get settled() {
      return depth === (speed > 0 ? 1 : 0) && !cleared.size
    },
  }
}
