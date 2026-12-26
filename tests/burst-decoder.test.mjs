import assert from 'node:assert/strict'
import test from 'node:test'
import { BurstDecoder } from '../src/burstDecoder.js'
import { compressBurst } from '../server/bursts.mjs'
import { expandBurst } from '../shared/bursts.mjs'

const rows = Array.from({ length: 60 }, (_, n) => [n, 4, 3750, 200, 'green', null, 'fir'])
const batch = compressBurst(rows)
const delta = { height: 3750, from: 0, after: null, items: rows }
const appended = compressBurst(delta)
const event = (...data) => '2' + JSON.stringify(data)
function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const instances = []
  const old = globalThis.Worker
  globalThis.Worker = class {
    sent = []
    constructor() {
      instances.push(this)
    }
    postMessage(data) {
      this.sent.push(data)
    }
    terminate() {
      this.stopped = true
    }
    send(data) {
      this.onmessage({ data })
    }
  }
  const decoder = new BurstDecoder()
  t.after(() => {
    decoder.destroy()
    if (old) globalThis.Worker = old
    else delete globalThis.Worker
  })
  const events = []
  decoder.on('decoded', (packet) => events.push(packet.data))
  decoder.add(event('players', rows, 0))
  assert.deepEqual(events.shift(), ['players', rows, 0])
  assert.equal(instances[0].sent.length, 0)
  return { decoder, events, instances, worker: instances[0] }
}

test('the public burst worker keeps shared item indices, turns and receipts in wire order', (t) => {
  const { decoder, events, worker } = setup(t)
  assert.equal(typeof appended, 'string')
  assert.equal(typeof batch, 'string')
  decoder.add(event('updates', batch, 1))
  assert.deepEqual(events.shift(), ['updates', batch, 1])
  worker.send('ready')
  decoder.add(event('worldDelta', appended))
  decoder.add(event('turn:delta', 'world', [225]))
  decoder.add(event('updates', batch, 2))
  decoder.add('31[{"ok":true}]')
  decoder.add(event('state', { me: { name: 'private' } }))
  assert.deepEqual(events, [])
  assert.deepEqual(worker.sent, [appended, batch])
  worker.send(expandBurst(appended))
  assert.deepEqual(events.splice(0), [
    ['worldDelta', delta],
    ['turn:delta', 'world', [225]],
  ])
  worker.send(expandBurst(batch))
  assert.deepEqual(events, [
    ['updates', rows, 2],
    [{ ok: true }],
    ['state', { me: { name: 'private' } }],
  ])
  t.mock.timers.tick(1000)
  assert.ok(!worker.stopped)
})
test('unavailable worker, timeout, malformed data and reconnection cannot stall or replay a turn', (t) => {
  const { decoder, events, worker, instances } = setup(t)
  worker.send('ready')
  decoder.add(event('updates', batch, 1))
  decoder.add(event('turn:delta', 'world', [221]))
  t.mock.timers.tick(180)
  assert.ok(worker.stopped)
  worker.send(rows)
  assert.deepEqual(events.splice(0), [
    ['updates', batch, 1],
    ['turn:delta', 'world', [221]],
  ])
  decoder.add(event('worldDelta', appended))
  assert.deepEqual(events.shift(), ['worldDelta', appended])
  decoder.destroy()
  decoder.add(event('players', rows, 4))
  const next = instances[1]
  next.send('ready')
  decoder.add(event('worldDelta', '3:broken'))
  next.send(null)
  assert.deepEqual(events.at(-1), ['worldDelta', null])
  decoder.add(event('updates', batch, 5))
  next.onerror()
  assert.deepEqual(events.at(-1), ['updates', batch, 5])
  decoder.destroy()
  decoder.add(event('players', rows, 6))
  instances[2].send('ready')
  decoder.add(event('updates', batch, 7))
  decoder.destroy()
  instances[2].send(rows)
  t.mock.timers.tick(650)
  assert.deepEqual(events.at(-1), ['players', rows, 6])
})
