import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { lstatSync, mkdirSync, mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { io } from 'socket.io-client'
import { createStore } from '../server/store.mjs'
import { createGameServer } from '../server/app.mjs'
import {
  figureIds,
  figureMask,
  figureType,
  gnomeIds,
  gnomeColors,
  gnomeColor,
  isGnome,
  packFigurePoses,
  unpackFigurePoses,
} from '../shared/figurines.mjs'
import { listenPlayers, packRoster, unpackRoster } from '../shared/live-tree.mjs'
import { sessionAuth } from '../src/session.js'
import { readVisits, recentVisits, rememberVisit } from '../src/social/visits.js'

const figure = (id, visible = true) => ({ type: 'figurine', id, visible })
const color = (id, color) => ({ ...figure(id), color })
const spot = { x: 0.125, y: 1, angle: 359.999 }
const move = (id, pose = spot) => ({ type: 'figurePose', id, ...pose })
const reset = (id) => move(id, { reset: true })

test('all free figurines survive restart in canonical order and leave the bag and world intact', (t) => {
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
    treeRevision: before.treeRevision + figureIds.length,
    figurines: figureIds,
  })
  assert.deepEqual(store.world(), world)
  store.act(id, move('lamb'))
  store.act(id, move('juice'))
  store.act(id, move('frog', { angle: 12.5 }))
  for (const [index, slot] of gnomeIds.entries()) store.act(id, color(slot, gnomeColors[index]))
  store.close()
  store = null
  store = createStore(path)
  store.tree(id).figurines.pop()
  assert.deepEqual(store.player(id).figurines, figureIds)
  assert.deepEqual(store.me(id).figurines, figureIds)
  assert.equal(store.me(guest.id).figurines, undefined)
  const hats = store.me(id).gnomeColors
  assert.deepEqual(
    gnomeIds.map((slot) => gnomeColor(slot, hats)),
    gnomeColors,
  )
  assert.equal(store.me(guest.id).gnomeColors, undefined)
  store.tree(id).gnomeColors.gnome8 = 'red'
  assert.deepEqual(store.player(id).gnomeColors, hats)
  const expected = { juice: spot, lamb: spot, frog: { angle: 12.5 } }
  store.tree(id).figurePoses.juice.angle = 12
  assert.deepEqual(store.player(id).figurePoses, expected)
  assert.deepEqual(store.me(id).figurePoses, expected)
  assert.equal(store.me(guest.id).figurePoses, undefined)
  assert.ok(rememberVisit(guest.id, store.tree(id)))
  const rows = readVisits(guest.id)
  const [packed] = unpackRoster(JSON.parse(JSON.stringify(packRoster([store.player(id)]))))
  assert.deepEqual(packed.figurePoses, expected)
  assert.deepEqual(packed.gnomeColors, hats)
  assert.equal(recentVisits(rows, [{ ...packed, treeRevision: packed.treeRevision + 1 }]).changed, 0)
  store.act(id, move('frog', { angle: 0 }))
  assert.equal(recentVisits(rows, [store.player(id)]).changed, 1)
  store.act(id, move('frog', { angle: 12.5 }))
  assert.equal(recentVisits(rows, [store.player(id)]).changed, 0)
  store.act(id, reset('juice'))
  assert.equal(recentVisits(rows, [store.player(id)]).changed, 1)
  store.act(id, reset('frog'))
  assert.deepEqual(store.player(id).figurePoses, { lamb: spot })
  store.act(id, figure('lamb', false))
  assert.equal(store.player(id).figurePoses, undefined)
  for (const slot of gnomeIds) store.act(id, figure(slot, false))
  assert.equal(store.player(id).gnomeColors, undefined)
  // Every pre-gnome bit pattern must remain readable after extending the catalog.
  for (let mask = 0; mask < 64; mask++) {
    const player = store.player(id)
    if (mask) player.figurines = figureIds.filter((_, i) => mask & (1 << i))
    else delete player.figurines
    const rows = packRoster([player])
    assert.ok(Array.isArray(rows[0]))
    assert.deepEqual(unpackRoster(JSON.parse(JSON.stringify(rows)))[0].figurines, player.figurines)
  }
})

test('frog and eight independent gnomes extend the legacy mask and reject forged colors', (t) => {
  const store = createStore(':memory:')
  t.after(() => store.close())
  const { id } = store.login().result
  const act = (a) => store.act(id, a)
  assert.equal(
    figureMask(['juice', 'tabula', 'welovegames', 'bigrussianmum', 'dmitry_bale', 'lamb']),
    63,
  )
  assert.equal(figureMask(['frog']), 64)
  assert.equal(figureMask(gnomeIds), 0x7f80)
  assert.equal(figureType('frog'), 'frog')
  assert.equal(figureType('gnome8'), 'gnome')
  assert.equal(isGnome('gnome1'), false)
  const before = store.me(id)
  for (const request of [
    color('frog', 'pine'),
    color('lamb', 'pine'),
    color('gnome9', 'pine'),
    color('gnome', '__proto__'),
    color('gnome', ['pine']),
    color('gnome', null),
    { ...color('gnome', 'rose'), visible: false },
    { ...move('gnome'), color: 'blue' },
    { ...figure('gnome'), gnomeColors: { gnome8: 'blue' } },
  ])
    assert.throws(() => act(request), /INVALID/)
  assert.deepEqual(store.me(id), before)
  const first = { ...color('gnome8', 'rose'), requestId: 'hat' }
  act(first)
  act(move('gnome8'))
  for (const slot of gnomeIds) act(color(slot, 'rose'))
  assert.equal(act(figure('gnome8')).public, false)
  assert.equal(act(color('gnome8', 'rose')).public, false)
  const rosters = packRoster([store.player(id)])
  assert.ok(Array.isArray(rosters[0]))
  const wire = JSON.stringify(rosters)
  assert.doesNotMatch(wire, /gnome8|rose/)
  const [packed] = unpackRoster(JSON.parse(wire))
  assert.deepEqual(packed.figurines, gnomeIds)
  assert.deepEqual(packed.gnomeColors, Object.fromEntries(gnomeIds.map((id) => [id, 'rose'])))
  assert.deepEqual(packed.figurePoses, { gnome8: spot })
  const guest = 'gnome-viewer'
  rememberVisit(guest, store.tree(id))
  const rows = readVisits(guest)
  assert.equal(act(color('gnome8', 'pine')).public, true)
  assert.throws(() => act({ ...first, color: 'blue' }), /INVALID/)
  assert.equal(act(first).public, false)
  assert.equal(store.me(id).gnomeColors.gnome8, 'pine')
  assert.deepEqual(store.player(id).figurePoses, packed.figurePoses)
  assert.equal(recentVisits(rows, [store.player(id)]).changed, 1)
  act(figure('gnome8', false))
  act(figure('gnome8'))
  assert.equal(store.me(id).figurePoses, undefined)
  assert.equal(gnomeColor('gnome8', store.player(id).gnomeColors), 'red')
  assert.equal(store.me(id).gnomeColors.gnome, 'rose')
  assert.equal(store.me(id).coins, before.coins)
  assert.deepEqual(store.me(id).items, before.items)
})

test('visit history retains full precision on a fully arranged clearing', (t) => {
  const store = createStore(':memory:')
  t.after(() => store.close())
  const { id } = store.login().result
  const tiny = 1.2345678901234567e-180
  const pins = Array.from({ length: 15 }, (_, i) => ({ slot: 300 + i, x: 95, y: 88 }))
  store.act(id, { type: 'tinsel', turns: 5, phase: 359, sag: 100, pins })
  for (const key of figureIds) {
    store.act(id, isGnome(key) ? color(key, 'aqua') : figure(key))
    store.act(id, move(key, { x: tiny, y: tiny, angle: tiny }))
  }
  const owner = 'full-clearing'
  assert.ok(rememberVisit(owner, store.tree(id)))
  const rows = readVisits(owner)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].id, id)
})

test('packed turns keep automatic seats distinct from zero coordinates across JSON', () => {
  const poses = { gnome8: { angle: 45 }, juice: { x: 0, y: 0, angle: 0 } }
  const rows = packFigurePoses(poses)
  assert.deepEqual(rows, [0, 0, 0, 0, 14, null, null, 45])
  assert.deepEqual(unpackFigurePoses(rows), poses)
  assert.deepEqual(unpackFigurePoses(JSON.parse(JSON.stringify(rows))), poses)
})

test('a turn preserves automatic seats and follows the latest move or reset from another tab', (t) => {
  const store = createStore(':memory:')
  t.after(() => store.close())
  const { id } = store.login().result
  const act = (a) => store.act(id, a)
  const turn = { ...move('juice', { angle: 359.999 }), requestId: 'turn' }
  const front = move('juice', { angle: 0 })
  assert.throws(() => act(turn), /INVALID/)
  act(figure('juice'))
  const before = store.me(id)
  for (const patch of [
    {},
    { x: 0 },
    { y: 1 },
    { angle: -1 },
    { angle: 360 },
    { angle: '90' },
    { angle: 90, x: 0 },
    { angle: 90, y: 0 },
    { angle: 90, x: null, y: null },
    { angle: 90, reset: true },
    { angle: 90, target: 'world' },
  ])
    assert.throws(() => act(move('juice', patch)), /INVALID/)
  assert.equal(act(front).public, false)
  assert.deepEqual(store.me(id), before)
  assert.equal(act(turn).public, true)
  assert.deepEqual(store.me(id).figurePoses, { juice: { angle: turn.angle } })
  assert.throws(() => act({ ...turn, ...spot }), /INVALID/)
  assert.throws(() => act({ ...turn, angle: 30 }), /INVALID/)
  assert.equal(act(front).public, true)
  assert.equal(store.me(id).figurePoses, undefined)

  const edge = { x: 0, y: 1, angle: 45 }
  act(move('juice', edge))
  assert.equal(act(turn).public, false)
  assert.deepEqual(store.me(id).figurePoses, { juice: edge })
  act(front)
  assert.deepEqual(store.me(id).figurePoses, { juice: { ...edge, angle: 0 } })
  assert.equal(act(front).public, false)
  act(reset('juice'))
  act(move('juice', { angle: 90 }))
  assert.deepEqual(store.me(id).figurePoses, { juice: { angle: 90 } })
  act(figure('juice', false))
  assert.equal(store.me(id).figurePoses, undefined)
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
  'a guest receives placement, recoloring and final removal, including a batched feed',
  { timeout: 18000 },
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
    async function change(action, poses, colors) {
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
      assert.deepEqual(tree.figurines, action.visible === false ? undefined : [action.id])
      assert.deepEqual(card.figurines, tree.figurines)
      assert.deepEqual(card.figurePoses, poses)
      assert.deepEqual(tree.figurePoses, poses)
      assert.deepEqual(tree.gnomeColors, colors)
      assert.deepEqual(card.gnomeColors, colors)
    }
    await change(figure('juice'))
    await change(move('juice', { angle: 80 }), { juice: { angle: 80 } })
    await change(move('juice'), { juice: spot })
    await change(move('juice', { angle: 0 }), { juice: { ...spot, angle: 0 } })
    await change(reset('juice'))
    await change(move('juice'), { juice: spot })
    await change(figure('juice', false))
    await change(color('gnome8', 'pine'), undefined, { gnome8: 'pine' })
    await change(move('gnome8'), { gnome8: spot }, { gnome8: 'pine' })
    await change(color('gnome8', 'red'), { gnome8: spot })
    await change(color('gnome8', 'amber'), { gnome8: spot }, { gnome8: 'amber' })
    await change(figure('gnome8', false))
  },
)
