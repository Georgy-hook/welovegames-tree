import { expect } from '@playwright/test'
import { WORLD_TREE } from '../shared/ornaments.mjs'
import { presentCount } from '../src/tree/presentLayout.js'
import { joinSpectators } from './spectators.mjs'

// Each row is a fresh world. Cross milestones from overview and at the
// base of a close-up. Include both isolated updates and busy-room bursts.
const heights = {
  fox: [110, 120, 880],
  keeper: [110, 150, 160],
  penguin: [200, 210, 220],
  '': [220, 340, 350],
  cat: [520, 530, 540],
  elf: [740, 750, 880],
}

export async function growWorld(store, url, clients, filter, account) {
  const [start, overview, detail] = heights[filter]
  const donor = account ?? store.login().result
  if (account) store.act(donor.id, { type: 'figurine', id: 'lamb', visible: true })
  // In the rush each spectator feeds once using their welcome kit.
  const rush = filter === 'fox'
  const people = [donor]
  if (rush) {
    for (let i = overview; i < detail; i += 10) people.push(store.login().result)
  } else store.reward(donor.id, 10000)
  for (let h = 110; !rush && h < detail; h += 10) {
    store.act(donor.id, { type: 'buy', key: 'food' })
    if (h < start) store.act(donor.id, { type: 'feed' })
  }
  expect(store.world().height).toBe(start)
  await joinSpectators(url, people, clients)
  const me = () => store.me(donor.id)
  async function act(action, index = 0) {
    const reply = await clients[index].timeout(4000).emitWithAck('act', action)
    expect(reply.ok, reply.error).toBe(true)
  }
  async function feed(height) {
    const steps = (height - store.world().height) / 10
    if (rush && height === detail) {
      expect(clients.length).toBe(steps + 1)
      await Promise.all(clients.slice(1).map((_, i) => act({ type: 'feed' }, i + 1)))
      expect(store.world().height).toBe(detail)
      return
    }
    const before = me()
    await act({ type: 'feed' })
    // A guaranteed personal mutation must not replace the shared fir.
    expect(me().species).not.toBe(before.species)
    expect(me().color).not.toBe(before.color)
    await Promise.all(Array.from({ length: steps - 1 }, () => act({ type: 'feed' })))
    expect(store.world().height).toBe(height)
  }
  async function share() {
    await act({ type: 'share', id: me().items[0].id })
    expect(store.world().items).toHaveLength(1)
  }
  async function check(page, height) {
    const view = page.locator(account ? '.view[data-view=my]' : '.view[data-view=world]')
    await expect(view).toHaveAttribute('data-tree-seed', String(account ? me().seed : WORLD_TREE.seed))
    if (!account) await expect(view.locator('.winter-star')).toHaveAttribute('data-top', 'community')
    await expect(page.locator('.growth')).toContainText(String(height))
    await expect(view.locator('button[data-present]')).toHaveCount(presentCount(height))
    await expect(view.locator('.winter-fir')).toHaveAttribute('data-presents', 'solid')
  }
  return { start, overview, detail, feed, share, check, rush }
}
