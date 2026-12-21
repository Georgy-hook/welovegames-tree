// An opt-in, disposable phone preview. Never bind to a wildcard, .env host or production DB.
import { networkInterfaces } from 'node:os'
import { once } from 'node:events'
import { createInterface } from 'node:readline/promises'
import { createGameServer } from '../server/app.mjs'
import { twitchCatalog } from '../server/twitch.mjs'

const options = Object.entries(networkInterfaces()).flatMap(([name, ips]) =>
  ips
    .filter(
      ({ address, family, internal }) =>
        family === 'IPv4' &&
        !internal &&
        /^(?:192\.168\.|10\.|172\.(?:1[6-9]|2[0-9]|3[01])\.)/.test(address),
    )
    .map(({ address }) => ({ name, address })),
)
let host = process.argv[2]
if (!host && options.length === 1) host = options[0].address
if (!host && options.length > 1) {
  console.log('Выберите сеть, к которой подключён телефон.')
  options.forEach(({ name, address }, i) => console.log(`${i + 1}. ${name}  ${address}`))
  const reader = createInterface({ input: process.stdin, output: process.stdout })
  try {
    host = options[Number(await reader.question('Номер сети → ')) - 1]?.address
  } finally {
    reader.close()
  }
}
if (host !== '127.0.0.1' && !options.some((o) => o.address === host)) {
  console.error(
    'Нет подходящего адреса. Подключите телефон и компьютер к одной домашней сети и повторите запуск.',
  )
  process.exitCode = 1
} else {
  const extras = await Promise.race([
    twitchCatalog().catch(() => []),
    new Promise((resolve) => setTimeout(() => resolve([]), 3000).unref()),
  ])
  const game = createGameServer({ dbPath: ':memory:', extras, twitch: () => false })
  try {
    game.server.listen(0, host)
    await once(game.server, 'listening')
    console.log(`Откройте на телефоне http://${host}:${game.server.address().port}/`)
    console.log('Это тестовая игра. Ctrl+C остановит сервер и удалит тестовые ёлки.')
    for (const signal of ['SIGINT', 'SIGTERM'])
      process.once(signal, async () => {
        await game.close()
        process.exit(0)
      })
  } catch (err) {
    await game.close()
    throw err
  }
}
