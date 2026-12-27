import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronRight, Clock3, RefreshCw } from 'lucide-react'
import {
  AUCTION_LIMIT,
  AUCTION_MAX_PRICE,
  auctionPreview,
  auctionStatus,
} from '../../shared/geneAuction.mjs'
import { donorTraits } from '../../shared/genes.mjs'
import { Art, Genes, Timer } from './Common'
import GeneHelp from './GeneHelp'
import { lotChange } from './auctionQueue'
import { AuctionBanner } from './AuctionAlerts'
import { AuctionPreview } from './GenePreview'
import './gene-auction.css'

// Only fetch on opening, explicit refresh or settlement of our own action.
// A notification never replaces the lot or the price under the player's finger.
function useLots(socket, clockOffset) {
  const [book, setBook] = useState({ lots: [], offset: clockOffset || 0, loading: true })
  const epoch = useRef(0)
  const refresh = useCallback(async () => {
    const request = ++epoch.current
    setBook((old) => ({ ...old, loading: true, error: false, stale: false }))
    try {
      if (!socket?.connected) throw Error('OFFLINE')
      const result = await socket.timeout(5000).emitWithAck('gene:lots')
      if (!result?.ok || !Array.isArray(result.lots)) throw Error(result?.error)
      if (request === epoch.current)
        setBook((old) => ({
          lots: result.lots,
          loaded: true,
          offset: Number.isFinite(result.now) ? result.now - Date.now() : old.offset,
          stale: old.stale,
        }))
    } catch {
      if (request === epoch.current) setBook((old) => ({ ...old, loading: false, error: true }))
    }
  }, [socket])

  useEffect(() => {
    const changed = () => setBook((old) => (old.stale ? old : { ...old, stale: true }))
    const offline = () => {
      epoch.current++
      setBook((old) => ({ ...old, loading: false, error: true }))
    }
    socket?.on('gene:changed', changed)
    socket?.on('disconnect', offline)
    // Rejoin the notification room once after a transport reconnect.
    socket?.on('connect', refresh)
    const start = ++epoch.current
    queueMicrotask(() => {
      if (start === epoch.current) refresh()
    })
    return () => {
      if (start !== epoch.current && socket?.connected) socket.emit('gene:leave')
      epoch.current++
      socket?.off('gene:changed', changed)
      socket?.off('disconnect', offline)
      socket?.off('connect', refresh)
    }
  }, [socket, refresh])

  // Timer paints seconds locally. Wake the list only when a lot actually ends.
  const offset = clockOffset ?? book.offset
  const now = Date.now() + offset
  const lots = book.lots.filter((lot) => lot.expires > now)
  const next = Math.min(...lots.map((lot) => lot.expires))
  useEffect(() => {
    if (!Number.isFinite(next)) return
    const expire = () => setBook((old) => ({ ...old, stale: true }))
    const resume = () => {
      if (!document.hidden && Date.now() + offset >= next) expire()
    }
    const timer = setTimeout(expire, Math.max(0, next - offset - Date.now()) + 1)
    document.addEventListener('visibilitychange', resume)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [next, offset])
  return { ...book, offset, lots, refresh }
}

function Money({ value }) {
  return (
    <span className="auction-money">
      {value} <Art name="coin" size={20} />
    </span>
  )
}

function LotSummary({ lot, me, t, offset }) {
  const outbid = lotChange(lot, me.auctionAlerts) === 'outbid'
  return (
    <span className="auction-summary">
      <span className="auction-name">
        <bdi>{lot.name}</bdi>
        <small>
          <Genes tree={lot} t={t} />
        </small>
      </span>
      <span className="auction-prices">
        <b>
          {outbid
            ? t('Ставка изменилась', 'Bid changed')
            : lot.from === me.id
              ? t('Мой лот', 'My lot')
              : lot.leader === me.id
                ? t('Вы лидируете', 'You lead')
                : lot.bid
                  ? t('Ставка', 'Bid')
                  : t('Нет ставок', 'No bids')}
        </b>
        {!outbid && lot.bid > 0 && <Money value={lot.bid} />}
      </span>
      <span className="auction-ends">
        <small>{t('Выкуп', 'Buyout')}</small>
        <Money value={lot.price} />
        <small>
          <Clock3 size={13} aria-hidden="true" />
          <Timer until={lot.expires} offset={offset} />
        </small>
      </span>
    </span>
  )
}

function Price({ label, value, change, limit, min = 1 }) {
  const range = min === limit ? String(min) : min + '–' + limit
  return (
    <label className="auction-price">
      <span>
        {label} <small>{range}</small>
      </span>
      <input
        className="field"
        inputMode="numeric"
        autoComplete="off"
        placeholder={range}
        value={value}
        onFocus={(event) => event.target.select()}
        aria-invalid={
          !!value && !(/^\d+$/.test(value) && Number(value) >= min && Number(value) <= limit)
        }
        onChange={(event) => change(event.target.value)}
      />
      <Art name="coin" size={21} />
    </label>
  )
}

function Offer({ ctx, lot, lots, disabled, submit, fromAlert }) {
  const { t, me, open } = ctx
  const [amount, setAmount] = useState(lot && !fromAlert ? String(lot.bid + 1) : '')
  const [review, setReview] = useState(null)
  const own = lot?.from === me.id
  const leading = lot?.leader === me.id
  const due = lot && lot.price - (leading ? lot.bid : 0)
  const blocked = lot && !own && auctionStatus(me, lot, lots)
  const price = /^\d+$/.test(amount) ? Number(amount) : 0
  const bidMax = lot && Math.min(me.coins, lot.price - 1)
  const preview = !own && auctionPreview(me, lot)

  function ask(type, price) {
    const action = { type, price, preview }
    if (lot) Object.assign(action, { id: lot.id, previous: lot.bid })
    setReview(action)
  }

  if (review && !blocked && review.preview === preview) {
    const listing = review.type === 'auctionList'
    const charge = review.type === 'auctionBuy' ? due : review.price
    const available = listing ? me.syringes > 0 && lots.length < AUCTION_LIMIT : me.coins >= charge
    return (
      <div
        className="auction-review"
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            setReview(null)
          }
        }}
      >
        <small>
          {listing
            ? charge === 1
              ? t('Один шприц за 1 монету. Только выкуп.', 'One syringe for 1 coin. Buyout only.')
              : t(
                  'Вы потратите один шприц. Если будет только одна ставка, цена продажи может быть всего 1 монета.',
                  'Uses one syringe. A single bid could win it for just 1 coin.',
                )
            : review.type === 'auctionBid'
              ? t(
                  'Сумму зарезервируем до конца торгов или до более высокой ставки.',
                  'Coins will be held until the auction ends or you are outbid.',
                )
              : t(
                  'После выкупа шприц появится в рюкзаке без прививки.',
                  'The syringe goes into your bag without grafting.',
                )}
        </small>
        <div className="auction-actions">
          <button autoFocus className="btn soft" disabled={disabled} onClick={() => setReview(null)}>
            {t('Назад', 'Back')}
          </button>
          <button
            key={review.type}
            className="btn"
            disabled={disabled || !available}
            data-auction-confirm={review.type}
            onClick={(event) => {
              if (event.detail <= 1) submit(review)
            }}
          >
            {listing
              ? t('Выставить', 'List')
              : review.type === 'auctionBid'
                ? t('Поставить', 'Bid')
                : leading
                  ? t('Доплатить', 'Pay balance')
                  : t('Выкупить', 'Buy now')}
            <Money value={charge} />
          </button>
        </div>
      </div>
    )
  }
  if (!lot) {
    if (lots.length >= AUCTION_LIMIT)
      return <small>{t('Все места заняты.', 'All slots are taken.')}</small>
    if (!me.syringes)
      return (
        <button
          className="btn"
          onClick={() => open('shop', { tab: 'supplies', key: 'syringe', fromAuction: true })}
        >
          {t('За шприцем в магазин', 'Shop for a syringe')}
        </button>
      )
    return (
      <>
        <Price
          label={t('Цена выкупа', 'Buyout price')}
          value={amount}
          change={setAmount}
          limit={AUCTION_MAX_PRICE}
        />
        <button
          className="btn"
          data-auction-list
          disabled={disabled || price < 1 || price > AUCTION_MAX_PRICE}
          onClick={() => ask('auctionList', price)}
        >
          {t('Выставить на 15 минут', 'List for 15 minutes')} · −1 <Art name="syringe" />
        </button>
      </>
    )
  }
  if (own)
    return lot.bid ? (
      <small>
        {t('После первой ставки снять лот нельзя.', 'You cannot cancel after the first bid.')}
      </small>
    ) : (
      <button
        className="btn soft"
        disabled={disabled}
        data-auction-cancel
        onClick={() => submit({ type: 'auctionCancel', id: lot.id })}
      >
        {t('Снять лот и вернуть шприц', 'Cancel and reclaim syringe')}
      </button>
    )
  if (blocked) {
    const reasons = {
      GRAFT_FULL: t('На вашей ёлке уже три прививки.', 'Your tree already has three grafts.'),
      GRAFT_SAME: t('Эти гены не изменят вашу ёлку.', 'These genes would not change your tree.'),
      GENE_FULL: t('Нет места для нового шприца.', 'No room for another syringe.'),
      GENE_DUPLICATE: t('У вас уже есть гены этого игрока.', 'You already have genes from this player.'),
    }
    return (
      <small>
        {reasons[blocked] || t('Лот недоступен. Обновите список.', 'Unavailable. Refresh the list.')}
      </small>
    )
  }
  return (
    <>
      {!leading && bidMax > lot.bid && (
        <div className="auction-bid">
          <Price
            label={t('Ваша ставка', 'Your bid')}
            value={amount}
            change={setAmount}
            min={lot.bid + 1}
            limit={bidMax}
          />
          <button
            data-auction-bid
            className="btn soft"
            disabled={disabled || price <= lot.bid || price > bidMax}
            onClick={() => ask('auctionBid', price)}
          >
            {t('Ставка', 'Bid')}
          </button>
        </div>
      )}
      {leading && (
        <small>{t('Ваша ставка уже учтена в цене.', 'Your bid is deducted from the buyout.')}</small>
      )}
      {me.coins >= due ? (
        <button
          data-auction-buy
          className="btn"
          disabled={disabled}
          onClick={() => ask('auctionBuy', lot.price)}
        >
          {leading ? t('Доплатить и выкупить', 'Complete buyout') : t('Выкупить', 'Buy now')}{' '}
          <Money value={due} />
        </button>
      ) : (
        <small>
          {t('До выкупа не хватает', 'Short of buyout by')} <Money value={due - me.coins} />
        </small>
      )}
    </>
  )
}

export default function GeneAuction({ ctx, lotId }) {
  const { t, me, socket, act, open, clockOffset } = ctx
  const { lots: book, offset, loaded, loading, error, stale, refresh } = useLots(socket, clockOffset)
  const lots = book.filter((lot) => lotChange(lot, me.auctionAlerts) !== 'closed')
  const [picked, pick] = useState(() => (lotId ? { id: lotId, fromAlert: true } : null))
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(null)
  const root = useRef(null)
  const pending = useRef(false)
  const selected = picked && lots.find((lot) => lot.id === picked.id)
  // Never infer that a lot has ended from the initial empty book or a timeout.
  const missing = picked?.id && loaded && !selected && !busy
  const detail = !!picked && !missing
  const own = lots.find((lot) => lot.from === me.id)
  const locked = loading || busy
  const outdated = selected && lotChange(selected, me.auctionAlerts) === 'outbid'
  const feedback =
    notice &&
    !(
      (notice.type === 'auctionList' || notice.type === 'auctionBid') &&
      me.auctionAlerts?.some(
        (row) => row.lotId === notice.id && (row.closed || row.amount >= notice.price),
      )
    )
  const show = (choice) => {
    setNotice(null)
    pick(choice)
  }
  const back = () => {
    show(null)
    requestAnimationFrame(() => {
      const area = root.current
      if (!area) return
      const origin = picked.listing
        ? area.querySelector('[data-auction-sell]:enabled')
        : [...area.querySelectorAll('[data-auction-lot]:enabled')].find(
            (row) => row.dataset.auctionLot === picked.id,
          )
      const target = origin || area.querySelector('[data-auction-refresh]')
      target?.focus()
    })
  }
  // Let an open help bubble handle Escape first. Phone Back uses the same event.
  useEffect(() => {
    if (!detail) return
    const panel = root.current.closest('.dialog')
    function cancel(event) {
      if (
        event.detail === 'click' ||
        event.defaultPrevented ||
        root.current.querySelector('.gene-help [aria-expanded=true]')
      )
        return
      event.preventDefault()
      if (!busy) back()
    }
    panel?.addEventListener('cancel', cancel)
    return () => panel?.removeEventListener('cancel', cancel)
  }, [picked, detail, busy])
  async function submit(action) {
    if (pending.current || locked || error || !socket?.connected) return
    if (selected && (stale || outdated || selected.expires <= Date.now() + offset)) return refresh()
    pending.current = true
    setBusy(true)
    setNotice(null)
    try {
      const result = await act(action)
      if (!root.current) return
      setNotice({ type: action.type, id: result?.id ?? action.id, price: action.price })
      pick(null)
    } catch {
      // act already shows the localized failure. Re-read before another attempt,
      // including when the acknowledgement may have been lost after commit.
      if (root.current) setNotice({ type: 'failed' })
    } finally {
      pending.current = false
      if (root.current) {
        setBusy(false)
        refresh()
        root.current.querySelector('[data-auction-refresh]')?.focus()
      }
    }
  }

  return (
    <section
      className="gene-auction"
      ref={root}
      data-auction-selected={selected?.id}
      aria-label={t('Аукцион', 'Auction')}
      onKeyDown={(e) => {
        if (e.defaultPrevented || e.nativeEvent.isComposing) return
        if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault()
      }}
    >
      <div className="auction-bar">
        {detail ? (
          <button autoFocus className="soc-link" data-auction-back disabled={busy} onClick={back}>
            <ArrowLeft size={17} /> {t('Лоты', 'Lots')}
          </button>
        ) : (
          <b>
            {t('Лоты', 'Lots')} · {lots.length}/{AUCTION_LIMIT}
          </b>
        )}
        <Money value={me.coins} />
        <button
          data-auction-refresh
          onClick={() => !locked && refresh()}
          aria-disabled={locked}
          aria-label={t('Обновить лоты', 'Refresh lots')}
        >
          <RefreshCw size={18} />
        </button>
        <GeneHelp label={t('Как работает аукцион', 'How auctions work')}>
          <p>
            {t(
              'Один лот на игрока. Торги идут 15 минут. Без ставок шприц вернётся.',
              'One lot per player. List a syringe with your tree’s genes for 15 minutes. If nobody bids, you get it back.',
            )}
          </p>
          <p>
            {t(
              'Ставка от 1 монеты. Если её перебьют, монеты вернутся.',
              'Bids start at 1 coin. Your coins are held immediately and returned if you are outbid.',
            )}
          </p>
          <p>
            {t(
              'Выкупите сразу или предложите больше всех. Шприц окажется в рюкзаке. Прививка по желанию.',
              'Buyout ends bidding immediately. Otherwise the highest bid wins. The syringe goes to your bag without grafting.',
            )}
          </p>
        </GeneHelp>
      </div>
      {!busy && <AuctionBanner ctx={ctx} />}
      {missing ? (
        <div className="auction-missing" data-auction-missing={picked.id} role="status">
          <Clock3 size={18} aria-hidden="true" />
          {t(
            'Торги по этому лоту завершились или продавец его снял.',
            'This auction ended or the seller withdrew the lot.',
          )}
        </div>
      ) : (
        feedback && (
          <div className="auction-notice" role="status">
            {
              {
                auctionList: t('Лот выставлен', 'Lot listed'),
                auctionCancel: t('Шприц возвращён', 'Syringe returned'),
                auctionBid: t('Ставка принята', 'Bid placed'),
                auctionBuy: t('Шприц в рюкзаке', 'Syringe in your bag'),
                failed: t(
                  'Проверьте состояние лота перед новой попыткой.',
                  'Check the lot before trying again.',
                ),
              }[notice.type]
            }
            {notice.type === 'auctionBuy' && (
              <button
                className="textbtn"
                data-auction-vial={notice.id}
                onClick={() => open('bag', { tab: 'genes', vialId: notice.id })}
              >
                {t('Мои гены', 'My genes')} <ChevronRight size={16} />
              </button>
            )}
          </div>
        )
      )}
      {loading ? (
        <small role="status">{t('Обновляем лоты…', 'Refreshing lots…')}</small>
      ) : (
        (error || stale || outdated) && (
          <button className="auction-update textbtn" disabled={busy} onClick={refresh}>
            {error
              ? t('Нет свежих данных. Повторить', 'Could not update. Retry')
              : t('Лоты изменились · Обновить', 'Lots changed · Refresh')}
          </button>
        )
      )}
      {!detail ? (
        <>
          {!own && (
            <button
              className="btn"
              disabled={locked || error || lots.length >= AUCTION_LIMIT}
              data-auction-sell
              onClick={() => show({ listing: true })}
            >
              <Art name="syringe" />
              {lots.length >= AUCTION_LIMIT
                ? t('Все места заняты', 'All slots taken')
                : t('Выставить свои гены', 'List my genes')}
            </button>
          )}
          {lots.length > 0 ? (
            <div className="auction-lots">
              {lots.map((lot) => {
                const outbid = lotChange(lot, me.auctionAlerts) === 'outbid'
                return (
                  <button
                    key={lot.id}
                    data-auction-lot={lot.id}
                    disabled={locked}
                    data-mine={lot.from === me.id || (!outbid && lot.leader === me.id) || undefined}
                    onClick={() => {
                      show({ id: lot.id, fromAlert: outbid })
                      if (outbid) refresh()
                    }}
                  >
                    <LotSummary {...{ lot, me, t, offset }} />
                    <ChevronRight size={17} aria-hidden="true" />
                  </button>
                )
              })}
            </div>
          ) : (
            !loading &&
            !error && (
              <small className="auction-empty">
                {t(
                  'Пока нет лотов. Вы можете открыть торги.',
                  'No lots yet. You can start the auction.',
                )}
              </small>
            )
          )}
        </>
      ) : picked.listing ? (
        <>
          <div className="auction-own">
            <Art name="syringe" size={40} />
            <span>
              <Genes tree={donorTraits(me)} t={t} />
              <small>
                {t('Пустых шприцев', 'Empty syringes')} · {me.syringes}
              </small>
            </span>
          </div>
          {own ? (
            <small>{t('Ваш лот уже выставлен.', 'Your lot is already listed.')}</small>
          ) : (
            <Offer
              ctx={ctx}
              key={auctionPreview(me)}
              lots={lots}
              disabled={locked || error}
              submit={submit}
            />
          )}
        </>
      ) : selected ? (
        <>
          <LotSummary lot={selected} {...{ me, t, offset }} />
          {selected.from !== me.id && <AuctionPreview ctx={ctx} vial={selected} key={selected.id} />}
          {!outdated && (
            <Offer
              ctx={ctx}
              key={auctionPreview(me, selected)}
              lot={selected}
              fromAlert={picked.fromAlert}
              lots={lots}
              disabled={locked || error || stale}
              submit={submit}
            />
          )}
        </>
      ) : null}
    </section>
  )
}
