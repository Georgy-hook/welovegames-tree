import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ChevronRight, CheckCheck, X } from 'lucide-react'
import { art } from '../session'
import { useServerTime } from '../Clock'
import { auctionTarget, nextBanner } from './auctionQueue'
import './auction-alerts.css'

const empty = []
const pictures = {
  auctionSold: 'coin',
  auctionWon: 'cup',
  auctionOutbid: 'trade',
  auctionReturned: 'syringe',
}

export function useAuctionAlerts(me, act, open) {
  const rows = me?.auctionAlerts || empty
  const owner = me?.id
  const [cursor, setCursor] = useState(null)
  useEffect(() => {
    setCursor((before) => nextBanner(before, owner, rows))
  }, [rows, owner])
  const active =
    cursor?.active && cursor.owner === owner && rows.find((a) => !a.read && a.id === cursor.active)
  const unread = useMemo(() => rows.filter((entry) => !entry.read).length, [rows])
  function hide(id) {
    setCursor((before) =>
      before?.owner === owner && before?.active === id ? nextBanner(before, owner, rows, id) : before,
    )
  }
  async function read(row, through = false) {
    if (!through && row.read) return
    try {
      await act({ type: 'readAuction', id: row.id, through })
    } catch {
      // Session failures are shown in the usual place. Only server flags change the badge.
    }
  }
  function follow(row) {
    hide(row.id)
    read(row)
    open(...auctionTarget(row, !!me.geneAuction))
  }
  return { rows, active, unread, hide, read, follow }
}

export function AlertBadge({ count }) {
  return count ? (
    <b className="auction-badge" aria-hidden="true">
      {count}
    </b>
  ) : null
}

export function InboxButton({ ctx, menu = false }) {
  const { t, alerts, open } = ctx
  if (!alerts.rows.length) return null
  const title = t('Уведомления', 'Notifications')
  return (
    <button
      type="button"
      className="auction-inbox-button"
      data-alert-inbox={menu || undefined}
      aria-label={title}
      aria-description={alerts.unread ? t('Непрочитанных', 'Unread') + ' ' + alerts.unread : undefined}
      title={title}
      onClick={() => open('auctionAlerts')}
    >
      <img src={art('mail')} alt="" width="34" height="34" />
      {menu && <span>{title}</span>}
      <AlertBadge count={alerts.unread} />
      {menu && <ChevronRight />}
    </button>
  )
}

const plural = new Intl.PluralRules('ru')
function coinText(amount, t, refund) {
  const word = { one: refund ? 'монету' : 'монета', few: 'монеты', many: 'монет' }[plural.select(amount)]
  return amount + ' ' + t(word, amount === 1 ? 'coin' : 'coins')
}

function AlertText({ entry, t, enabled, ended }) {
  const { kind, name, closed, amount } = entry
  const outbid = kind === 'auctionOutbid'
  const sold = kind === 'auctionSold'
  const returned = kind === 'auctionReturned'
  const coins = coinText(amount, t, outbid)
  const title = outbid
    ? closed
      ? t('Лот выкупили', 'Lot bought out')
      : t('Вашу ставку перебили', 'You were outbid')
    : sold
      ? t('Ваши гены купили', 'Your genes sold')
      : returned
        ? t('Ставок не было', 'No bids')
        : t('Вы выиграли торги!', 'You won the auction!')
  const action =
    outbid && enabled
      ? ended
        ? t('К торгам', 'View auctions')
        : t('К лоту', 'View lot')
      : t('В рюкзак', 'Open bag')
  return (
    <>
      <strong>{title}</strong>
      {returned ? (
        <span>{t('Пустой шприц вернулся в рюкзак', 'Empty syringe returned to your bag')}</span>
      ) : (
        <span>
          {sold ? t('Покупатель ', 'Buyer ') : t('Гены от ', 'Genes from ')}
          <bdi title={name}>{name}</bdi>
        </span>
      )}
      <span className="auction-link">
        {!returned && (
          <b>{outbid ? t('Вернули ' + coins, coins + ' refunded') : sold ? '+' + coins : coins}</b>
        )}
        <span>
          {action}
          <ChevronRight size={15} aria-hidden="true" />
        </span>
      </span>
    </>
  )
}

function AlertButton({ entry, ctx, stamp, now }) {
  const { alerts, t, me } = ctx
  const ended =
    entry.closed || now >= entry.expires || alerts.rows.some((a) => a.closed && a.lotId === entry.lotId)
  return (
    <button
      type="button"
      className="auction-message"
      data-auction-alert={!stamp ? entry.kind : undefined}
      data-alert-kind={entry.kind}
      data-alert-item={stamp ? entry.id : undefined}
      data-unread={!entry.read || undefined}
      onClick={() => alerts.follow(entry)}
    >
      <img src={art(pictures[entry.kind])} alt="" width="42" height="42" />
      <span className="auction-lines">
        {stamp && (
          <span className="auction-stamp">
            <time dateTime={new Date(entry.at).toISOString()}>{stamp.format(entry.at)}</time>
            {!entry.read && <b>{t('Новое', 'New')}</b>}
          </span>
        )}
        <AlertText entry={entry} t={t} enabled={me.geneAuction} ended={ended} />
      </span>
    </button>
  )
}

// Only a deliberate close or navigation acknowledges a message. The timeout
// is local to this tab, and doesn't run while reading or when the tab is hidden.
function Banner({ ctx, entry }) {
  const { t, alerts, open } = ctx
  const now = useServerTime(ctx.clockOffset, entry.closed ? [] : [entry.expires])
  const [hover, setHover] = useState(false)
  const [touching, setTouching] = useState(false)
  const [focused, setFocused] = useState(false)
  const [hidden, setHidden] = useState(() => document.hidden)
  const hide = useRef(alerts.hide)
  hide.current = alerts.hide
  useEffect(() => {
    const changed = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', changed)
    return () => document.removeEventListener('visibilitychange', changed)
  }, [])
  useEffect(() => {
    if (hover || focused || hidden || touching) return
    const handle = setTimeout(() => hide.current(entry.id), 11000)
    return () => clearTimeout(handle)
  }, [entry.id, hover, focused, hidden, touching])
  const others = alerts.unread - 1
  return (
    <div
      className="auction-banner"
      aria-live="polite"
      aria-atomic="true"
      onPointerEnter={(event) => event.pointerType !== 'touch' && setHover(true)}
      onPointerDown={(event) => {
        if (event.pointerType === 'touch') setTouching(true)
      }}
      onPointerUp={() => setTouching(false)}
      onPointerCancel={() => setTouching(false)}
      onPointerLeave={() => {
        setTouching(false)
        setHover(false)
      }}
      onFocus={() => setFocused(true)}
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && setFocused(false)}
    >
      <AlertButton entry={entry} ctx={ctx} now={now} />
      <div className="auction-banner-controls">
        <button
          type="button"
          data-alert-dismiss
          aria-label={t('Закрыть и отметить прочитанным', 'Dismiss and mark as read')}
          onClick={() => {
            alerts.hide(entry.id)
            alerts.read(entry)
          }}
        >
          <X size={19} aria-hidden="true" />
        </button>
        {others > 0 && (
          <button
            type="button"
            aria-label={t('Все уведомления', 'All notifications')}
            onClick={() => open('auctionAlerts')}
          >
            +{others}
          </button>
        )}
      </div>
    </div>
  )
}

export function AuctionBanner({ ctx }) {
  const entry = ctx.alerts.active
  return entry && ctx.status === 'online' ? <Banner key={entry.id} ctx={ctx} entry={entry} /> : null
}

export function AuctionInbox({ ctx }) {
  const { alerts, lang, t, status, open } = ctx
  const [pending, setPending] = useState(false)
  const inbox = useRef(null)
  const now = useServerTime(
    ctx.clockOffset,
    alerts.rows.filter((a) => !a.closed).map((a) => a.expires),
  )
  const stamp = useMemo(
    () =>
      new Intl.DateTimeFormat(lang, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
    [lang],
  )
  return (
    <section ref={inbox} className="auction-inbox" aria-label={t('Аукцион генов', 'Gene auction')}>
      <div className="spread">
        <button type="button" className="textbtn" onClick={() => open('menu')}>
          <ArrowLeft size={17} />
          {t('Меню', 'Menu')}
        </button>
        {alerts.unread > 0 && (
          <button
            type="button"
            data-alert-read-all
            className="textbtn"
            disabled={pending || status !== 'online'}
            onClick={async (event) => {
              const keyboard = event.currentTarget.matches(':focus-visible')
              setPending(true)
              await alerts.read(alerts.rows[0], true)
              setPending(false)
              if (keyboard && document.activeElement === document.body)
                inbox.current?.querySelector('[data-alert-item]')?.focus()
            }}
          >
            <CheckCheck size={18} />
            {t('Прочитать все', 'Mark all read')}
          </button>
        )}
      </div>
      {alerts.rows.map((entry) => (
        <AlertButton key={entry.id} {...{ entry, ctx, stamp, now }} />
      ))}
    </section>
  )
}
