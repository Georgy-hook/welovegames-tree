import React, { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, ChevronRight, RotateCcw, Shuffle, Upload } from 'lucide-react'
import { byId, cosmetics, slots } from '../../shared/cosmetics.mjs'
import { art } from '../session'
import { Coins } from '../Wardrobe'
import { Portrait, StyledName, IdentityCard, labelOf } from './Identity'
import PhotoCrop from './PhotoCrop'
import './studio.css'

const shelf = Object.fromEntries(slots.map((slot) => [slot, cosmetics.filter((i) => i.slot === slot)]))
const categories = {
  portrait: ['profile/p1', 'Аватары', 'Avatars'],
  frame: ['profile/f1', 'Рамки', 'Frames'],
  banner: ['forest', 'Фоны', 'Covers'],
  badge: ['heart-toy', 'Значки', 'Badges'],
  title: ['ribbon', 'Титулы', 'Titles'],
  ink: ['top-aurora', 'Цвет ника', 'Name color'],
}
const emptyLabel = {
  portrait: ['Лисёнок', 'Little fox'],
  frame: ['Без рамки', 'No frame'],
  banner: ['Площадь ночью', 'Town at night'],
  badge: ['Без значка', 'No badge'],
  title: ['Без титула', 'No title'],
  ink: ['Обычный', 'Default'],
}
const priceFor = (item, me) => (item?.price && !me.unlocked?.includes(item.id) ? item.price : 0)

function Choice({ item, slot, player, me, t, active, choose }) {
  const id = item?.id || ''
  const price = priceFor(item, me)
  const name = item
    ? labelOf(item, t)
    : slot === 'portrait' && player.avatar
      ? t('Моё фото', 'My photo')
      : t(...emptyLabel[slot])
  const status = price
    ? t('Купить за ', 'Buy for ') + price
    : (me.style?.[slot] || '') === id
      ? t('Надето', 'Equipped')
      : item?.price
        ? t('Куплено', 'Owned')
        : t('Бесплатно', 'Free')
  return (
    <button
      type="button"
      className="studio-choice"
      data-style={id || 'default'}
      aria-label={name + ' · ' + status}
      aria-pressed={active}
      onClick={() => choose(id)}
    >
      {active && (
        <span className="choice-tick">
          <Check size={14} strokeWidth={3} />
        </span>
      )}
      {(slot === 'portrait' || slot === 'frame') && (
        <span className="choice-portrait">
          <Portrait
            player={{
              ...player,
              style:
                slot === 'portrait' ? { portrait: id } : { portrait: player.style.portrait, frame: id },
            }}
          />
        </span>
      )}
      {slot === 'banner' && <img className="choice-cover" src={item?.image || art('night')} alt="" />}
      {slot === 'badge' &&
        (item ? <img className="choice-pin" src={item.image} alt="" /> : <RotateCcw size={26} />)}
      <span
        className="choice-title"
        style={
          slot === 'ink' && item ? { '--look-dark': item.night, '--look-light': item.day } : undefined
        }
      >
        {name}
      </span>
      <span className="choice-price">{price ? <Coins value={price} /> : status}</span>
    </button>
  )
}

export default function Studio({ ctx: { me, act, notify, t, open }, initial = {} }) {
  const [slot, tab] = useState(initial.slot || 'portrait')
  const [edits, set] = useState(initial.edits || {})
  const [avatar, photo] = useState(initial.avatar ?? initial.account?.avatar)
  const [file, crop] = useState(null)
  const [checking, checkout] = useState(false)
  const [busy, wait] = useState(false)
  const lock = useRef(false),
    input = useRef(),
    rack = useRef(),
    panel = useRef()
  const changedPhoto = avatar !== undefined && avatar !== me.avatar
  const style = { ...me.style, ...(changedPhoto ? { portrait: '' } : {}), ...edits }
  const look = { ...me, style, avatar: avatar ?? me.avatar }
  const delta = Object.fromEntries(
    slots.filter((k) => style[k] !== me.style?.[k]).map((k) => [k, style[k] || '']),
  )
  const changed = Object.keys(delta).length > 0 || changedPhoto
  const order = Object.values(delta)
    .map((id) => byId.get(id))
    .filter((item) => priceFor(item, me))
  const total = order.reduce((n, item) => n + item.price, 0)
  const missing = total - me.coins
  const confirm = checking && total > 0 && missing <= 0
  useEffect(() => {
    if (!total || missing > 0) checkout(false)
  }, [total, missing])
  useEffect(() => {
    if (rack.current) rack.current.scrollTop = 0
  }, [slot, confirm, file])
  useEffect(() => {
    if (confirm) panel.current?.querySelector('.studio-cancel')?.focus({ preventScroll: true })
    if (panel.current) panel.current.closest('.dialog').scrollTop = 0
  }, [confirm, file])
  function choose(id) {
    set({ ...edits, [slot]: id })
  }
  function selectTab(e) {
    if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return
    const buttons = [...e.currentTarget.querySelectorAll('button')]
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    const destination =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? buttons.length - 1
          : step
            ? (buttons.indexOf(e.target) + step + buttons.length) % buttons.length
            : null
    if (destination === null) return
    e.preventDefault()
    buttons[destination].focus()
    tab(buttons[destination].dataset.slot)
  }
  function shuffle() {
    // Only mix free and owned items. A random look never puts anything in the cart.
    set(
      Object.fromEntries(
        slots.map((k) => {
          const choices = shelf[k].filter((i) => !priceFor(i, me) && i.id !== style[k])
          return [k, choices[Math.floor(Math.random() * choices.length)]?.id || '']
        }),
      ),
    )
  }
  function reset() {
    set({})
    photo(undefined)
    checkout(false)
  }
  function back() {
    if (confirm) {
      checkout(false)
      return
    }
    if (initial.shop) open('shop')
    else open('profile', initial.account)
  }
  async function save() {
    if (lock.current || !changed || missing > 0) return
    if (total && !confirm) {
      checkout(true)
      return
    }
    lock.current = true
    wait(true)
    try {
      const receipt = await act({
        type: 'profile',
        style: delta,
        purchase: order.map((i) => i.id),
        ...(changedPhoto ? { avatar } : {}),
      })
      if (!panel.current) return
      open('profile', { name: initial.account?.name })
      notify(
        receipt.spent
          ? t('Готово! Списано ', 'Saved! Spent ') + receipt.spent + t(' мон.', ' coins.')
          : t('Оформление сохранено', 'Look saved'),
      )
    } catch {
    } finally {
      lock.current = false
      wait(false)
    }
  }
  if (file)
    return (
      <PhotoCrop
        {...{ t, file, notify }}
        onCancel={() => crop(null)}
        onApply={(source) => {
          photo(source)
          choose('')
          crop(null)
        }}
      />
    )
  return (
    <div
      ref={panel}
      className={'studio' + (confirm ? ' is-review' : '')}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && (confirm || busy)) {
          e.preventDefault()
          if (!busy) checkout(false)
        }
      }}
    >
      <div className="studio-head">
        <button className="studio-back" disabled={busy} onClick={back} aria-label={t('Назад', 'Back')}>
          <ArrowLeft size={18} />
          <span>
            {confirm
              ? t('Изменить', 'Edit')
              : initial.shop
                ? t('Магазин', 'Shop')
                : t('Профиль', 'Profile')}
          </span>
        </button>
        <span className="studio-balance" title={String(me.coins)}>
          <Coins
            value={
              me.coins > 99999
                ? new Intl.NumberFormat(t('ru', 'en'), {
                    notation: 'compact',
                    maximumFractionDigits: 1,
                  }).format(me.coins)
                : me.coins
            }
          />
        </span>
      </div>
      <div className="studio-preview">
        <IdentityCard player={look} t={t} />
        {!confirm && (
          <div className="look-tools">
            <button
              onClick={shuffle}
              aria-label={t('Случайно', 'Shuffle')}
              disabled={busy}
              title={t('Случайный образ из доступных вещей', 'Shuffle items you already have')}
            >
              <Shuffle size={17} />
              {t('Случайно', 'Shuffle')}
            </button>
            <button
              onClick={reset}
              aria-label={t('Сбросить', 'Reset')}
              title={t('Отменить изменения', 'Reset look')}
              disabled={busy || !changed}
            >
              <RotateCcw size={16} />
              {t('Сбросить', 'Reset')}
            </button>
          </div>
        )}
      </div>
      {!confirm && (
        <nav aria-label={t('Оформление', 'Appearance')} className="studio-tabs" onKeyDown={selectTab}>
          {slots.map((k) => {
            const [icon, ru, en] = categories[k]
            const chosen = priceFor(byId.get(style[k]), me)
            return (
              <button
                key={k}
                data-slot={k}
                aria-pressed={slot === k}
                disabled={busy}
                onClick={() => tab(k)}
              >
                <img alt="" src={art(icon)} />
                <span>{t(ru, en)}</span>
                {!!chosen && <i aria-hidden="true" />}
              </button>
            )
          })}
        </nav>
      )}
      <div className="studio-scroll" ref={rack} key={confirm ? 'order' : slot}>
        {confirm ? (
          <div className="studio-review">
            <h3>{t('Проверить покупку', 'Review purchase')}</h3>
            <small>
              {t(
                'Платите один раз. Снять и надеть снова можно бесплатно.',
                'Buy once and switch back any time for free.',
              )}
            </small>
            <ul>
              {order.map((item) => (
                <li key={item.id}>
                  <img src={item.image || art(categories[item.slot][0])} alt="" />
                  <span>{labelOf(item, t)}</span>
                  <Coins value={item.price} />
                </li>
              ))}
            </ul>
            <div className="review-balance">
              {t('Останется', 'Balance after purchase')} <Coins value={me.coins - total} />
            </div>
            {!me.twitch && (
              <small>
                {t(
                  'Без Twitch коллекция доступна только в этом браузере.',
                  'Without Twitch your collection stays in this browser.',
                )}
              </small>
            )}
          </div>
        ) : (
          <>
            {slot === 'portrait' && (
              <div className="studio-upload">
                <button type="button" onClick={() => input.current.click()} disabled={busy}>
                  <Upload size={17} />
                  {t('Загрузить фото', 'Upload photo')}
                </button>
                {look.avatar && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      photo('')
                      choose('')
                    }}
                  >
                    {t('Убрать фото', 'Remove photo')}
                  </button>
                )}
                <input
                  ref={input}
                  hidden
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    crop(e.target.files[0] || null)
                    e.target.value = ''
                  }}
                />
              </div>
            )}
            <div
              className={'studio-grid grid-' + slot}
              role="group"
              aria-label={t(...categories[slot].slice(1))}
            >
              {[null, ...shelf[slot]].map((item) => (
                <Choice
                  key={item?.id || 'default'}
                  player={look}
                  active={(style[slot] || '') === (item?.id || '')}
                  {...{ item, slot, me, t, choose }}
                />
              ))}
            </div>
            {['frame', 'ink', 'badge', 'title'].includes(slot) && (
              <section className="studio-examples">
                <div>
                  <small>{t('В чате игры', 'In game chat')}</small>
                  <div className="example-msg">
                    <StyledName player={look} t={t} /> {t('Привет, чат!', 'Hey, chat!')}
                  </div>
                </div>
                <div>
                  <small>{t('В рейтинге', 'In rankings')}</small>
                  <div className="example-rank">
                    <span className="example-face">
                      <Portrait player={look} />
                    </span>
                    <StyledName player={look} t={t} />
                  </div>
                </div>
              </section>
            )}
          </>
        )}
      </div>
      <div className="studio-footer">
        {confirm ? (
          <button className="btn soft studio-cancel" disabled={busy} onClick={() => checkout(false)}>
            {t('Назад', 'Back')}
          </button>
        ) : missing > 0 ? (
          <button
            className="studio-earn"
            aria-label={t('Заработать монеты в мини-играх', 'Earn coins in mini-games')}
            onClick={() => open('games', { studio: { ...initial, slot, edits, avatar } })}
          >
            <span>
              {t('Не хватает ', 'Short by ')}
              <Coins value={missing} /> <small>{t('Заработать', 'Earn coins')}</small>
            </span>
            <ChevronRight size={17} />
          </button>
        ) : (
          <small aria-live="polite">
            {!changed
              ? t('Примерка бесплатна', 'Try anything for free')
              : total
                ? t('К покупке · ', 'Items to buy · ') + order.length
                : t('Без доплаты', 'No charge')}
          </small>
        )}
        <button
          className={'btn ' + (confirm ? 'studio-confirm' : 'studio-save')}
          disabled={busy || !changed || missing > 0}
          onClick={save}
        >
          {busy
            ? t('Сохраняем…', 'Saving…')
            : confirm
              ? t('Купить', 'Buy')
              : total
                ? t('Далее', 'Review')
                : t('Сохранить', 'Save')}
          {!!total && <Coins value={total} />}
        </button>
      </div>
    </div>
  )
}
