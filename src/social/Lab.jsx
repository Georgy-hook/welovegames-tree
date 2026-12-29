import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { donorTraits, FRIEND_LIMIT, GENE_SEND_LIMIT, graftStatus } from '../../shared/genes.mjs'
import { crownFor } from '../tree/stages.js'
import { StyledName } from '../profile/Identity'
import { Art, Avatar, Genes, Lookup, Mini } from './Common'
import { geneDirectory } from './trade'
import FriendButton from './FriendButton'
import GeneHelp from './GeneHelp'
import GeneBag from './GeneBag'
import GeneAuction from './GeneAuction'
import './gene-send.css'

function People({ rows, choose, selected, me, t, run, busy, search }) {
  const [limit, setLimit] = useState(24)
  return (
    <div className="soc-list gene-people">
      {rows.slice(0, limit).map((player) => (
        <div key={player.id} className="gene-person">
          <button
            type="button"
            className="soc-person"
            data-gene-recipient={player.id}
            aria-pressed={selected === player.id}
            disabled={busy}
            onClick={() => choose(player.id)}
          >
            <Avatar player={player} t={t} />
            <span className="soc-grow">
              <StyledName player={player} t={t} />
              <small>
                {player.twitchName ? '@' + player.twitchName : <Genes tree={player} t={t} />}
              </small>
            </span>
          </button>
          {search && <FriendButton {...{ me, player, t, run, busy }} compact />}
        </div>
      ))}
      {!rows.length && <small role="status">{t('Ник не найден', 'No match')}</small>}
      {rows.length > limit && (
        <button
          type="button"
          className="btn soft"
          onClick={(event) => {
            const list = event.currentTarget.parentElement
            setLimit(limit + 24)
            requestAnimationFrame(() => list.querySelectorAll('.soc-person')[limit]?.focus())
          }}
        >
          {t('Показать ещё', 'Show more')}
        </button>
      )}
    </div>
  )
}

function Donor({ me, t }) {
  const traits = donorTraits(me)
  const shape = crownFor(traits)
  const tips = { frost: t('иней', 'frost'), amber: t('янтарь', 'amber'), ruby: t('рубин', 'ruby') }
  return (
    <div className="lab-window">
      <Mini {...me} />
      <div className="gene-sample">
        <small>{t('Ваша ёлка', 'Your tree')}</small>
        <Genes tree={traits} t={t} />
        <small>
          {t(shape.ru, shape.en)} · {tips[traits.tips]}
        </small>
      </div>
    </div>
  )
}

function Send({ me, player, t, run, earn, busy }) {
  const blocked = graftStatus(player, me)
  if (blocked)
    return (
      <small className="lab-limit" role="status">
        {blocked === 'GRAFT_FULL'
          ? t('На этой ёлке уже три прививки.', 'This tree already has three grafts.')
          : t('У этой ёлки уже есть такие признаки.', 'This tree already has these traits.')}
      </small>
    )
  if (!me.syringes)
    return me.coins >= 75 ? (
      <button
        type="button"
        className="btn"
        disabled={busy}
        onClick={(event) => {
          if (event.detail <= 1)
            run({ type: 'buy', key: 'syringe' }, t('Шприц куплен.', 'Syringe purchased.'))
        }}
      >
        <Art name="syringe" />
        {t('Купить шприц за', 'Buy a syringe for')} 75 <Art name="coin" size={22} />
      </button>
    ) : (
      <button type="button" className="btn" onClick={earn} disabled={busy}>
        <Art name="interface/coins" />
        {t('Заработать ещё', 'Earn another')} {75 - me.coins} <Art name="coin" size={22} />
      </button>
    )
  return (
    <button
      key="send"
      type="button"
      data-gene-send={player.id}
      className="btn"
      disabled={busy}
      aria-description={t('Кому', 'To') + ' · ' + player.name}
      onClick={(event) => {
        if (event.detail > 1 || busy) return
        run(
          { type: 'sendGene', to: player.id },
          <span>
            {t('Гены отправлены', 'Genes sent')} · <bdi>{player.name}</bdi>
          </span>,
        )
      }}
    >
      {t('Отправить гены', 'Send genes')}
      <span className="lab-charge">
        −1 <Art name="syringe" size={26} />
      </span>
    </button>
  )
}

export default function Lab({
  me,
  players,
  t,
  run,
  busy,
  earn,
  find,
  peer,
  back,
  feedback,
  sentTo,
  clearNotice,
  ctx,
  initial,
}) {
  const [route, setRoute] = useState(() => {
    const tab = initial?.tab ?? initial
    return {
      tab: tab === 'genes' || tab === 'auction' ? tab : 'send',
      lotId: tab === 'auction' ? initial?.lotId : undefined,
    }
  })
  const auction = me.geneAuction === true
  const active = !auction && route.tab === 'auction' ? 'genes' : route.tab
  const [selected, select] = useState(peer)
  const [panel, show] = useState('')
  const [query, search] = useState('')
  const directory = useMemo(() => geneDirectory(players, me.id), [players, me.id])
  const player = directory.recipient(selected)
  const friends = directory.friends(me.friends)
  const picking = panel === 'search'
  const rows = useMemo(
    () => (picking ? directory.search(find, query) : []),
    [directory, find, picking, query],
  )
  const expanded = panel === 'friends'
  const friendList = useId()
  const origin = useRef(null)
  const root = useRef(null)
  function closePicker() {
    show('')
  }
  useLayoutEffect(() => {
    const node = root.current
    const modal = node.closest('.dialog')
    if (!panel) {
      const send = node.querySelector('.gene-send')
      if (origin.current) {
        const target = node.querySelector(origin.current)
        const control = target?.disabled ? node.querySelector('[data-gene-search]') : target
        send?.scrollIntoView({ block: 'nearest' })
        control?.focus()
        origin.current = null
      }
      if (!send || !modal || !selected) return
      const resize = new ResizeObserver(() => {
        if (send.contains(document.activeElement)) send.scrollIntoView({ block: 'nearest' })
      })
      resize.observe(modal)
      return () => resize.disconnect()
    }
    if (expanded && !friends.length) {
      // Another tab can remove the last bookmark while the list is open.
      closePicker()
      return
    }
    function cancel(event) {
      if (event.defaultPrevented || event.detail === 'click') return
      event.preventDefault()
      if (!busy) closePicker()
    }
    modal?.addEventListener('cancel', cancel)
    return () => modal?.removeEventListener('cancel', cancel)
  }, [panel, busy, expanded, friends.length, active, selected])
  function choose(id) {
    if (busy) return
    if (selected !== id) clearNotice()
    select(id)
    closePicker()
  }
  const people = { selected, choose, t, run, busy, me }
  if (picking)
    return (
      <div ref={root} className="lab-picker">
        <button type="button" className="soc-link" data-gene-back disabled={busy} onClick={closePicker}>
          <ArrowLeft size={17} />
          {t('Назад', 'Back')}
        </button>
        <Lookup focus {...{ query, search, t }} />
        <div className="gene-search-heading">
          <b>{t('Все игроки', 'All players')}</b>
          <small>
            {t('Друзья', 'Friends')} · {me.friends?.length ?? 0}/{FRIEND_LIMIT}
          </small>
        </div>
        <People key={query} {...people} rows={rows} search />
      </div>
    )
  return (
    <div ref={root} className="gene-lab">
      {back && (
        <button className="soc-link" type="button" disabled={busy} onClick={back}>
          <ArrowLeft size={17} />
          {peer ? t('К соседу', 'Back to player') : t('Назад', 'Back')}
        </button>
      )}
      <div className="lab-tabs" role="group" aria-label={t('Обмен генами', 'Gene exchange')}>
        {[
          ['send', 'syringe', t('Отправить', 'Send')],
          ['genes', 'bag', t('Мои гены', 'My genes')],
          ...(auction ? [['auction', 'trade', t('Аукцион', 'Auction')]] : []),
        ].map(([key, art, label]) => (
          <button
            key={key}
            type="button"
            data-gene-tab={key}
            disabled={busy}
            aria-pressed={active === key}
            onClick={() => {
              if (active === key) return
              clearNotice()
              origin.current = null
              closePicker()
              // An alert targets the first visit only. Reopening the tab shows the list.
              setRoute({ tab: key })
            }}
          >
            <Art name={art} />
            {label}
          </button>
        ))}
      </div>
      {active === 'genes' ? (
        <GeneBag ctx={ctx} />
      ) : active === 'auction' ? (
        <GeneAuction ctx={ctx} lotId={route.lotId} />
      ) : (
        <div className="lab-compose">
          <Donor {...{ me, t }} />
          <div className="gene-send">
            <div className="gene-address">
              <b>{t('Кому', 'To')}</b>
              <span title={t('Шприцы в рюкзаке', 'Syringes in your bag')}>
                <Art name="syringe" size={24} />
                {me.syringes}
              </span>
              <GeneHelp label={t('Как отправить гены?', 'How do I send genes?')}>
                <p>
                  {t(
                    'Шприц с генами вашей ёлки сразу попадёт в рюкзак соседа. Сосед сам выберет, что привить.',
                    'A syringe of your tree’s genes goes straight into their bag. They choose which traits to graft.',
                  )}
                </p>
                <p>
                  {t(
                    `До ${GENE_SEND_LIMIT} шприцев в час. Одному соседу — один в час, пока в его рюкзаке нет вашего шприца.`,
                    `Send up to ${GENE_SEND_LIMIT} syringes per hour, one per player. Wait until they use or discard your last one.`,
                  )}
                </p>
                <p>{t('Список друзей виден только вам.', 'Only you can see your friends list.')}</p>
              </GeneHelp>
            </div>
            <div className="gene-pick">
              <button
                type="button"
                data-gene-friends
                aria-expanded={expanded}
                aria-controls={friendList}
                disabled={busy || !friends.length}
                onClick={() => {
                  origin.current = '[data-gene-friends]'
                  show(expanded ? '' : 'friends')
                }}
              >
                <Art name="friend" size={24} />
                {friends.length
                  ? t('Друзья', 'Friends') + ' · ' + friends.length
                  : t('Пока нет друзей', 'No friends yet')}
              </button>
              <button
                type="button"
                data-gene-search
                disabled={busy}
                onClick={() => {
                  origin.current = '[data-gene-search]'
                  show('search')
                }}
              >
                <Art name="find" size={23} />
                {t('Поиск', 'Search')}
              </button>
            </div>
            <div id={friendList} hidden={!expanded}>
              {expanded && <People {...people} rows={friends} />}
            </div>
            {!expanded &&
              (player ? (
                <>
                  <div className="lab-recipient">
                    <Avatar player={player} t={t} />
                    <span className="soc-grow">
                      <StyledName player={player} t={t} />
                      <small>
                        <Genes tree={player} t={t} />
                      </small>
                    </span>
                    <FriendButton {...{ me, player, t, busy, run }} compact />
                  </div>
                  {sentTo !== player.id && (
                    <Send key={player.id} {...{ me, player, t, run, busy, earn }} />
                  )}
                </>
              ) : selected ? (
                <small role="status">
                  {t('Игрок недоступен. Выберите другого.', 'Player unavailable. Choose someone else.')}
                </small>
              ) : null)}
            {feedback}
          </div>
        </div>
      )}
    </div>
  )
}
