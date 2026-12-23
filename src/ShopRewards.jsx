import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, ChevronRight, Clock3, ZoomIn } from 'lucide-react'
import { DRAW, HOUR, HOURLY_COINS } from '../shared/draw.mjs'
import { BAG_CAPACITY } from '../shared/limits.mjs'
import { art, clock, fallback } from './session'
import { useClock } from './Clock'
import { rarityName } from './collection'
import { Coins } from './Wardrobe'
import { ScratchTicket, TicketPrint } from './ScratchTicket'
import { ticketSymbols } from './scratchSurface'
import { readyImages } from './readyImages'
import { createLotterySounds } from './music/lotterySounds'
import { motionAllowed } from './motion'
import { FlipIcon } from './FlipIcon'
import './shop-rewards.css'

const coins = (amount, t) => amount + t(' монет', ' coins')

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

// Prepare a local draw while the player is still scratching. A stalled CDN
// must not postpone access to the paid result or the wallet indefinitely.
function useDrawArt(ticket, image, full) {
  const [loaded, setLoaded] = useState(null)
  const at = ticket?.at
  useEffect(() => {
    if (!ticket) return
    const loading = new AbortController()
    const finish = (images) => {
      if (loading.signal.aborted) return
      clearTimeout(limit)
      setLoaded({ at, images })
      loading.abort()
    }
    const limit = setTimeout(() => finish(null), 6000)
    const icons = ticketSymbols(ticket, full).map(art)
    readyImages([image, art('draw/card'), ...icons], loading.signal).then(finish, () => finish(null))
    return () => {
      clearTimeout(limit)
      loading.abort()
    }
  }, [at, image, full])
  return loaded?.at === at ? loaded : null
}

function DrawStage({ ctx, result, image, full, origin, reveal, animate, enlarged, enlarge, sounds }) {
  const { t, me, lookup, open } = ctx
  const receipt = useRef(null)
  const played = useRef(false)
  const [printed, setPrinted] = useState(true)
  const [entering, setEntering] = useState(() => reveal && animate && motionAllowed())
  useLayoutEffect(() => {
    // Only the tab that played this ticket gets a finale. An old receipt
    // can be opened or enlarged any number of times in silence.
    if (!reveal || played.current) return
    played.current = true
    sounds.reveal(result, entering, origin.current?.shown ?? 0)
  }, [sounds, result, reveal, entering, origin])
  useLayoutEffect(() => {
    if (!entering) return
    if (ctx.reduced) {
      setEntering(false)
      return
    }
    const node = receipt.current
    const start = origin.current
    if (start?.width && node.offsetWidth) {
      node.style.setProperty('--ticket-x', start.x - node.offsetLeft - node.offsetWidth / 2 + 'px')
      node.style.setProperty('--ticket-y', start.y - node.offsetTop - node.offsetHeight / 2 + 'px')
      node.style.setProperty('--ticket-scale', start.width / node.offsetWidth)
    }
  }, [origin, entering, ctx.reduced])
  const gift = result.item
  const entry = gift && lookup(gift)
  const own = gift && me.items.some((item) => item.id === gift.id)
  const converted = result.kind === 'gift' && !gift
  let title, subtitle
  if (result.kind === 'miss') {
    title = t('В этот раз без приза', 'No prize this time')
    subtitle = t('Монеты остались у вас', 'You kept all your coins')
  } else if (gift) {
    // The subtitle already identifies animated emotes.
    title = entry.name.replace(/ ✦$/, '')
    subtitle = own
      ? rarityName(entry, t) + t(' игрушка', ' ornament') + (entry.animated ? ' · GIF' : '')
      : t('Этой игрушки уже нет в рюкзаке', 'This prize is no longer in your bag')
  } else {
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
        data-reveal={entering || undefined}
        data-enlarged={enlarged || undefined}
      >
        <div className="draw-payout">
          <img
            className="draw-object"
            src={image}
            alt=""
            onError={(event) => {
              if (gift && !event.target.src.endsWith(art('toy1'))) fallback(event)
              else event.target.style.visibility = 'hidden'
            }}
            onAnimationEnd={(event) => {
              if (event.animationName === 'draw-land') setEntering(false)
            }}
          />
          <button
            type="button"
            className="ticket-view"
            hidden={!printed}
            onError={() => {
              setPrinted(false)
              enlarge(false)
            }}
            aria-expanded={enlarged}
            inert={entering}
            aria-label={
              enlarged ? t('К результату', 'Back to result') : t('Рассмотреть билет', 'Enlarge ticket')
            }
            title={enlarged ? undefined : t('Рассмотреть билет', 'Enlarge ticket')}
            onClick={() => enlarge(!enlarged)}
          >
            <span className="draw-receipt" ref={receipt} aria-hidden="true">
              <TicketPrint symbols={ticketSymbols(result, full)} />
              {!entering && !enlarged && <ZoomIn className="ticket-zoom" size={18} />}
            </span>
            {enlarged && (
              <span className="ticket-return">
                <ArrowLeft size={17} aria-hidden="true" />
                {t('К результату', 'Back to result')}
              </span>
            )}
          </button>
        </div>
        <div className="draw-caption" data-long-name={(gift && title.length > 12) || undefined}>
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

function DrawPrizes({ full, result, t }) {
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
    <div className="draw-prizes">
      <div className="spread">
        <b>{t('Призы', 'Prizes')}</b>
        <small>{t('Билет может быть без приза', 'Some tickets have no prize')}</small>
      </div>
      <ul>
        {rows.map(([kind, icon, label]) => (
          <li key={kind} aria-current={win === kind || undefined}>
            <img src={art(icon)} alt="" />
            <span>{label}</span>
            {win === kind && <Check size={18} aria-hidden="true" />}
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
  const [sounds] = useState(createLotterySounds)
  const { remaining, pending, disabled, claim } = useClaim(ctx, 'lottery')
  const ticket = remaining ? me.lastDraw : null
  const origin = useRef(null)
  const [enlarged, enlarge] = useState(false)
  const [scratch, setScratch] = useState(null)
  const [revision, reset] = useState(0)
  const activeTicket = useRef(null)
  const covered = scratch && !scratch.revealing
  const countdown = !covered && !!remaining
  // Keep the previous receipt in place as the server replaces me.lastDraw.
  // Removing its line would move the ticket beneath the player's pointer.
  const previous = scratch ? scratch.previous : me.lastDraw
  const full =
    scratch?.full ?? (ticket?.kind === 'gift' ? !ticket.item : me.items.length >= BAG_CAPACITY)
  const image = ticket?.item
    ? ctx.lookup(ticket.item).image
    : art(ticket?.kind === 'miss' ? 'draw/fox' : 'draw/pouch')
  const loaded = useDrawArt(scratch && ticket, image, full)
  const preparing = !!scratch && !!ticket && !loaded
  const result = covered || preparing ? null : ticket
  const animate = !!loaded?.images
  const finish = useCallback(() => {
    setScratch((current) => current && { ...current, revealing: true })
  }, [])
  const trigger = useRef(null)

  useLayoutEffect(() => {
    sounds.enable(ctx.rewardSoundOn)
    if (!countdown) sounds.prepare()
  }, [sounds, ctx.rewardSoundOn, countdown])
  useLayoutEffect(() => {
    const hide = () => {
      if (document.hidden) sounds.stop()
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', sounds.stop)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', sounds.stop)
      sounds.stop()
    }
  }, [sounds])

  function begin(revealing = false, event) {
    if (scratch) return true
    if (!claim(event)) return false
    if (revealing) sounds.prepare()
    setScratch({ id: me.id, coins: me.coins, full, previous, revealing })
    return true
  }
  function showResult(event) {
    if (!covered) return begin(true, event)
    if (!ticket) return
    sounds.prepare()
    finish()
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
      sounds.stop()
      setScratch(null)
      reset((n) => n + 1)
    }
  }, [scratch, pending, ticket, sounds])
  useLayoutEffect(() => {
    if (!scratch || !result) return
    // Both balances and the short flight to the purse follow the caption.
    // Only the presentation waits. The server has already paid the ticket.
    const settle = () => setScratch(null)
    if (!result.coins || !animate || ctx.reduced || !motionAllowed()) return settle()
    const timer = setTimeout(settle, 1450)
    const hide = () => {
      if (document.hidden) settle()
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [scratch, result?.at, result?.coins, animate, ctx.reduced])
  useLayoutEffect(() => {
    // On short screens players can scroll below the counter to reach the ticket.
    // Bring the prize back into view without waiting for a network acknowledgement.
    enlarge(false)
    trigger.current.closest('.dialog').scrollTop = 0
    trigger.current.focus({ preventScroll: true })
  }, [result?.at])
  useLayoutEffect(() => {
    const dialog = trigger.current.closest('.dialog')
    function cancel(event) {
      // Escape and a phone's Back button return to Supplies. The X exits the shop.
      if (!enlarged || event.detail === 'click') sounds.stop()
      if (event.detail === 'click') return
      event.preventDefault()
      if (enlarged) enlarge(false)
      else back()
    }
    dialog.addEventListener('cancel', cancel)
    return () => dialog.removeEventListener('cancel', cancel)
  }, [back, enlarged, sounds])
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
          <DrawStage
            key={result.at}
            sounds={sounds}
            ctx={ctx}
            result={result}
            image={image}
            full={full}
            origin={origin}
            reveal={!!scratch}
            animate={animate}
            enlarged={enlarged}
            enlarge={enlarge}
          />
        ) : (
          <ScratchTicket
            key={revision}
            sounds={sounds}
            t={t}
            result={ticket}
            full={full}
            origin={origin}
            begin={begin}
            finish={finish}
            waiting={(pending && !ticket) || (preparing && !covered)}
            disabled={scratch?.revealing || (!scratch && disabled)}
          />
        )}
      </div>
      <DrawPrizes result={result} full={full} t={t} />
      <button
        type="button"
        className="btn draw-play"
        data-draw-ticket=""
        onClick={showResult}
        aria-disabled={covered ? !ticket : disabled}
        data-wait={countdown || undefined}
      >
        {countdown ? (
          <>
            <Clock3 size={19} aria-hidden="true" /> {t('Новый билет через', 'Next ticket in')}{' '}
            <b>{clock(remaining)}</b>
          </>
        ) : (
          <>
            <img src={art('draw/ticket')} alt="" />
            {pending && !ticket
              ? t('Проверяем билет…', 'Checking ticket…')
              : scratch && ticket
                ? t('Показать результат', 'Show result')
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
