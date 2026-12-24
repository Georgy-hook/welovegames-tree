import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createStore } from '../server/store.mjs'
import { byId } from '../shared/cosmetics.mjs'

const rewards = { badge: 'd9', title: 't9' }
const free = { spent: 0, purchased: [] }

function setup(t) {
  const store = createStore(':memory:')
  t.after(() => store.close())
  const { id, token } = store.login().result
  const me = () => store.me(id)
  const equip = (style, purchase) => store.act(id, { type: 'profile', style, purchase })
  const medal = (kind, value) => store.settleGame(id, 0, { kind, medal: true, value })
  return { store, id, token, me, equip, medal }
}

test('Arcade cosmetics have a medal requirement and no coin price', () => {
  const badge = byId.get(rewards.badge)
  const title = byId.get(rewards.title)
  assert.equal(badge.image, '/art/cup.webp')
  assert.equal(badge.medals, 3)
  assert.equal(title.medals, 6)
  for (const item of [badge, title]) assert.equal(Object.hasOwn(item, 'price'), false)
})

test('Profiles without records cannot buy medals or substitute ordinary wins and duplicate medals', (t) => {
  const { store, id, me, equip, medal } = setup(t)
  assert.equal(me().arcade, undefined)
  const before = me()
  assert.throws(
    () =>
      store.act(id, {
        type: 'profile',
        style: rewards,
        purchase: ['d9', 't9'],
        medals: 6,
        unlocked: ['d9', 't9'],
        arcade: { memory: { medal: 1 }, snow: { medal: 10 }, snake: { medal: 1 } },
      }),
    /ITEM/,
  )
  assert.deepEqual(me(), before)
  store.settleGame(id, 30, { kind: 'memory', medal: false, value: 12000 })
  medal('snow', 8)
  medal('snow', 11)
  medal('catch', 40)
  const after = me()
  assert.throws(() => equip({ badge: 'd9' }), /ITEM/)
  assert.throws(() => equip({ frame: 'f1', badge: 'd9' }, ['f1', 'd9']), /ITEM/)
  assert.deepEqual(me(), after)
})

test('Capped wins grant optional cosmetics at three and six games, even with no coins left', (t) => {
  const { store, id, token, me, equip, medal } = setup(t)
  // settleGame receives the final payout after the rolling cap in attachGames.
  for (let i = 0; i < 5; i++) store.settleGame(id, 30, { kind: 'memory', medal: false, value: 10000 })
  equip({ frame: 'f3', badge: 'd8' }, ['f3', 'd8'])
  const before = me()
  assert.equal(before.coins, 0)
  medal('memory', 9200)
  medal('match', 9)
  medal('snake', 28000)
  assert.deepEqual(me().style, before.style)
  assert.throws(() => equip({ badge: 'd9' }, ['d9']), /INVALID/)
  assert.deepEqual(equip({ badge: 'd9' }).result, free)
  medal('lights', 22000)
  medal('snow', 8)
  assert.throws(() => equip({ title: 't9' }), /ITEM/)
  assert.throws(() => equip({ title: 't9' }, ['t9']), /ITEM/)
  medal('catch', 41)
  assert.equal(me().style.title, '')
  assert.throws(() => equip(rewards, ['t9']), /INVALID/)
  assert.throws(() => equip({ badge: 't9' }), /ITEM/)
  assert.deepEqual(equip(rewards).result, free)
  const card = store.player(id)
  assert.deepEqual(card.style, { ...before.style, ...rewards })
  assert.equal(Object.hasOwn(card, 'arcade'), false)
  assert.equal(me().coins, 0)
  assert.deepEqual(me().unlocked, before.unlocked)
  equip({ badge: '', title: '' })
  assert.equal(store.login(token, { id: '123', name: 'Champion', avatar: '' }).result.id, id)
  assert.deepEqual(equip(rewards).result, free)
  assert.deepEqual(me().unlocked, before.unlocked)
})

test('A mixed selection charges only confirmed paid items and rejects excess confirmations atomically', (t) => {
  const { me, equip, medal } = setup(t)
  medal('lights', 15000)
  medal('catch', 42)
  medal('match', 8)
  const style = { frame: 'f1', badge: 'd9' }
  const before = me()
  assert.throws(() => equip(style, ['f1', 'd9']), /INVALID/)
  assert.throws(() => equip(style, []), /ITEM/)
  assert.deepEqual(me(), before)
  assert.deepEqual(equip(style, ['f1']).result, { spent: 55, purchased: ['f1'] })
  assert.deepEqual(equip(style, ['f1']).result, free)
  assert.equal(me().coins, before.coins - 55)
  assert.deepEqual(me().unlocked, ['f1'])
})
