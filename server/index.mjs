import { createGameServer } from './app.mjs'
import { missingTwitchSettings, twitchCatalog } from './twitch.mjs'

const missing = missingTwitchSettings()
if (
  missing.length &&
  (process.env.TWITCH_CLIENT_ID ||
    process.env.TWITCH_CLIENT_SECRET ||
    process.env.TWITCH_REDIRECT_URI?.startsWith('https://'))
) {
  console.warn('Twitch sign-in disabled. Check service settings: ' + missing.join(', '))
}

const port = Number(process.env.PORT ?? 4321)
// Retain the bundled emotes even if the network misses the startup deadline.
const fallback = () => twitchCatalog({ offline: true })
let timer
const extras = await Promise.race([
  twitchCatalog().catch(fallback),
  new Promise((resolve) => {
    timer = setTimeout(() => resolve(fallback()), 3000)
  }),
]).finally(() => clearTimeout(timer))
const game = createGameServer({
  dbPath: process.env.DB_PATH,
  extras,
  labTwitchOnly: process.env.WORLD_LAB_TWITCH_ONLY === '1',
  geneAuction: process.env.GENE_AUCTION !== '0',
})
game.server.listen(port, process.env.HOST || '127.0.0.1', () =>
  console.log('WELOVEYOLKI http://localhost:' + game.server.address().port),
)
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, async () => {
    await game.close()
    process.exit(0)
  })
