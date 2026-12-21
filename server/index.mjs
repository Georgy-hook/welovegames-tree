import { createGameServer } from './app.mjs'
import { twitchCatalog } from './twitch.mjs'

const port = Number(process.env.PORT ?? 4321)
const extras = await Promise.race([
  twitchCatalog().catch(() => []),
  new Promise((resolve) => setTimeout(() => resolve([]), 3000).unref()),
])
const game = createGameServer({ dbPath: process.env.DB_PATH, extras })
game.server.listen(port, process.env.HOST || '127.0.0.1', () =>
  console.log('WELOVEGAMES http://localhost:' + game.server.address().port),
)
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, async () => {
    await game.close()
    process.exit(0)
  })
