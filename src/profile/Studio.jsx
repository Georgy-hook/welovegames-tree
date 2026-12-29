import React, { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, ChevronRight, LockKeyhole, RotateCcw, Shuffle } from 'lucide-react'
import { medalCount } from '../../shared/arcade.mjs'
import { byId, cosmetics, slots } from '../../shared/cosmetics.mjs'
import { discoveryCount } from '../../shared/discoveries.mjs'
import { art } from '../session'
import { Coins } from '../Wardrobe'
import { Portrait, StyledName, IdentityCard, labelOf } from './Identity'
import PhotoCrop, { PhotoUpload } from './PhotoCrop'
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
const locked = (item, medals, finds) => (item?.medals ?? 0) > medals || (item?.discoveries ?? 0) > finds

function Choice({ item, slot, player, me, medals, finds, t, active, choose, busy }) {
  const id = item?.id || ''
  const price = priceFor(item, me)
  const pending = locked(item, medals, finds)
  const album = !!item?.discoveries
  const name = item
    ? labelOf(item, t)
    : slot === 'portrait' && player.avatar
      ? t('Моё фото', 'My photo')
      : t(...emptyLabel[slot])
  const status = price
    ? t('Купить за ', 'Buy for ') + price
    : (me.style?.[slot] || '') === id
      ? t('Надето', 'Equipped')
      : item?.medals || album
        ? t('Получено', 'Earned')
        : item?.price
          ? t('Куплено', 'Owned')
          : t('Бесплатно', 'Free')
  return (
    <button
      type="button"
      disabled={busy || (pending && !album)}
      aria-disabled={(pending && album) || undefined}
      data-locked={pending || undefined}
      data-album={album || undefined}
      className="studio-choice"
      data-style={id || 'default'}
      aria-description={
        pending
          ? album
            ? t('Соберите все находки в альбоме Ути', 'Complete Ducky’s album to earn this badge')
            : t('Получите медали в разных мини-играх', 'Earn medals in different mini-games')
          : price
            ? status
            : undefined
      }
      aria-pressed={active}
      onClick={pending ? undefined : () => choose(id)}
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
      <span className="choice-price" aria-live={album ? 'polite' : undefined}>
        {pending ? (
          <>
            {album ? t('Находки Ути', 'Ducky’s finds') : t('Медали за мини-игры', 'Mini-game medals')}
            <b>
              <LockKeyhole aria-hidden size={13} /> {album ? finds : medals}/
              {album ? item.discoveries : item.medals}
            </b>
          </>
        ) : price ? (
          <Coins value={price} />
        ) : (
          status
        )}
      </span>
    </button>
  )
}

export default function Studio({ ctx: { me, act, notify, t, open, clockOffset }, initial = {} }) {
  const [slot, tab] = useState(initial.slot || 'portrait')
  const [edits, set] = useState(initial.edits || {})
  const [avatar, photo] = useState(initial.avatar ?? initial.account?.avatar)
  const [file, crop] = useState(null)
  const [checking, checkout] = useState(false)
  const [busy, wait] = useState(false)
  const lock = useRef(false)
  const rack = useRef()
  const panel = useRef()
  const upload = useRef()
  const previous = useRef({})
  const focusReward = useRef(initial.focusReward)
  const savedScroll = useRef(initial.scroll ?? 0)
  const changedPhoto = avatar !== undefined && avatar !== me.avatar
  const medals = medalCount(me.arcade)
  const finds = discoveryCount(me)
  const style = { ...me.style, ...(changedPhoto && avatar ? { portrait: '' } : {}) }
  // A draft restored after a game must still match the current player's achievements.
  for (const [key, id] of Object.entries(edits)) {
    if (!locked(byId.get(id), medals, finds)) style[key] = id
  }
  const look = {
    ...me,
    name: initial.account?.name?.normalize('NFKC').trim().replace(/\s+/gu, ' ') || me.name,
    style,
    avatar: avatar ?? me.avatar,
  }
  const delta = Object.fromEntries(
    slots.filter((k) => style[k] !== me.style?.[k]).map((k) => [k, style[k] || '']),
  )
  const changed = Object.keys(delta).length > 0 || changedPhoto
  const order = Object.values(delta)
    .map((id) => byId.get(id))
    .filter((item) => priceFor(item, me))
  const total = order.reduce((n, item) => n + item.price, 0)
  const missing = total - me.coins
  // Checkout is valid only for the items the player actually reviewed.
  const signature = order.map((item) => item.id).join(',')
  const confirm = checking === signature && total > 0 && missing <= 0
  // Review and Buy occupy the same position. Require a separate gesture, including
  // touch browsers that report both taps with click.detail === 1.
  const [canBuy, allowBuy] = useState(false)
  useEffect(() => {
    if (!confirm) {
      allowBuy(false)
      return
    }
    const timer = setTimeout(() => allowBuy(true), 350)
    return () => clearTimeout(timer)
  }, [confirm])
  useEffect(() => {
    if (checking && !confirm && !busy) {
      checkout(false)
      notify(
        t('Состав покупки изменился. Проверьте выбор.', 'The order changed. Review your selection.'),
      )
    }
  }, [checking, confirm, busy, notify, t])
  useEffect(() => {
    const old = previous.current
    previous.current = { slot, confirm, file }
    if (!panel.current) return
    const dialog = panel.current.closest('.dialog')
    dialog.scrollTop = 0
    if (confirm) panel.current.querySelector('.studio-cancel')?.focus({ preventScroll: true })
    else {
      if (old.slot && old.slot !== slot) savedScroll.current = 0
      rack.current.scrollTop = savedScroll.current
      if (focusReward.current) {
        // The album can point to a badge without changing the saved or
        // previewed look. Keep the progress readable before it is earned.
        const reward = byId.get(focusReward.current)
        if (reward?.slot === slot) {
          const choice = rack.current.querySelector('[data-style="' + reward.id + '"]')
          choice?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
          choice?.focus({ preventScroll: true })
        }
        focusReward.current = null
      }
      if (old.confirm)
        (
          panel.current.querySelector('.studio-save:enabled,.studio-earn') ??
          panel.current.querySelector('.studio-tabs [aria-pressed=true]')
        )?.focus({ preventScroll: true })
      if (old.file) upload.current?.focus()
    }
    function cancelReview(e) {
      if (confirm || lock.current) {
        e.preventDefault()
        if (!lock.current) checkout(false)
      }
    }

    const shelf = rack.current
    const resize = new ResizeObserver(() => {
      shelf.querySelector(':focus-visible')?.scrollIntoView({ block: 'center', behavior: 'instant' })
    })
    resize.observe(shelf)
    dialog.addEventListener('cancel', cancelReview)
    return () => {
      resize.disconnect()
      dialog.removeEventListener('cancel', cancelReview)
    }
  }, [slot, confirm, file])
  function choose(id) {
    const next = { ...edits, [slot]: id }
    if (id === me.style[slot] && !(slot === 'portrait' && changedPhoto)) delete next[slot]
    set(next)
  }
  function selectTab(e) {
    if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return
    const buttons = [...e.currentTarget.querySelectorAll('button')]
    const columns = buttons.filter((button) => button.offsetTop === buttons[0].offsetTop).length
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: columns, ArrowUp: -columns }[e.key]
    if (Math.abs(step) === buttons.length) return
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
          const choices = shelf[k].filter(
            (i) => !locked(i, medals, finds) && !priceFor(i, me) && i.id !== style[k],
          )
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
  const backLabel = confirm
    ? t('Изменить', 'Edit')
    : initial.discoveries
      ? t('Альбом', 'Album')
      : initial.shop
        ? t('Магазин', 'Shop')
        : t('Профиль', 'Profile')
  function back() {
    if (confirm) {
      checkout(false)
      return
    }
    if (initial.discoveries) open('discoveries')
    else if (initial.shop) open('shop')
    else open('profile', initial.account)
  }
  async function save() {
    if (lock.current || !changed || missing > 0) return
    if (total && !confirm) {
      savedScroll.current = rack.current.scrollTop
      checkout(signature)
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
    } catch (error) {
      // Another tab can use the last upload while this outfit is being reviewed.
      if (error.message === 'AVATAR_LIMIT') {
        checkout(false)
        tab('portrait')
        savedScroll.current = 0
        rack.current?.scrollTo(0, 0)
      }
    } finally {
      lock.current = false
      wait(false)
    }
  }
  if (file)
    return (
      <PhotoCrop
        {...{ t, file, notify }}
        onClose={() => crop(null)}
        onApply={(source) => {
          photo(source)
          set({ ...edits, portrait: '' })
        }}
      />
    )
  return (
    <div ref={panel} aria-busy={busy} className={'studio' + (confirm ? ' is-review' : '')}>
      <div className="studio-head">
        <button className="studio-back" disabled={busy} onClick={back} aria-label={backLabel}>
          <ArrowLeft size={18} />
          <span>{backLabel}</span>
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
      <div
        className="studio-scroll"
        tabIndex={confirm ? 0 : undefined}
        ref={rack}
        key={confirm ? 'order' : slot}
      >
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
            {changedPhoto && (
              <small>
                {avatar
                  ? t('Загруженное фото будет сохранено.', 'Your uploaded photo will be saved.')
                  : t('Загруженное фото будет удалено.', 'Your uploaded photo will be removed.')}
              </small>
            )}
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
                <PhotoUpload
                  t={t}
                  resets={me.avatarResets}
                  clockOffset={clockOffset}
                  pending={changedPhoto && !!avatar}
                  ref={upload}
                  disabled={busy}
                  onSelect={(file) => {
                    savedScroll.current = rack.current.scrollTop
                    crop(file)
                  }}
                />
                {(changedPhoto || look.avatar) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      photo(changedPhoto ? undefined : '')
                      // Removing the stored photo must not remove the equipped portrait.
                      if (avatar && !style.portrait) set({ ...edits, portrait: me.style.portrait })
                    }}
                  >
                    {!changedPhoto && style.portrait && (
                      <img className="saved-photo" src={look.avatar} alt="" />
                    )}{' '}
                    {changedPhoto
                      ? t('Отменить смену фото', 'Undo photo change')
                      : t('Убрать фото', 'Remove photo')}
                  </button>
                )}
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
                  {...{ item, slot, me, medals, finds, t, choose, busy }}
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
            aria-description={t('Заработать монеты в мини-играх', 'Earn coins in mini-games')}
            onClick={() =>
              open('games', {
                studio: {
                  ...initial,
                  slot,
                  edits,
                  avatar,
                  focusReward: undefined,
                  scroll: rack.current.scrollTop,
                },
              })
            }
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
          disabled={busy || !changed || missing > 0 || (confirm && !canBuy)}
          onClick={(event) => {
            if (!confirm || event.detail <= 1) save()
          }}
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
