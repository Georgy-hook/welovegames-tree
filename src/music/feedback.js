import { playFx } from './effects.js'
import { motionAllowed } from '../motion.js'

// Dedicated controls have more precise triggers than a click (touch steering,
// dragging, time of impact, and confirmed payouts). A generic click here
// would both double the sound and give feedback for rejected actions.
const own = [
  '.plant',
  '.topper-picker',
  '.figure-field [data-figure]',
  '.gift-sound',
  '.fx-mixer',
  '.wg-round .wg-stage',
  '.wg-pad',
  '.wg-sound',
  '.wg-music',
  '.wg-grid',
  '.wg-snake',
  '.wg-catch',
  '.draw-play',
  '.prize-skip',
  '.ticket-view',
  '[data-hourly-coins]',
  '[data-buy]',
  '[data-lab-vote]',
  '[data-lab-donate]',
  '.hourly',
  '.actions .emerald',
  '.chat-form',
  '[data-fx="off"]',
].join(',')

export function menuFeedback(event) {
  const button = event.target.closest?.('button,a[href],summary,[role="button"]')
  if (
    !button ||
    button.matches(':disabled,[aria-disabled="true"],[aria-busy="true"]') ||
    button.closest(own)
  )
    return
  const scope = button.closest('.modal-games') ? 'arcade' : 'ui'
  let name = 'tap'
  if (button.matches('.gramophone,.music-toggle,.music-play,.music-skip,.music-next,.music-song'))
    name = 'switch'
  else if (button.matches('.shortcut.bag')) name = 'zip'
  else if (button.matches('.close,.music-close')) name = 'page'
  else if (button.matches('.product-card,[data-item]')) name = 'glass'
  else if (button.matches('.market,.purse')) name = 'knock'
  else if (button.matches('.tree-tabs button,.menulist button,.identity .square,.shortcut,.wg-choice'))
    name = 'card'
  else if (button.matches('[aria-pressed], [role="tab"]')) name = 'switch'
  else if (button.matches('.btn.danger')) name = 'tick'
  playFx(name, { scope, volume: name === 'glass' ? 0.64 : 0.84 })

  // Use the existing artwork itself for the confirmation flash. The pulse
  // has no layout or pointer hit area, and survives selection in a list.
  if (
    button.closest(
      '.menu-preferences,.menulist,.tree-tabs,.collection,.studio,.wg-lobby,.shortcuts,.shelves',
    ) &&
    motionAllowed()
  ) {
    const target = button.querySelector('img') || button
    target.animate?.(
      [{ filter: 'brightness(1.34) saturate(1.2)' }, { filter: 'brightness(1) saturate(1)' }],
      { duration: 225, easing: 'ease-out' },
    )
  }
}

const actions = {
  hourlyCoins: 'coins',
  sell: 'coins',
  buyTopper: 'chest',
  buyTinsel: 'chest',
  paint: 'sparkle',
  equipTinsel: 'hang',
  hideTinsel: 'bag',
  share: 'hang',
  labDonate: 'sparkle',
  labVote: 'pop',
  give: 'page',
  graft: 'growth',
  sendGene: 'page',
  auctionBuy: 'chest',
  auctionBid: 'coins',
  auctionList: 'page',
  auctionCancel: 'bag',
  vote: 'pop',
  remove: 'bag',
  steal: 'zip',
  profile: 'sparkle',
  chat: 'tick',
}

// Only the initiating tab receives this acknowledgement. Never listen to raw
// balance changes or shared tree snapshots for sounds.
export function confirmedFx(action, result) {
  const name =
    action.type === 'buy'
      ? action.key === 'box'
        ? null
        : 'chest'
      : action.type === 'profile' && result?.spent
        ? 'chest'
        : actions[action.type]
  const scope = [
    'share',
    'labDonate',
    'labVote',
    'remove',
    'graft',
    'equipTinsel',
    'hideTinsel',
  ].includes(action.type)
    ? 'tree'
    : 'reward'
  if (name) playFx(name, { scope, volume: name === 'tick' ? 0.45 : 1 })
}
