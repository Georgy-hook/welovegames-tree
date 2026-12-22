import React, { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, ChevronRight, Clock3 } from 'lucide-react'
import { DRAW, HOUR, HOURLY_COINS } from '../shared/draw.mjs'
import { BAG_CAPACITY } from '../shared/limits.mjs'
import { art, clock, fallback } from './session'
import { useClock } from './Clock'
import { rarityName } from './collection'
import { Coins } from './Wardrobe'
import { ScratchTicket } from './ScratchTicket'
import { FlipIcon } from './FlipIcon'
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
  function claim(event) {
    if (disabled || lock.current || event?.detail > 1) return false
    lock.current = true
    setPending(true)
    act({ type })
      .catch(() => {
        // useSession reports connection and server errors.
      })
      .finally(() => {
        lock.current = false
        setPending(false)
      })
    return true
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
        <FlipIcon name="pouch" src={art('draw/pouch')} />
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
        <FlipIcon name="ticket" src={art('draw/ticket')} />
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
                <span className="perk-wide">{t('Билет раз в час', 'One free ticket per hour')}</span>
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

function DrawStage({ ctx, result, reveal }) {
  const { t, me, lookup, open } = ctx
  const gift = result.item
  const entry = gift && lookup(gift)
  const own = gift && me.items.some((item) => item.id === gift.id)
  const converted = result.kind === 'gift' && !gift
  let image, title, subtitle
  if (result.kind === 'miss') {
    image = art('draw/fox')
    title = t('В этот раз без приза', 'No prize this time')
    subtitle = t('Монеты остались у вас', 'You kept all your coins')
  } else if (gift) {
    image = entry.image
    title = entry.name
    subtitle = own
      ? rarityName(entry, t) + t(' игрушка', ' ornament') + (entry.animated ? ' · GIF' : '')
      : t('Этой игрушки уже нет в рюкзаке', 'This prize is no longer in your bag')
  } else {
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
        className="draw-scene"
        data-draw-result=""
        data-kind={result.kind}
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
  const { me, t, setTicketWallet } = ctx
  const { remaining, pending, disabled, claim } = useClaim(ctx, 'lottery')
  const ticket = remaining ? me.lastDraw : null
  const initial = useRef(ticket?.at)
  const [scratch, setScratch] = useState(null)
  const [revision, reset] = useState(0)
  const activeTicket = useRef(null)
  const result = scratch ? null : ticket
  // Keep the previous receipt in place as the server replaces me.lastDraw.
  // Removing its line would move the ticket beneath the player's pointer.
  const previous = scratch ? scratch.previous : me.lastDraw
  const full =
    scratch?.full ?? (result?.kind === 'gift' ? !result.item : me.items.length >= BAG_CAPACITY)
  const finish = useCallback(() => setScratch(null), [])
  const trigger = useRef(null)

  function begin() {
    if (scratch) return true
    if (!claim()) return false
    setScratch({ id: me.id, coins: me.coins, full, previous })
    return true
  }
  useLayoutEffect(() => {
    if (!scratch) return
    setTicketWallet(scratch)
    return () => setTicketWallet(null)
  }, [scratch, setTicketWallet])
  useLayoutEffect(() => {
    // The state normally arrives before the acknowledgement. Recoat only
    // on failure or when the next hour begins, never during the gesture.
    if (!scratch) {
      activeTicket.current = null
      return
    }
    if (ticket) activeTicket.current ??= ticket.at
    if ((!pending && !ticket) || (ticket && activeTicket.current !== ticket.at)) {
      finish()
      reset((n) => n + 1)
    }
  }, [scratch, pending, ticket, finish])
  useLayoutEffect(() => {
    // On short screens players can scroll below the counter to reach the ticket.
    // Bring the prize back into view without waiting for a network acknowledgement.
    trigger.current.closest('.dialog').scrollTop = 0
    if (result) trigger.current.focus({ preventScroll: true })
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
      role="group"
      aria-label={t(
        'Снежная лотерея. Бесплатный билет раз в час.',
        'Snowfall lottery. One free ticket per hour.',
      )}
      onKeyDown={(e) => {
        if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault()
      }}
    >
      <div className="spread">
        <button type="button" className="textbtn" ref={trigger} data-draw-back="" onClick={back}>
          <ArrowLeft size={18} aria-hidden="true" />
          {t('К товарам', 'Back to shop')}
        </button>
        <Coins value={scratch?.coins ?? me.coins} />
      </div>
      <div aria-live="polite" aria-atomic="true">
        {result ? (
          <DrawStage ctx={ctx} result={result} reveal={result.at !== initial.current} />
        ) : (
          <ScratchTicket
            key={revision}
            t={t}
            result={ticket}
            full={full}
            begin={begin}
            finish={finish}
            waiting={pending && !ticket}
            disabled={!scratch && disabled}
          />
        )}
      </div>
      <DrawOdds result={result} full={full} t={t} />
      <button
        type="button"
        className="btn draw-play"
        data-draw-ticket=""
        onClick={scratch ? (ticket ? finish : undefined) : claim}
        aria-disabled={scratch ? !ticket : disabled}
        data-wait={(!scratch && !!remaining) || undefined}
      >
        {!scratch && remaining ? (
          <>
            <Clock3 size={19} aria-hidden="true" /> {t('Новый билет через', 'Next ticket in')}{' '}
            <b>{clock(remaining)}</b>
          </>
        ) : (
          <>
            <img src={art('draw/ticket')} alt="" />
            {pending && !ticket
              ? t('Проверяем билет…', 'Checking ticket…')
              : t('Открыть сразу', 'Reveal now')}
          </>
        )}
      </button>
      {!result && previous && (
        <small className="draw-history">
          {t('Прошлый билет', 'Last ticket')} ·{' '}
          {previous.item
            ? ctx.lookup(previous.item).name
            : previous.coins
              ? '+' + coins(previous.coins, t)
              : t('без приза', 'no prize')}
        </small>
      )}
    </div>
  )
}
