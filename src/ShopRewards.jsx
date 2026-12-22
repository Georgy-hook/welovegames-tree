import React, { useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, ChevronRight, Clock3 } from 'lucide-react'
import { DRAW, HOUR, HOURLY_COINS } from '../shared/draw.mjs'
import { BAG_CAPACITY } from '../shared/limits.mjs'
import { art, clock, fallback } from './session'
import { useClock } from './Clock'
import { rarityName } from './collection'
import { Coins } from './Wardrobe'
import './shop-rewards.css'

const coins = (amount, t) => amount + t(' монет', ' coins')
const chance = 100 - DRAW.miss.chance

function useCountdown(deadline, offset = 0) {
  const local = (deadline || 0) - offset
  const now = useClock(local)
  return Math.max(0, Math.min(HOUR, local - now))
}

// State from the server reaches every tab, even if the initiating tab loses
// the acknowledgement. Never roll a result or increment a balance locally.
function useClaim({ act, me, status, clockOffset }, type) {
  const cash = type === 'hourlyCoins'
  const remaining = useCountdown(cash ? me.coinsAt : me.lotteryAt, clockOffset)
  const [pending, setPending] = useState(false)
  const lock = useRef(false)
  const disabled = !!remaining || pending || status !== 'online'
  async function claim(event) {
    if (disabled || lock.current || event.detail > 1) return
    lock.current = true
    setPending(true)
    try {
      await act({ type })
    } catch {
      // useSession reports connection and server errors.
    } finally {
      lock.current = false
      setPending(false)
    }
  }
  return { remaining, pending, disabled, claim }
}

export function ShopRewards({ ctx, busy, enter }) {
  const { t, me, clockOffset } = ctx
  const cash = useClaim(ctx, 'hourlyCoins')
  const ticket = useCountdown(me.lotteryAt, clockOffset)
  const amount = coins(HOURLY_COINS, t)
  const next = t('Через ', 'In ') + clock(cash.remaining)
  const credited = cash.remaining > HOUR - 3200
  return (
    <section className="shop-perks" aria-label={t('Бесплатно раз в час', 'Free every hour')}>
      <button
        type="button"
        data-hourly-coins=""
        className="shop-perk"
        data-wait={cash.remaining ? (credited ? 'credited' : 'waiting') : undefined}
        aria-disabled={cash.disabled || busy}
        aria-label={
          cash.remaining
            ? amount + '. ' + next
            : t(`Забрать ${amount} бесплатно раз в час`, `Claim ${amount} free every hour`)
        }
        onClick={(event) => !busy && cash.claim(event)}
      >
        <img src={art('draw/pouch')} alt="" />
        <span>
          <b>
            {!cash.remaining && <span className="perk-wide">{t('Забрать ', 'Claim ')}</span>}
            {credited && '+'}
            {amount}
          </b>
          <small>
            {cash.remaining ? (
              next
            ) : cash.pending ? (
              t('Зачисляем…', 'Claiming…')
            ) : (
              <>
                <span className="perk-wide">{t('Бесплатно раз в час', 'Free every hour')}</span>
                <span className="perk-narrow">{t('Забрать', 'Claim')}</span>
              </>
            )}
          </small>
        </span>
      </button>
      <button
        type="button"
        data-open-draw=""
        className="shop-perk"
        data-wait={!!ticket || undefined}
        aria-label={
          ticket
            ? t(
                `Лотерея. Посмотреть результат. Новый билет через ${clock(ticket)}`,
                `Lottery. View result. Next ticket in ${clock(ticket)}`,
              )
            : undefined
        }
        disabled={busy}
        onClick={enter}
      >
        <img src={art('draw/ticket')} alt="" />
        <span>
          <b>
            {t('Лотерея', 'Lottery')} <ChevronRight size={17} aria-hidden="true" />
          </b>
          <small>
            {ticket ? (
              <>
                <span className="perk-wide">{t('Билет через ', 'Ticket in ')}</span>
                {clock(ticket)}
              </>
            ) : (
              <>
                <span className="perk-wide">{t('Бесплатный билет', 'Free ticket')}</span>
                <span className="perk-narrow">{t('Бесплатно', 'Free ticket')}</span>
              </>
            )}
          </small>
        </span>
      </button>
      <span className="sr-only" role="status">
        {credited && t(`Зачислено ${amount}`, `Added ${amount}`)}
      </span>
    </section>
  )
}

function DrawStage({ ctx, result }) {
  const { t, me, lookup, open } = ctx
  const initial = useRef(result?.at)
  const reveal = !!result && result.at !== initial.current
  const gift = result?.item
  const entry = gift && lookup(gift)
  const own = gift && me.items.some((item) => item.id === gift.id)
  const miss = result?.kind === 'miss'
  const converted = result?.kind === 'gift' && !gift
  let image = art('draw/globe')
  let title = t('Снежная лотерея', 'Snowfall lottery')
  let subtitle = t('Один бесплатный билет в час', 'One free ticket every hour')
  if (miss) {
    image = art('draw/fox')
    title = t('В этот раз без приза', 'No prize this time')
    subtitle = t('Монеты остались у вас', 'You kept all your coins')
  } else if (gift) {
    image = entry.image
    title = entry.name
    subtitle = own
      ? rarityName(entry, t) + t(' игрушка', ' ornament') + (entry.animated ? ' · GIF' : '')
      : t('Этой игрушки уже нет в рюкзаке', 'This prize is no longer in your bag')
  } else if (result) {
    image = art('draw/pouch')
    title = '+' + coins(result.coins, t)
    subtitle = converted
      ? t(
          'Рюкзак был полон. Вместо игрушки вы получили монеты.',
          'Your bag was full, so you got coins instead.',
        )
      : result.kind === 'jackpot'
        ? t('Главный приз!', 'Grand prize!')
        : t('Вы выиграли!', 'You won!')
  }
  return (
    <div className="draw-stage">
      <div
        key={result?.at ?? 'ready'}
        className="draw-scene"
        data-draw-result={result ? '' : undefined}
        data-kind={result?.kind}
        data-reveal={reveal || undefined}
      >
        {reveal && <img className="draw-flip" src={art('draw/ticket')} alt="" />}
        <img className="draw-object" src={image} alt="" onError={gift ? fallback : undefined} />
        <div className="draw-caption">
          <h3>{title}</h3>
          <p>{subtitle}</p>
          {own && (
            <button className="draw-inspect" onClick={() => open('bag', gift.id)}>
              {t('В рюкзак', 'View in bag')}
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function DrawOdds({ full, result, t }) {
  const merge = full && DRAW.coins.coins === DRAW.gift.coins
  const win = merge && result?.kind === 'gift' ? 'coins' : result?.kind
  const rows = [
    ['coins', 'coin', coins(DRAW.coins.coins, t)],
    ['jackpot', 'draw/pouch', coins(DRAW.jackpot.coins, t)],
  ]
  if (!merge) {
    const gift = full
      ? coins(DRAW.gift.coins, t)
      : t('Редкая игрушка или лучше', 'Rare or better ornament')
    rows.splice(1, 0, ['gift', 'gift', gift])
  }
  return (
    <div className="draw-odds">
      <div className="spread">
        <b>
          {t('Шанс выиграть', 'Chance to win')} {chance}%
        </b>
        <small>
          {t('Без приза', 'No prize')} {DRAW.miss.chance}%
        </small>
      </div>
      <ul>
        {rows.map(([kind, icon, label]) => (
          <li key={kind} aria-current={win === kind || undefined}>
            <img src={art(icon)} alt="" />
            <span>{label}</span>
            <b>
              {win === kind && <Check size={18} aria-hidden="true" />}
              {DRAW[kind].chance + (merge && kind === 'coins' ? DRAW.gift.chance : 0)}%
            </b>
          </li>
        ))}
      </ul>
      {full && (
        <small>
          {t(
            `Если рюкзак полон, вместо игрушки выпадает ${coins(DRAW.gift.coins, t)}.`,
            `A full bag turns the ornament prize into ${coins(DRAW.gift.coins, t)}.`,
          )}
        </small>
      )}
    </div>
  )
}

export function Draw({ ctx, back }) {
  const { me, t } = ctx
  const { remaining, pending, disabled, claim } = useClaim(ctx, 'lottery')
  const result = remaining ? me.lastDraw : null
  const trigger = useRef(null)
  useLayoutEffect(() => {
    // On short screens players can scroll below the counter to reach the ticket.
    // Bring the prize back into view without waiting for a network acknowledgement.
    trigger.current.closest('.dialog').scrollTop = 0
  }, [result?.at])
  useLayoutEffect(() => {
    const button = trigger.current
    const dialog = button.closest('.dialog')
    button.focus({ preventScroll: true })
    function cancel(event) {
      // Escape and a phone's Back button return to Supplies. The X exits the shop.
      if (event.detail === 'click') return
      event.preventDefault()
      back()
    }
    dialog.addEventListener('cancel', cancel)
    return () => dialog.removeEventListener('cancel', cancel)
  }, [back])
  return (
    <div
      className="stack collection draw-panel"
      onKeyDown={(e) => {
        if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault()
      }}
    >
      <div className="spread">
        <button type="button" className="textbtn" ref={trigger} data-draw-back="" onClick={back}>
          <ArrowLeft size={18} aria-hidden="true" />
          {t('К товарам', 'Back to shop')}
        </button>
        <Coins value={me.coins} />
      </div>
      <div aria-live="polite" aria-atomic="true">
        <DrawStage ctx={ctx} result={result} />
      </div>
      <DrawOdds
        result={result}
        full={result?.kind === 'gift' ? !result.item : me.items.length >= BAG_CAPACITY}
        t={t}
      />
      <button
        type="button"
        className="btn draw-play"
        data-draw-ticket=""
        onClick={claim}
        aria-disabled={disabled}
        data-wait={!!remaining || undefined}
      >
        {remaining ? (
          <>
            <Clock3 size={19} aria-hidden="true" /> {t('Новый билет через', 'Next ticket in')}{' '}
            <b>{clock(remaining)}</b>
          </>
        ) : (
          <>
            <img src={art('draw/ticket')} alt="" />
            {pending ? t('Проверяем билет…', 'Checking ticket…') : t('Открыть билет', 'Open ticket')}
          </>
        )}
      </button>
      {!remaining && me.lastDraw && (
        <small className="draw-history">
          {t('Прошлый билет', 'Last ticket')} ·{' '}
          {me.lastDraw.item
            ? ctx.lookup(me.lastDraw.item).name
            : me.lastDraw.coins
              ? '+' + coins(me.lastDraw.coins, t)
              : t('без приза', 'no prize')}
        </small>
      )}
    </div>
  )
}
