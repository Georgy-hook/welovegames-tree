import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { io } from 'socket.io-client'
import { createGameServer } from '../server/app.mjs'

test(
  'large WebSocket snapshots stay ordered with and without compression',
  { timeout: 10000 },
  async (t) => {
    const game = createGameServer({ dbPath: ':memory:', twitch: () => false })
    t.after(() => game.close())
    const { id, token } = game.store.login().result
    for (let i = 1; i < 300; i++) game.store.login()
    game.server.listen(0, '127.0.0.1')
    await once(game.server, 'listening')

    async function snapshot(perMessageDeflate) {
      const upgraded = once(game.server, 'upgrade')
      const socket = io('http://127.0.0.1:' + game.server.address().port, {
        extraHeaders: { Cookie: 'wlgtree=' + token },
        auth: { liveTree: true, playerId: id },
        forceNew: true,
        transports: ['websocket'],
        perMessageDeflate,
        reconnection: false,
      })
      try {
        const events = []
        socket.onAny((event) => events.push(event))
        const [[, stream], [cards], [state]] = await Promise.all([
          upgraded,
          once(socket, 'players'),
          once(socket, 'state'),
        ])
        assert.deepEqual(events.slice(0, 3), ['world', 'players', 'state'])
        assert.deepEqual(cards, JSON.parse(JSON.stringify(game.store.players())))
        assert.equal(state.me.id, id)
        assert.ok(state.serverTime)
        // Count actual TCP payload including the upgrade, before any actions.
        return stream.bytesWritten
      } finally {
        socket.close()
      }
    }

    const plain = await snapshot(false)
    const compressed = await snapshot({})
    t.diagnostic('Startup bytes ' + plain + ' -> ' + compressed)
    assert.ok(compressed < plain / 3)
  },
)
