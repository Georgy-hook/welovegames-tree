import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { fetchTree, nextGuest, watchGuestTree } from '../src/guestRefresh.js'

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  globalThis.document = Object.assign(new EventTarget(), { hidden: false })
  t.after(() => delete globalThis.document)
  const requests = []
  t.mock.method(globalThis, 'fetch', (url, { signal, headers }) => {
    const { promise, resolve, reject } = Promise.withResolvers()
    // Intentionally keep the response alive after abort. A proxy or a
    // pending JSON decode can resolve after cleanup or a newer response.
    requests.push({
      url,
      signal,
      tag: headers?.['If-Tree-Items'],
      reply: (json, tag) =>
        resolve({
          ok: true,
          headers: new Headers(tag ? { 'X-Tree-Items': tag } : {}),
          json: async () => json,
        }),
      fail: () => reject(Error('offline')),
      send: (rev, more = {}) =>
        resolve({
          ok: true,
          json: async () => ({ id: 'guest', items: [], treeRevision: rev, ...more }),
        }),
    })
    return promise
  })
  const updates = []
  const open = () => watchGuestTree('guest', (tree) => updates.push(tree))
  const tick = (ms) => t.mock.timers.tick(ms)
  function hide(hidden) {
    document.hidden = hidden
    document.dispatchEvent(new Event('visibilitychange'))
  }
  return { requests, updates, open, hide, tick }
}

test('continuous revisions cannot starve a slow visit or start concurrent requests', async (t) => {
  const { open, tick, updates, requests } = setup(t)
  const sub = open()
  sub.update(5, 5)
  tick(1000)
  assert.equal(requests.length, 0)
  for (let n = 6; n <= 45; n++) {
    sub.update(5, n)
    tick(50)
  }
  assert.equal(requests.length, 1)
  assert.equal(requests[0].url, '/api/tree/guest')
  assert.equal(requests[0].signal.aborted, false)
  requests[0].send(14, { crown: 'tall', tinsel: { turns: 2 } })
  await setImmediate()
  assert.equal(updates[0].treeRevision, 14)
  assert.equal(updates[0].tinsel.turns, 2)
  sub.update(14, 45)
  tick(120)
  assert.equal(requests.length, 2)
  for (let n = 46; n < 75; n++) {
    sub.update(14, n)
    tick(50)
  }
  assert.equal(requests.length, 2)
  requests[1].send(74, { crown: 'wide' })
  await setImmediate()
  assert.equal(updates[1].crown, 'wide')
  assert.equal('tinsel' in updates[1], false)
  sub.update(74, 74)
  tick(20000)
  assert.equal(requests.length, 2)
  sub.close()
})

test('only the visible list is reused through coalescing, late renders and reconnects', async (t) => {
  const { open, tick, updates, requests } = setup(t)
  const a = 'a'.repeat(43),
    b = 'b'.repeat(43)
  const visit = fetchTree('guest')
  requests[0].reply({ id: 'guest', items: [{ id: 'red' }], treeRevision: 1, tinsel: { turns: 3 } }, a)
  const first = await visit
  const sub = open()
  sub.update(1, 2, first.items)
  tick(120)
  assert.equal(requests[1].tag, a)
  sub.update(1, 4, first.items)
  requests[1].reply({ id: 'guest', treeRevision: 2, height: 130 }, a)
  await setImmediate()
  assert.equal(updates[0].items, first.items)
  assert.equal(updates[0].height, 130)
  assert.equal('tinsel' in updates[0], false)
  tick(120)
  assert.equal(requests[2].tag, a)
  requests[2].reply({ id: 'guest', items: [{ id: 'blue' }], treeRevision: 3 }, b)
  await setImmediate()
  assert.notEqual(updates[1].items, first.items)
  // React can still be applying revision 2 when revision 3 has already arrived.
  sub.update(2, 4, first.items)
  tick(120)
  assert.equal(requests[3].tag, b)
  sub.close()
  const again = open()
  again.update(3, 5, updates[1].items)
  tick(120)
  assert.equal(requests[4].tag, b)
  requests[3].reply({ id: 'guest', treeRevision: 8, items: [] }, a)
  requests[4].reply({ id: 'guest', treeRevision: 5 }, b)
  await setImmediate()
  assert.equal(updates[2].items, updates[1].items)
  assert.equal(updates[2].treeRevision, 5)
  assert.equal(updates.length, 3)
  again.close()
})

test('an unrelated guest, a legacy server and a lost validator never reuse unverified ornaments', async (t) => {
  const { requests } = setup(t)
  const a = 'a'.repeat(43),
    other = 'b'.repeat(43)
  const first = fetchTree('guest')
  requests[0].reply({ id: 'guest', treeRevision: 1, items: [{ id: 'red' }] }, a)
  const { items } = await first
  const second = fetchTree('other', undefined, items)
  assert.equal(requests[1].tag, undefined)
  requests[1].reply({ id: 'other', treeRevision: 1, items: [] })
  const legacy = await second
  const old = fetchTree('other', undefined, legacy.items)
  assert.equal(requests[2].tag, undefined)
  requests[2].send(2, { id: 'other' })
  assert.deepEqual((await old).items, [])
  const controller = new AbortController()
  const retry = fetchTree('guest', controller.signal, items)
  assert.equal(requests[3].tag, a)
  requests[3].reply({ id: 'guest', treeRevision: 2 }, other)
  await setImmediate()
  assert.equal(requests[4].tag, undefined)
  assert.equal(requests[4].signal, controller.signal)
  requests[4].reply({ id: 'guest', treeRevision: 3, items: [] })
  assert.deepEqual((await retry).items, [])
  const broken = fetchTree('guest', controller.signal, items)
  requests[5].reply({ id: 'guest', treeRevision: 4 })
  await setImmediate()
  requests[6].reply({ id: 'guest', treeRevision: 4 })
  await assert.rejects(broken, /TREE/)
  const canceled = fetchTree('guest', controller.signal, items)
  controller.abort()
  requests[7].reply({ id: 'guest', treeRevision: 4 })
  await assert.rejects(canceled, /TREE/)
  assert.equal(requests.length, 8)
})

test('late results cannot replace another owner, home or a newer revision of the same tree', async (t) => {
  const { open, tick, updates, requests } = setup(t)
  const first = open()
  first.update(1, 5)
  tick(120)
  first.close()
  assert.ok(requests[0].signal.aborted)
  const second = open()
  second.update(4, 6)
  tick(120)
  requests[1].send(6, { tips: 'frost' })
  requests[0].send(5)
  await setImmediate()
  assert.equal(updates.length, 1)
  const next = updates[0]
  assert.equal(next.treeRevision, 6)
  for (const other of [
    null,
    { id: 'different', treeRevision: 1 },
    { id: 'guest', treeRevision: 7 },
    { id: 'guest', treeRevision: 6 },
  ])
    assert.equal(nextGuest(other, next), other)
  assert.equal(nextGuest({ id: 'guest', treeRevision: 5 }, next), next)
  second.close()
})

test('returning online or revealing the tab only fetches if the current owner is behind', async (t) => {
  const { open, tick, updates, requests, hide } = setup(t)
  const old = open()
  old.update(3, 4)
  tick(100)
  old.close()
  tick(1000)
  assert.equal(requests.length, 0)
  hide(true)
  const sub = open()
  sub.update(3, 8)
  tick(4000)
  assert.equal(requests.length, 0)
  hide(false)
  tick(1)
  assert.equal(requests.length, 1)
  hide(true)
  sub.update(3, 10)
  requests[0].send(8)
  await setImmediate()
  tick(4000)
  assert.equal(requests.length, 1)
  hide(false)
  tick(1)
  assert.equal(requests.length, 2)
  requests[1].send(10)
  await setImmediate()
  assert.deepEqual(
    updates.map((t) => t.treeRevision),
    [8, 10],
  )
  hide(true)
  hide(false)
  tick(1000)
  sub.close()
  const back = open()
  back.update(10, 10)
  tick(5000)
  assert.equal(requests.length, 2)
  back.close()
})

test('timeouts, wrong owners, stale responses and errors back off even during new notifications', async (t) => {
  const { open, tick, updates, requests } = setup(t)
  const sub = open()
  sub.update(4, 7)
  tick(120)
  tick(8000)
  assert.equal(requests[0].signal.aborted, true)
  for (let n = 1; n <= 4; n++) {
    sub.update(4, 7 + n)
    tick(3999)
    assert.equal(requests.length, n)
    tick(1)
    if (n === 1) requests[n].send(80, { id: 'stranger' })
    else if (n === 2) requests[n].send(3)
    else if (n === 3) requests[n].fail()
    else requests[n].send(11)
    await setImmediate()
  }
  requests[0].send(99)
  await setImmediate()
  tick(30000)
  assert.deepEqual(
    updates.map((t) => t.treeRevision),
    [11],
  )
  assert.equal(requests.length, 5)
  sub.close()
})

test('missing roster does not duplicate the initial visit or keep polling after the roster arrives', async (t) => {
  const { open, tick, updates, requests } = setup(t)
  const sub = open()
  sub.update(13, undefined)
  tick(3999)
  assert.equal(requests.length, 0)
  tick(1)
  requests[0].send(13)
  await setImmediate()
  assert.equal(updates.length, 0)
  sub.update(13, 14)
  tick(120)
  requests[1].send(14)
  await setImmediate()
  tick(4000)
  assert.equal(updates.length, 1)
  assert.equal(requests.length, 2)
  sub.close()
})
