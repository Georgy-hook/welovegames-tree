import { io } from 'socket.io-client'
import { listenState } from '../shared/bag-delta.mjs'
import { sessionAuth } from '../src/session.js'

// Real clients for an already-populated local square. Wait for state, not just
// the transport connection. The visiting browser is the last player to join.
export async function joinSpectators(url, people, clients, onState) {
  // The benchmark starts once the room has filled. Let the loopback
  // listener accept each group before opening the next one.
  for (let i = 0; i < people.length; i += 30) {
    await Promise.all(
      people.slice(i, i + 30).map(({ id, token }) => {
        const socket = io(url, {
          forceNew: true,
          reconnection: false,
          transports: ['websocket'],
          auth: sessionAuth(id),
          extraHeaders: { Cookie: 'wlgtree=' + token, Origin: url },
        })
        clients.push(socket)
        if (onState) listenState(socket, (packet) => onState(socket, id, packet))
        return new Promise((resolve, reject) => {
          const timer = setTimeout(() => failed(Error('Spectator timed out')), 15000)
          function done() {
            clearTimeout(timer)
            socket.off('state', joined)
            socket.off('connect_error', failed)
            socket.off('disconnect', failed)
          }
          function joined({ me }) {
            if (me?.id !== id) return
            done()
            resolve()
          }
          function failed(reason) {
            done()
            reject(reason)
          }
          socket.on('state', joined)
          socket.once('connect_error', failed)
          socket.once('disconnect', failed)
        })
      }),
    )
  }
}
