import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createStore } from '../server/store.mjs'
import { treeSpace } from '../shared/ornaments.mjs'

// Optional argument is a baseline store module from a separate checkout.
const baseline = process.argv[2] && (await import(pathToFileURL(resolve(process.argv[2])))).createStore

function fixture(make) {
  const online = new Set()
  const store = make(
    ':memory:',
    [],
    (id) => online.has(id),
    () => 1750000000000,
    () => 95,
  )
  const players = Array.from({ length: 300 }, () => store.login().result)
  // Measure the largest shared snapshot. Grow with purchased food so every
  // player still has all three starter rations for the timed feed rounds.
  let capacity = treeSpace(store.world())
  for (let i = 0; capacity.next != null; i++) {
    const { id } = players[i % players.length]
    store.act(id, { type: 'buy', key: 'food' })
    store.act(id, { type: 'feed' })
    capacity = treeSpace(store.world())
  }
  for (const [i, { id }] of players.entries()) {
    online.add(id)
    const item = store.me(id).items[0]
    store.act(id, { type: 'place', id: item.id, x: 0.5, y: 0.6 })
    try {
      store.act(id, { type: 'share', id: item.id })
      // Older baselines might replace the oldest copy instead of rejecting.
      if (make === createStore && i >= capacity.limit) throw Error('World exceeded capacity')
    } catch (error) {
      if (i < capacity.limit || error.message !== 'WORLD_FULL') throw error
    }
    store.act(id, { type: 'chat', text: 'Привет от ёлки' })
  }
  if (store.world().items.length !== capacity.limit) throw Error('Incomplete benchmark tree')
  return {
    store,
    session: (i) => store.session(players[i % 300].token),
    tree: (i) => store.tree(players[i % 300].id),
    roster: () => store.players(),
    world: () => store.world(),
    compact: (i) => {
      const id = store.session(players[i % 300].token)
      return JSON.stringify({
        me: store.me(id),
        world: store.world(),
        players: [store.player(id)],
        chat: [],
        catalog: store.catalog,
      })
    },
    chat: (i) =>
      store.act(players[i % 300].id, { type: 'chat', text: 'Привет от ёлки', requestId: 'chat-' + i }),
    feed: (i) => store.act(players[i % 300].id, { type: 'feed', requestId: 'feed-' + i }),
  }
}
const stores = baseline ? [fixture(baseline), fixture(createStore)] : [fixture(createStore)]
try {
  const full = { ...stores.at(-1).world(), online: 300 }
  const { items, ...stats } = full
  console.log(
    'World JSON (' + items.length + ' ornaments), bytes for a full snapshot vs. counters only:',
    Buffer.byteLength(JSON.stringify(full)),
    Buffer.byteLength(JSON.stringify(stats)),
  )
  for (const [name, n] of Object.entries({
    session: 6000,
    tree: 3000,
    roster: 300,
    world: 1200,
    compact: 300,
    chat: 300,
    feed: 100,
  })) {
    const samples = stores.map(() => [])
    for (let round = 0; round < 9; round++) {
      for (let j = 0; j < stores.length; j++) {
        const index = (round + j) % stores.length
        const run = stores[index][name]
        const start = performance.now()
        for (let i = round * n; i < (round + 1) * n; i++) run(i)
        if (round >= 2) samples[index].push(((performance.now() - start) * 1000) / n)
      }
    }
    const medians = samples.map((a) => a.sort((a, b) => a - b)[3])
    console.log(
      name,
      medians.map((x) => x.toFixed(2)).join(' -> '),
      'µs/op',
      baseline ? (medians[0] / medians[1]).toFixed(2) + 'x' : '',
    )
  }
} finally {
  for (const { store } of stores) store.close()
}
