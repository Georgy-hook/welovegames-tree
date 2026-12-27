import { useEffect, useRef, useState } from 'react'
import { Check, Eye } from 'lucide-react'
import { DEFAULT_TINSEL, tinsels } from '../../shared/tinsels.mjs'
import { Coins, Pic } from '../Wardrobe'
import TinselSwatch from './TinselSwatch'
import './tinsel-collection.css'

function material(kind, t) {
  if (kind === 'beads') return t('Бусы', 'Beads')
  if (kind === 'ribbon') return t('Лента', 'Ribbon')
  return t('Мишура', 'Tinsel')
}

export function TinselCollection({ ctx, initial, shop = false, busy, wait }) {
  const { me, t, lang, act, open, notify } = ctx
  const root = useRef(null)
  const pending = useRef(false)
  const owned = new Set([DEFAULT_TINSEL, ...(me.tinsels || [])])
  const entries = shop ? tinsels : tinsels.filter((entry) => owned.has(entry.key))
  const key = me.tinselKey || DEFAULT_TINSEL
  const hasPattern = !!me.tinsel?.turns
  const visible = hasPattern && !me.tinselHidden
  // Start with an owned style, so shopping always requires a deliberate
  // choice before the action under the player's thumb can spend coins.
  const [picked, pick] = useState(initial || key)
  const selected = entries.find((e) => e.key === picked) || entries[0]
  const label = selected[lang]
  const equipped = visible && selected.key === key
  const missing = selected.price - me.coins
  const status = (entry) =>
    visible && entry.key === key ? t('На ёлке', 'Equipped') : t('В рюкзаке', 'Owned')

  function keepVisible(button) {
    // Leave room above the action strip, including after a row wraps.
    requestAnimationFrame(() => {
      if (!button.isConnected || !root.current) return
      const dialog = button.closest('.dialog')
      if (!dialog) return
      const top = dialog.querySelector('header').getBoundingClientRect().bottom
      const footer = root.current.querySelector('.trim-action').getBoundingClientRect()
      const box = button.getBoundingClientRect()
      const bottom = Math.min(footer.top, dialog.getBoundingClientRect().bottom)
      if (box.top < top || box.height > bottom - top) dialog.scrollTop += box.top - top - 4
      else if (box.bottom > bottom) dialog.scrollTop += box.bottom - bottom + 6
    })
  }
  useEffect(() => {
    function resize() {
      const card = root.current?.querySelector('.trim-card:focus')
      if (card) keepVisible(card)
    }
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])

  function navigate(event) {
    const { key, currentTarget, target } = event
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) return
    const buttons = Array.from(currentTarget.children)
    const index = buttons.indexOf(target)
    if (index < 0) return
    event.preventDefault()
    const cols = buttons.filter((button) => button.offsetTop === buttons[0].offsetTop).length
    const next = {
      ArrowLeft: index - 1,
      ArrowRight: index + 1,
      ArrowUp: index >= cols ? index - cols : index,
      ArrowDown: index + cols - (index % cols) < buttons.length ? index + cols : index,
      Home: 0,
      End: buttons.length - 1,
    }[key]
    const button = buttons[Math.min(buttons.length - 1, Math.max(0, next))]
    pick(button.dataset.tinselChoice)
    button.focus({ preventScroll: true })
  }

  async function apply(action) {
    if (busy || pending.current) return
    const el = root.current
    const restore = el.contains(document.activeElement)
    pending.current = true
    wait(true)
    try {
      await act(action)
      if (!el.isConnected) return
      if (action.type === 'buyTinsel')
        notify(t('«' + label + '» теперь в рюкзаке.', label + ' added to your bag.'))
      else if (action.type === 'hideTinsel')
        notify(t('Сняли мишуру. Крепления сохранены.', 'Tinsel removed. Your hooks are saved.'))
      else notify(t('«' + label + '» на вашей ёлке.', label + ' is on your tree.'))
    } catch {
      // The session reports a translated server error.
    } finally {
      pending.current = false
      wait(false)
      if (restore)
        requestAnimationFrame(() => {
          if (el.isConnected && document.activeElement === document.body) {
            el.querySelector('.trim-action .btn')?.focus({ preventScroll: true })
          }
        })
    }
  }

  function action() {
    if (shop) {
      if (owned.has(selected.key))
        return (
          <button
            type="button"
            className="btn"
            key="bag"
            data-tinsel-bag={selected.key}
            disabled={busy}
            onClick={() => open('bag', { tab: 'tinsel', tinselKey: selected.key })}
          >
            <Pic name="bag" />
            {t('В рюкзак', 'Open bag')}
          </button>
        )
      if (missing > 0)
        return (
          <button
            type="button"
            className="btn"
            key="earn"
            data-tinsel-earn={selected.key}
            disabled={busy}
            onClick={() => open('games')}
          >
            {t('Заработать ещё', 'Earn')} <Coins value={missing} />
          </button>
        )
      return (
        <button
          type="button"
          className="btn"
          key={'buy-' + selected.key}
          data-tinsel-buy={selected.key}
          aria-label={t('Купить «' + label + '» за ', 'Buy ' + label + ' for ') + selected.price}
          disabled={busy}
          onClick={() => apply({ type: 'buyTinsel', key: selected.key, price: selected.price })}
        >
          {t('Купить за', 'Buy for')} <Coins value={selected.price} />
        </button>
      )
    }
    if (hasPattern && !equipped)
      return (
        <button
          type="button"
          className="btn"
          key={'equip-' + selected.key}
          data-tinsel-equip={selected.key}
          disabled={busy}
          onClick={() => apply({ type: 'equipTinsel', key: selected.key })}
        >
          {t('Надеть', 'Equip')}
        </button>
      )
    return (
      <>
        <button
          type="button"
          className="btn"
          key="edit"
          data-tinsel-edit={selected.key}
          disabled={busy}
          onClick={() => open('tinsel', selected.key)}
        >
          {equipped ? t('Крепления', 'Adjust hooks') : t('Развесить', 'Hang on tree')}
        </button>
        {equipped && (
          <button
            type="button"
            className="btn soft"
            data-tinsel-hide={selected.key}
            disabled={busy}
            onClick={() => apply({ type: 'hideTinsel' })}
          >
            {t('Снять', 'Remove')}
          </button>
        )}
      </>
    )
  }

  return (
    <section
      className="tinsel-collection"
      ref={root}
      aria-busy={busy}
      aria-label={t('Мишура для своей ёлки', 'Tinsel for your tree')}
      onKeyDown={(e) => {
        if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault()
      }}
    >
      <div className="trim-heading">
        <b>
          {t('Моя коллекция', 'My collection')} ·{' '}
          {tinsels.filter((entry) => owned.has(entry.key)).length} / {tinsels.length}
        </b>
        <small>
          {shop
            ? t(
                'Примерьте мишуру на своей ёлке. Крепления останутся на месте.',
                'Try a style on your tree. Your hooks will stay in place.',
              )
            : hasPattern
              ? t(
                  'Смените мишуру на своей ёлке. Все крепления останутся на месте.',
                  'Switch styles on your own tree without moving the hooks.',
                )
              : t(
                  'Выберите мишуру, затем закрепите её на ветках своей ёлки.',
                  'Choose a style, then hang it on your own tree.',
                )}
        </small>
      </div>
      <div className="trim-picker">
        <div
          className="trim-grid"
          role="group"
          aria-label={t('Выберите мишуру', 'Choose your tinsel')}
          aria-description={t('Меняйте выбор стрелками.', 'Use arrow keys to browse.')}
          onKeyDown={navigate}
        >
          {entries.map((entry) => {
            const active = selected === entry
            const has = owned.has(entry.key)
            return (
              <button
                type="button"
                className="trim-card"
                key={entry.key}
                data-tinsel-choice={entry.key}
                data-owned={has || undefined}
                data-price={entry.price}
                data-equipped={(visible && key === entry.key) || undefined}
                tabIndex={active ? 0 : -1}
                aria-pressed={active}
                disabled={busy}
                aria-label={
                  material(entry.kind, t) +
                  ' · ' +
                  entry[lang] +
                  ' · ' +
                  (has ? status(entry) : t('Цена ', 'Price ') + entry.price)
                }
                onFocus={(event) => {
                  // Pointer focus precedes release. Moving the card then can
                  // drop a tap on a partially visible swatch.
                  if (event.currentTarget.matches(':focus-visible')) keepVisible(event.currentTarget)
                }}
                onClick={(event) => {
                  pick(entry.key)
                  if (event.detail) keepVisible(event.currentTarget)
                }}
              >
                <span className="trim-swatch" aria-hidden="true">
                  <TinselSwatch entry={entry} />
                  {active && <Check size={18} strokeWidth={3} />}
                </span>
                <b>{entry[lang]}</b>
                {has ? <small>{status(entry)}</small> : <Coins value={entry.price} />}
              </button>
            )
          })}
        </div>
        <div className="trim-action">
          <div role="status" aria-atomic="true">
            <small>{owned.has(selected.key) ? status(selected) : material(selected.kind, t)}</small>
            <b>{label}</b>
          </div>
          <div className="trim-buttons">
            {shop && (
              <button
                className="trim-try textbtn"
                type="button"
                disabled={busy}
                data-trim-try={selected.key}
                onClick={() => open('trimPreview', selected.key)}
              >
                <Eye size={17} aria-hidden="true" />
                {t('Примерить', 'Preview')}
              </button>
            )}
            {action()}
          </div>
        </div>
      </div>
    </section>
  )
}
