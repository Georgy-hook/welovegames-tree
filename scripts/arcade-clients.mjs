// Optional transport only. Keep the lightweight harness independent of SQLite,
// React, and Socket.IO when running without --network.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { io } from 'socket.io-client'
import { listenState } from '../shared/bag-delta.mjs'
import { createGameServer } from '../server/app.mjs'
import { sessionAuth } from '../src/session.js'

export async function withNetwork(count, run, fail, wait, phone = false) {
  const app = createGameServer({ dbPath: ':memory:', twitch: () => false })
  const sockets = []
  let viewer
  const controller = new AbortController()
  try {
    app.server.listen(0, '127.0.0.1')
    await once(app.server, 'listening')
    const url = 'http://127.0.0.1:' + app.server.address().port

    if (phone) {
      const { handheld } = await import('./arcade-handheld.mjs')
      viewer = await handheld(app.store, url)
    }

    async function join() {
      const response = await fetch(url + '/api/session?compact=1', {
        method: 'POST',
        headers: { Origin: url },
        redirect: 'error',
        signal: controller.signal,
      })
      assert(response.ok, 'HTTP ' + response.status)
      const { me, worldCursor, world } = await response.json()
      controller.signal.throwIfAborted()
      const socket = io(url, {
        auth: sessionAuth(me.id, worldCursor, world),
        extraHeaders: { Cookie: response.headers.get('set-cookie').split(';')[0], Origin: url },
        transports: ['websocket', 'polling'],
        tryAllTransports: true,
        autoConnect: false,
        forceNew: true,
        reconnection: false,
      })
      sockets.push(socket)
      const ready = Promise.withResolvers()
      let visible
      socket.on('connect_error', fail)
      socket.on('disconnect', (reason) => {
        if (!controller.signal.aborted) fail(Error('Unexpected disconnect: ' + reason))
      })
      listenState(socket, (state) => {
        if (state.me) visible = state.me
        if (state.serverTime) ready.resolve()
      })
      socket.connect()
      await ready.promise
      assert.equal(socket.io.engine.transport.name, 'websocket')
      assert.equal(visible.id, me.id)
      return {
        socket,
        checkBalance(earned) {
          const expected = me.coins + earned
          assert.equal(app.store.me(me.id).coins, expected, 'Store balance mismatch for ' + me.id)
          assert.equal(visible.coins, expected, 'Client balance mismatch for ' + me.id)
        },
      }
    }

    const clients = []
    const start = performance.now()
    while (clients.length < count) {
      const length = Math.min(30, count - clients.length)
      clients.push(
        ...(await wait(Promise.all(Array.from({ length }, join)), 'session and initial state')),
      )
    }
    await run(clients, Math.round(performance.now() - start), viewer)
  } finally {
    controller.abort()
    for (const socket of sockets) socket.disconnect()
    await viewer?.close()
    app.server.closeAllConnections()
    await app.close()
  }
}
