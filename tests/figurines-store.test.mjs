import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { lstatSync, mkdirSync, mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { io } from 'socket.io-client'
import { createStore } from '../server/store.mjs'
import { createGameServer } from '../server/app.mjs'
import { figureIds } from '../shared/figurines.mjs'
import { listenPlayers, packRoster, unpackRoster } from '../shared/live-tree.mjs'
import { sessionAuth } from '../src/session.js'
import { readVisits, recentVisits, rememberVisit } from '../src/social/visits.js'

const figure = (id, visible = true) => ({ type: 'figurine', id, visible })
const spot = { x: 0.125, y: 1, angle: 359.999 }
const move = (id, pose = spot) => ({ type: 'figurePose', id, ...pose })
const reset = (id) => move(id, { reset: true })

test('all six free figurines survive restart in canonical order and leave the bag and world intact', (t) => {
  const work = fileURLToPath(new URL('../work/', import.meta.url))
  mkdirSync(work, { recursive: true })
  assert.ok(!lstatSync(work).isSymbolicLink())
  const dir = mkdtempSync(join(work, 'figurines-'))
  const path = join(dir, 'test.sqlite')
  let store = createStore(path)
  t.after(() => {
    store?.close()
    assert.ok(!lstatSync(dir).isSymbolicLink())
    for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(path + suffix, { force: true })
    rmdirSync(dir)
  })
  const { id } = store.login().result
  const guest = store.login().result
  const before = store.me(id)
  const world = store.world()
  assert.equal(before.figurines, undefined)
  for (const key of figureIds.toReversed()) {
    const change = store.act(id, figure(key))
    assert.deepEqual([...change.publicIds], [id])
    assert.equal(store.act(id, figure(key)).public, false)
  }
  assert.deepEqual(store.me(id), {
    ...before,
    treeRevision: before.treeRevision + 6,
    figurines: figureIds,
  })
  assert.deepEqual(store.world(), world)
  store.act(id, move('lamb'))
  store.act(id, move('juice'))
  store.close()
  store = null
  store = createStore(path)
  store.tree(id).figurines.pop()
  assert.deepEqual(store.player(id).figurines, figureIds)
  assert.deepEqual(store.me(id).figurines, figureIds)
  assert.equal(store.me(guest.id).figurines, undefined)
  const expected = { juice: spot, lamb: spot }
  store.tree(id).figurePoses.juice.angle = 12
  assert.deepEqual(store.player(id).figurePoses, expected)
  assert.deepEqual(store.me(id).figurePoses, expected)
  assert.equal(store.me(guest.id).figurePoses, undefined)
  assert.ok(rememberVisit(guest.id, store.tree(id)))
  const rows = readVisits(guest.id)
  const [packed] = unpackRoster(JSON.parse(JSON.stringify(packRoster([store.player(id)]))))
  assert.deepEqual(packed.figurePoses, expected)
  assert.equal(recentVisits(rows, [{ ...packed, treeRevision: packed.treeRevision + 1 }]).changed, 0)
  store.act(id, reset('juice'))
  assert.equal(recentVisits(rows, [store.player(id)]).changed, 1)
  assert.deepEqual(store.player(id).figurePoses, { lamb: spot })
  store.act(id, figure('lamb', false))
  assert.equal(store.player(id).figurePoses, undefined)
  for (let mask = 0; mask < 64; mask++) {
    const player = store.player(id)
    if (mask) player.figurines = figureIds.filter((_, i) => mask & (1 << i))
    else delete player.figurines
    const rows = packRoster([player])
    assert.ok(Array.isArray(rows[0]))
    assert.deepEqual(unpackRoster(JSON.parse(JSON.stringify(rows)))[0].figurines, player.figurines)
  }
})

test('only visible figures accept a complete pose, and delayed retries cannot undo newer edits', (t) => {
  const store = createStore(':memory:')
  t.after(() => store.close())
  const { id } = store.login().result
  const other = store.login().result.id
  const act = (a) => store.act(id, a)
  const pose = { ...move('juice'), requestId: 'first-pose' }
  const auto = { ...reset('juice'), requestId: 'auto' }
  assert.throws(() => act(pose), /INVALID/)
  assert.throws(() => act(auto), /INVALID/)
  act(figure('juice'))
  const before = store.me(id)
  for (const patch of [
    { x: -0.01 },
    { x: 1.01 },
    { x: '0' },
    { y: -1 },
    { y: 1.001 },
    { y: NaN },
    { angle: 360 },
    { angle: Infinity },
    { angle: -0.01 },
    { angle: null },
    { angle: undefined },
    { reset: true },
    { reset: false },
    { id: '__proto__' },
    { target: other },
    { treeId: 'world' },
    { figurePoses: {} },
    { coins: 999 },
  ])
    assert.throws(() => act({ ...pose, ...patch }), /INVALID/)
  assert.deepEqual(store.me(id), before)
  assert.equal(act(pose).public, true)
  assert.equal(act(move('juice')).public, false)
  for (const patch of [{ x: 0 }, { y: 0 }, { angle: 0 }, reset('juice')])
    assert.throws(() => act({ ...pose, ...patch }), /INVALID/)
  assert.equal(act(auto).public, true)
  assert.equal(act(reset('juice')).public, false)
  assert.equal(act(pose).public, false)
  assert.equal(store.me(id).figurePoses, undefined)
  const edge = { x: 1, y: 0, angle: 0 }
  act(move('juice', edge))
  assert.equal(act(auto).public, false)
  assert.deepEqual(store.me(id).figurePoses, { juice: edge })
  act(figure('juice', false))
  assert.throws(() => act(move('juice')), /INVALID/)
  act(figure('juice'))
  assert.equal(store.me(id).figurePoses, undefined)
  assert.equal(store.me(other).figurePoses, undefined)
})

test('visibility is bound to the receipt and cannot be set for someone else', (t) => {
  const store = createStore(':memory:')
  t.after(() => store.close())
  const { id } = store.login().result
  const other = store.login().result.id
  const show = { ...figure('lamb'), requestId: 'show-lamb' }
  const act = (a) => store.act(id, a)
  act(show)
  for (const change of [
    { visible: false },
    { id: 'tabula' },
    { target: other },
    { treeId: 'world' },
    { coins: 900 },
    { id: 'invalid', requestId: 'new' },
    { visible: 1, requestId: 'new' },
  ])
    assert.throws(() => act({ ...show, ...change }), /INVALID/)
  assert.equal(store.me(other).figurines, undefined)
  assert.deepEqual(store.me(id).figurines, ['lamb'])
  act(figure('lamb', false))
  assert.equal(act(show).public, false)
  assert.equal(store.me(id).figurines, undefined)
})

test(
  'a guest receives both placement and final removal, including a batched feed',
  { timeout: 10000 },
  async (t) => {
    const game = createGameServer({ dbPath: ':memory:', twitch: () => false })
    const owner = game.store.login().result
    const guest = game.store.login().result
    const sockets = []
    t.after(async () => {
      for (const socket of sockets) socket.close()
      await game.close()
    })
    game.server.listen(0, '127.0.0.1')
    await once(game.server, 'listening')
    const url = 'http://127.0.0.1:' + game.server.address().port
    const headers = (user) => ({ Cookie: 'wlgtree=' + user.token })
    let card
    async function connect(user) {
      const socket = io(url, {
        extraHeaders: headers(user),
        auth: sessionAuth(user.id),
        autoConnect: false,
        forceNew: true,
        transports: ['websocket'],
      })
      sockets.push(socket)
      if (user === guest)
        listenPlayers(socket, (players) => {
          card = players.get(owner.id)
        })
      const ready = once(socket, 'state')
      socket.connect()
      await ready
      return socket
    }
    const actor = await connect(owner)
    const visitor = await connect(guest)
    async function change(action, poses) {
      const revision = card.treeRevision
      const ack = await actor.timeout(2000).emitWithAck('act', action)
      assert.ok(ack.ok, ack.error)
      assert.equal(game.store.player(owner.id).treeRevision, revision + 1)
      if (action.visible === false)
        assert.ok((await actor.timeout(2000).emitWithAck('act', { type: 'feed' })).ok)
      while (card.treeRevision < game.store.player(owner.id).treeRevision)
        await once(visitor, 'updates', { signal: t.signal })
      const tree = await (await fetch(url + '/api/tree/' + owner.id, { headers: headers(guest) })).json()
      assert.equal(tree.treeRevision, card.treeRevision)
      assert.deepEqual(tree.figurines, action.visible === false ? undefined : ['juice'])
      assert.deepEqual(card.figurines, tree.figurines)
      assert.deepEqual(card.figurePoses, poses)
      assert.deepEqual(tree.figurePoses, poses)
    }
    await change(figure('juice'))
    await change(move('juice'), { juice: spot })
    await change(reset('juice'))
    await change(move('juice'), { juice: spot })
    await change(figure('juice', false))
  },
)
