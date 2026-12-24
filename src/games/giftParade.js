import { channelFaces } from './faces.js'

const presents = ['duck', 'deer', 'chat', 'cat', 'heart', 'cookie']
const file = (name) => '/arcade/present-' + name + '.webp'

// Read only exact, currently available channel emotes. Never render message
// text or construct image URLs from the chat. The three newest unique codes
// lead the next round, leaving room for other channel favourites.
function sentByChat(catalog, messages) {
  const available = channelFaces(catalog, catalog.length)
  const pool = new Map(available.filter((f) => f.name.startsWith('wlg')).map((f) => [f.name, f]))
  const recent = new Set()
  outer: for (const { text } of messages.slice(-20).reverse()) {
    if (typeof text !== 'string') continue
    for (const word of text.split(/\s+/).reverse()) {
      if (!pool.has(word)) continue
      recent.add(pool.get(word))
      if (recent.size === 3) break outer
    }
  }
  return [...recent, ...available.filter((f) => !recent.has(f))].slice(0, 6)
}

// This work starts after the field is visible. The server clock never waits
// on Twitch or an optional illustration. No wave can change faces in flight.
export async function giftParade({ images, catalog, messages = [] }, signal, budget = 1800) {
  if (budget <= 0 || signal.aborted) return []
  const controller = new AbortController()
  const cancel = () => controller.abort()
  const timeout = setTimeout(cancel, budget)
  signal.addEventListener('abort', cancel, { once: true })
  const waiting = controller.signal
  const channel = sentByChat(catalog, messages)
  const names = channel.length ? ['box', ...presents] : presents
  const local = new Map()
  const loaded = new Map()
  async function localArt(name) {
    await images.ready([file(name)], waiting)
    if (!waiting.aborted) local.set(name, images.url(file(name)))
  }
  async function twitchArt(item) {
    const sprite = await images.emote(item.image, waiting)
    if (!waiting.aborted) {
      loaded.set(item, { name: item.name, src: images.url(item.image), sprite })
    }
  }

  let stopped
  try {
    await Promise.race([
      Promise.allSettled([...names.map(localArt), ...channel.map(twitchArt)]),
      new Promise((resolve) => {
        stopped = resolve
        waiting.addEventListener('abort', stopped, { once: true })
      }),
    ])
  } finally {
    clearTimeout(timeout)
    waiting.removeEventListener('abort', stopped)
    signal.removeEventListener('abort', cancel)
  }
  if (signal.aborted) return []
  const box = local.get('box')
  const reactions = box
    ? channel.filter((item) => loaded.has(item)).map((item) => ({ ...loaded.get(item), box }))
    : []
  const backup = presents
    .filter((name) => local.has(name))
    .map((name) => ({ name, src: local.get(name) }))
  // Keep the channel in the lead, with a different enamel emote in every third box.
  if (!reactions.length) return backup
  if (reactions.length === 1 || !backup.length) return reactions.concat(backup)
  const result = []
  for (let i = 0; i < reactions.length; i++) {
    result.push(reactions[i])
    if (i % 2 && backup.length) result.push(backup.shift())
  }
  return result
}

export function wrappedGift(parade, number, standard) {
  if (number < 0) return null
  return (parade.length ? parade[number % parade.length] : null) ?? { name: 'gift', src: standard }
}

// An image-only CDN may reject a second request from a mounted <img>.
// Keep the slot so all other drops retain their identity across waves.
export function replaceFailedGift(parade, src) {
  return parade.map((item) => (item?.src === src ? null : item))
}

// A streak name is a playful reference, not a player or a message from Twitch.
const streaks = ['Juice', 'Tabula', 'BRB', 'harronis', 'WELOVEGAMES']
export function streakName(n) {
  return streaks[Math.min(streaks.length, Math.floor(n / 4)) - 1]
}
