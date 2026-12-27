import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { io } from 'socket.io-client'
import { createGameServer } from '../server/app.mjs'
import { sessionAuth } from '../src/session.js'
import { listenPlayers } from '../shared/live-tree.mjs'
import { graftPreview } from '../shared/genes.mjs'
import { tinsels } from '../shared/tinsels.mjs'

const wire = (value) => JSON.parse(JSON.stringify(value))

test(
  'live tree styles survive mutation, a sold ornament, a paid graft, packed joins and resync',
  { timeout: 14000 },
  async (t) => {
    // Both mutation rolls succeed. Grafted species must then survive the next feed.
    const game = createGameServer({ dbPath: ':memory:', twitch: () => false, percent: () => 0 })
    const { store } = game
    const sockets = []
    t.after(async () => {
      for (const socket of sockets) socket.close()
      await game.close()
    })
    const owner = store.login().result
    const { id } = owner
    const guest = store.login().result
    const shape = store.me(id).crown
    // Enough players for negotiated packed rosters. Choose a visibly different donor.
    const users = Array.from({ length: 198 }, () => store.login().result)
    const donor = users.find((user) => store.player(user.id).crown !== shape)
    const { key, price } = tinsels.find((style) => style.kind === 'ribbon' && style.price > 0)
    const pins = Array.from({ length: 15 }, (_, i) => ({ slot: 9 + 20 * i, x: 33 + i, y: 22 + 4 * i }))
    const tinsel = { turns: 5, phase: 300, sag: 58, pins }
    store.reward(id, price)
    store.act(id, { type: 'buyTinsel', key, price })
    store.act(id, { type: 'tinsel', key, ...tinsel })
    const [toy] = store.me(id).items
    store.act(id, { type: 'place', id: toy.id, x: 0.5, y: 0.5 })
    store.act(donor.id, { type: 'buy', key: 'syringe' })
    store.act(donor.id, { type: 'sendGene', to: id })
    const [offer] = store.me(id).geneVials
    const seller = store.me(donor.id)
    game.server.listen(0, '127.0.0.1')
    await once(game.server, 'listening')
    const url = 'http://127.0.0.1:' + game.server.address().port
    const headers = (user) => ({ Cookie: 'wlgtree=' + user.token })
    const session = async (user, compact = false) =>
      (
        await fetch(url + '/api/session' + (compact ? '?compact=1' : ''), {
          method: 'POST',
          headers: headers(user),
        })
      ).json()
    const visit = async () => (await fetch(url + '/api/tree/' + id, { headers: headers(guest) })).json()
    async function connect(user, auth = sessionAuth(user.id), transport = 'websocket') {
      const socket = io(url, {
        extraHeaders: headers(user),
        auth,
        transports: [transport],
        autoConnect: false,
        forceNew: true,
        perMessageDeflate: false,
      })
      sockets.push(socket)
      const tab = { socket }
      listenPlayers(socket, (players, growthOnly) => {
        tab.card = players.get(id)
        tab.growthOnly = growthOnly
      })
      socket.on('players', (rows) => {
        tab.packed = Array.isArray(rows[0])
      })
      socket.on('updates', (rows) => {
        const update = rows.find((row) => row.id === id || row[0] === id || row[0] === tab.card.seed)
        if (update) tab.last = update
      })
      const ready = once(socket, 'state')
      socket.connect()
      await ready
      return tab
    }
    const actor = await connect(owner)
    const [current, uuid, stats, legacy] = await Promise.all([
      connect(guest),
      connect(guest, { liveTree: true }, 'polling'),
      connect(guest, { worldStats: true }),
      connect(guest, {}),
    ])
    const views = [current, uuid, stats, legacy]
    assert.equal(current.packed, true)
    assert.equal(uuid.packed, false)
    assert.deepEqual(current.card.tinsel, tinsel)
    const send = async (action) => {
      const ack = await actor.socket.timeout(2000).emitWithAck('act', action)
      assert.equal(ack.ok, true, ack.error)
    }
    async function sync() {
      const expected = wire(store.player(id))
      await Promise.all(
        views.map(async (tab) => {
          while (tab.card.treeRevision < expected.treeRevision)
            await once(tab.socket, 'updates', { signal: t.signal })
          assert.deepEqual(tab.card, expected)
        }),
      )
      const actual = await visit()
      const { items, ...card } = actual
      assert.deepEqual(card, expected)
      assert.deepEqual(items, wire(store.tree(id).items))
      return actual
    }
    function compact(growthOnly) {
      assert.equal(current.last[0], store.uniqueSeed(current.card) ? current.card.seed : id)
      assert.equal(uuid.last[0], id)
      for (const tab of [current, uuid]) {
        assert.equal(tab.last.length, growthOnly ? 7 : 8)
        if (!growthOnly) assert.equal(tab.last[7], store.player(id).decorRevision)
      }
      assert.equal(current.growthOnly, growthOnly)
      assert.equal(uuid.growthOnly, growthOnly)
      assert.deepEqual(stats.last, current.card)
      assert.deepEqual(legacy.last, current.card)
      assert.ok(JSON.stringify(current.last).length < JSON.stringify(legacy.last).length / 5)
    }
    // Drain presence changes before testing the actual shape of the wire packets.
    await send({ type: 'profile', name: 'Polar Star' })
    const start = await sync()
    const original = current.card.tinsel
    await send({ type: 'feed' })
    const grown = await sync()
    compact(true)
    assert.notEqual(grown.species, start.species)
    assert.notEqual(grown.color, start.color)
    assert.equal(grown.crown, shape)
    assert.equal(current.card.tinsel, original)
    assert.deepEqual(grown.tinsel, tinsel)
    assert.equal(grown.tinselKey, key)
    assert.deepEqual(grown.items, start.items)
    await send({ type: 'share', id: toy.id })
    const shared = await sync()
    compact(true)
    assert.equal(shared.items[0].shared, true)
    assert.equal(store.world().tinsel, undefined)
    await send({ type: 'sell', id: toy.id })
    const sold = await sync()
    compact(false)
    assert.equal(current.card.tinsel, original)
    assert.deepEqual(sold.items, [])
    assert.deepEqual(sold.tinsel, tinsel)
    // A full card must win even if a feed follows in the same server batch.
    const before = store.me(id)
    await send({
      type: 'graft',
      id: offer.id,
      trait: 'all',
      preview: graftPreview(before, offer, 'all'),
    })
    await send({ type: 'feed' })
    const grafted = await sync()
    assert.equal(grafted.crown, offer.crown)
    assert.equal(grafted.species, offer.species)
    assert.equal(grafted.tips, offer.tips)
    assert.equal(grafted.grafts, 1)
    assert.equal(grafted.tinselKey, key)
    assert.deepEqual(grafted.tinsel, tinsel)
    assert.equal(store.me(id).coins, before.coins)
    assert.equal(store.me(donor.id).coins, seller.coins)
    const late = await connect(guest)
    assert.equal(late.packed, true)
    assert.deepEqual(late.card, current.card)
    const joined = await session(guest)
    assert.deepEqual(
      joined.players.find((p) => p.id === id),
      late.card,
    )
    const mine = await session(owner, true)
    assert.deepEqual(mine.me.tinsel, tinsel)
    assert.equal(mine.me.tinselKey, key)
    assert.equal(mine.me.crown, offer.crown)
    const refreshed = once(late.socket, 'players')
    late.socket.emit('syncPlayers')
    await refreshed
    assert.deepEqual(late.card, current.card)
    // Hiding and feeding together must not leave the old pins in a merged profile.
    await send({ type: 'hideTinsel' })
    await send({ type: 'feed' })
    const hidden = await sync()
    assert.equal(hidden.tinsel, undefined)
    assert.equal(hidden.tinselKey, undefined)
    assert.equal(hidden.tinsels, undefined)
    assert.deepEqual(store.me(id).tinsel, tinsel)
    await send({ type: 'equipTinsel', key })
    assert.deepEqual((await sync()).tinsel, tinsel)
    assert.equal(store.world().items[0].authorId, id)
  },
)
