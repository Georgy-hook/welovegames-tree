import React, { useRef, useState } from 'react'
import { art, hud } from './session'
import { toppers } from './toppers'
import { FlipIcon } from './FlipIcon'
import './item-frames.css'

export function Pic({ name }) {
  if (name.startsWith('top-')) return <img alt="" className="ui-icon" src={art(name)} />
  return <FlipIcon name={name} src={art(name)} className="ui-icon" />
}
export function EarnIcon() {
  return <img className="ui-icon earn-coins" src="/art/interface/coins.webp" alt="" draggable={false} />
}
export function Coins({ value }) {
  return (
    <span className="coins">
      <img src={hud('coin')} alt="" fetchPriority="high" />
      {value}
    </span>
  )
}
export function Wardrobe({ initial, ctx: { t, me, open, act, notify, lang, shared, guest } }) {
  const [selection, pick] = useState(() => toppers.find((item) => item.key === initial)?.key)
  const picked = selection || me.topper || 'gold'
  const [busy, wait] = useState(false)
  const wardrobe = useRef(null)
  const entry = toppers.find((e) => e.key === picked) || toppers[0]
  const has = me.toppers || ['gold']
  const owned = has.includes(picked)
  const equipped = picked === (me.topper || 'gold')
  const cost = entry.price - me.coins
  async function wear() {
    if (busy || equipped) return
    wait(true)
    try {
      await act({ type: owned ? 'equipTopper' : 'buyTopper', key: picked })
      if (!wardrobe.current) return
      notify(t('Новая верхушка на вашей ёлке!', 'Your tree has a new topper!'))
      open(null)
    } catch {
    } finally {
      wait(false)
    }
  }
  return (
    <div className="stack wardrobe" ref={wardrobe}>
      <div className="fitting" aria-live="polite" aria-atomic="true">
        <img key={picked} alt="" src={art('top-' + picked)} />
        <div>
          <h3>{entry[lang]}</h3>
          <div>
            {equipped ? (
              t('На вашей ёлке', 'On your tree')
            ) : owned ? (
              t('В коллекции', 'In your collection')
            ) : (
              <Coins value={entry.price} />
            )}
          </div>
        </div>
      </div>
      <div className="products" role="group" aria-label={t('Верхушки', 'Toppers')}>
        {toppers.map((e) => (
          <button
            key={e.key}
            disabled={busy}
            className="product-card"
            data-topper={e.key}
            onClick={(event) => {
              pick(e.key)
              const card = event.currentTarget
              requestAnimationFrame(() => {
                const action = wardrobe.current?.querySelector(':scope > .btn')
                if (!card.isConnected || !action || card.getAttribute('aria-pressed') !== 'true') return
                const dialog = card.closest('.dialog')
                const available = dialog.clientHeight - dialog.querySelector('header').offsetHeight - 24
                // Keep keyboard focus in view even on a short landscape screen.
                if (
                  action.getBoundingClientRect().bottom - card.getBoundingClientRect().top <=
                  available
                )
                  action.scrollIntoView({ block: 'nearest' })
              })
            }}
            aria-pressed={e.key === picked}
          >
            <Pic name={'top-' + e.key} />
            <b>{e[lang]}</b>
            {has.includes(e.key) ? (
              <small>{e.key === me.topper ? t('На ёлке', 'Equipped') : t('В коллекции', 'Owned')}</small>
            ) : (
              <Coins value={e.price} />
            )}
          </button>
        ))}
      </div>
      {/* A live balance update must not turn a held Space on Earn into a purchase. */}
      {!owned && cost > 0 ? (
        <button key="earn" className="btn" onClick={() => open('games')}>
          <EarnIcon />
          {t('Не хватает', 'Earn')} <Coins value={cost} /> {t('· Играть', 'more in games')}
        </button>
      ) : (
        <button
          key={(owned ? 'equip-' : 'buy-') + picked}
          className="btn"
          disabled={busy || equipped}
          onClick={wear}
          aria-label={
            equipped
              ? undefined
              : owned
                ? t('Надеть ', 'Equip ') + entry[lang]
                : t('Купить и надеть ', 'Buy and equip ') + entry[lang] + ' · ' + entry.price
          }
        >
          {equipped ? (
            t('Уже на ёлке', 'Already on your tree')
          ) : owned ? (
            t('Надеть', 'Equip')
          ) : (
            <>
              {t('Купить и надеть за', 'Buy and equip for')} <Coins value={entry.price} />
            </>
          )}
        </button>
      )}
      <small>
        {shared || guest
          ? t('Верхушки меняются только на вашей ёлке.', 'Toppers apply only to your own tree.')
          : t(
              'Меняйте верхушки сколько угодно. Все купленные останутся у вас.',
              'Switch as often as you like. You keep every topper you buy.',
            )}
      </small>
    </div>
  )
}
