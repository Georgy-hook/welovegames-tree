import { useMemo, useRef, useState, useEffect, useCallback, memo } from 'react'
import { ArrowLeft, ChevronRight, Check } from 'lucide-react'
import { Art, Avatar, Genes, Lookup, Timer, Mini } from './Common'
import { useServerTime } from '../Clock'
import { directory, rank, matches } from './directory'
import Lab from './Lab'
import Visits, { visitScene } from './Visits.jsx'
import { stacks, priority, frameShape } from '../collection'
import { Bauble, shapeNames } from '../tree/Bauble'
import { fallback } from '../session'
import { IdentityCard, StyledName } from '../profile/Identity'
import './social.css'
import './motion.css'

const tabs = [
  ['height', 'ruler', 'Высота', 'Height'],
  ['votes', 'love', 'Голоса', 'Votes'],
  ['contribution', 'sprout', 'Вклад', 'Points'],
]

const Board = memo(function Board({
  players,
  self,
  t,
  board,
  query,
  search,
  inspect,
  online,
  toggle,
  find,
  limit,
  setLimit,
}) {
  const ranked = useMemo(() => rank(players, board), [players, board])
  const mine = ranked.find((row) => row.player.id === self)
  const eligible = useMemo(
    () => (online ? new Set(players.filter((p) => p.online).map((p) => p.id)) : null),
    [online, players],
  )
  const hits = useMemo(() => find(query, eligible), [find, query, eligible])
  const rows = useMemo(() => matches(ranked, hits, online), [ranked, hits, online])
  const art = tabs.find(([key]) => key === board)[1]
  function score(player) {
    return (
      <span className="soc-score">
        <Art name={art} size={23} />
        {board === 'contribution' && '+'}
        {player[board]}
        {board === 'height' && t(' см', ' cm')}
      </span>
    )
  }
  return (
    <>
      <div className="soc-tools">
        <Lookup {...{ query, search, t }} />
        <button aria-pressed={online} onClick={() => toggle(!online)}>
          <Art name="friend" size={27} />
          {t('В сети', 'Online')}
        </button>
      </div>
      {board === 'contribution' && (
        <small>
          {t(
            'По очку за подкормку или украшение общей ёлки',
            'One point for each feeding or decoration on the shared tree',
          )}
        </small>
      )}
      {mine && (
        <button className="soc-own" onClick={() => inspect(self, true)}>
          <Art key={board + mine.place} name="cup" size={46} />
          <b>
            {t('Ваше место', 'Your rank')} · {mine.place}
          </b>
          {score(mine.player)}
        </button>
      )}
      {rows.length ? (
        <div key={board + query + online} className="soc-list" data-awards={!query && !online}>
          {rows.slice(0, limit).map(({ player, place }) => (
            <button
              key={player.id}
              data-player={player.id}
              className="soc-row"
              data-place={place}
              onClick={() => inspect(player.id)}
            >
              <span className="soc-rank">
                {place <= 3 ? <img alt={'№ ' + place} src={'/art/medal' + place + '.webp'} /> : place}
              </span>
              <Avatar player={player} t={t} />
              <span className="soc-grow">
                <StyledName player={player} t={t} />
                <small>
                  {player.id === self ? (
                    t('Это вы', 'You')
                  ) : player.twitchName ? (
                    '@' + player.twitchName
                  ) : (
                    <Genes tree={player} t={t} />
                  )}
                </small>
              </span>
              {score(player)}
              <ChevronRight className="soc-chevron" size={16} />
            </button>
          ))}
          {rows.length > limit && (
            <button
              className="btn soft"
              onClick={(event) => {
                const list = event.currentTarget.parentElement
                setLimit((n) => n + 30)
                requestAnimationFrame(() => list.querySelectorAll('[data-player]')[limit]?.focus())
              }}
            >
              {t('Показать ещё', 'Show more')}
            </button>
          )}
        </div>
      ) : (
        <div className="soc-empty">
          <Art name="find" size={55} />
          {t('Ник не найден', 'No match')}
          <button
            className="soc-link"
            onClick={(event) => {
              event.currentTarget.closest('.social')?.querySelector('input[type=search]')?.focus()
              search('')
              toggle(false)
            }}
          >
            {t('Показать всех', 'Show everyone')}
          </button>
        </div>
      )}
    </>
  )
})

function GiftPicker({ me, t, busy, toy, send, now, open, recipient }) {
  const [selected, select] = useState(null)
  const slots = useMemo(() => stacks(me.items), [me.items])
  const item =
    selected &&
    slots.find(
      ({ item: i }) =>
        i.id === selected.id &&
        frameShape(i) === frameShape(selected) &&
        (i.x == null) === (selected.x == null) &&
        i.shared === selected.shared,
    )?.item
  const label = (i) => toy(i).name + (frameShape(i) ? ' · ' + t(...shapeNames[i.shape]) : '')
  const action = useRef(null)
  useEffect(() => {
    if (selected) action.current?.scrollIntoView({ block: 'nearest' })
  }, [selected])
  if (!me.items.length)
    return (
      <button className="btn soft" onClick={() => open('shop', 'toys')}>
        <Art name="shop" />
        {t('Выбрать игрушку в магазине', 'Find an ornament in the shop')}
      </button>
    )
  return (
    <>
      <small>
        {t('Подарков осталось', 'Gifts left')} · {me.giftsReset <= now ? 3 : me.giftsLeft}
      </small>
      <div className="soc-toys">
        {[...slots]
          .sort(
            (a, b) =>
              priority(toy(a.item)) - priority(toy(b.item)) ||
              Number(a.item.x != null) - Number(b.item.x != null),
          )
          .map(({ item: i, count }) => {
            const name =
              label(i) +
              (i.x != null ? t(' (на ёлке)', ' (on tree)') : '') +
              (i.shared ? t(' · копия уже на общей ёлке', ' · already shared') : '')
            return (
              <button
                key={i.id}
                title={name}
                aria-label={name}
                aria-pressed={i === item}
                disabled={busy}
                onClick={() => select(i)}
              >
                {frameShape(i) ? (
                  <Bauble entry={toy(i)} shape={i.shape} size={44} />
                ) : (
                  <img alt="" src={toy(i).image} loading="lazy" onError={fallback} />
                )}
                {i.x != null && <img className="gift-placed" alt="" src="/art/my-tree.webp" />}
                {count > 1 && <b className="copies">×{count}</b>}
              </button>
            )
          })}
      </div>
      {item && (
        <span className="soc-gift-label" key={item.id}>
          {label(item)} {item.x != null && t('· снимем с ёлки', '· will leave your tree')}
          <small>
            {t('Кому', 'To')} · <bdi>{recipient.name}</bdi>
          </small>
        </span>
      )}
      <button ref={action} className="btn" disabled={!item || busy} onClick={() => send(item)}>
        {item ? t('Отправить подарок', 'Send gift') : t('Выберите игрушку', 'Choose an ornament')}
      </button>
    </>
  )
}

function Profile({
  me,
  player,
  backdrop,
  t,
  busy,
  run,
  visit,
  toy,
  inbox,
  lab,
  open,
  clockOffset,
  feedback,
  clearNotice,
}) {
  const [panel, setPanel] = useState('')
  const options = useRef(null)
  useEffect(() => {
    if (panel) options.current?.scrollIntoView({ block: 'nearest' })
  }, [panel])
  const now = useServerTime(clockOffset, [me.stealAt, me.giftsReset])

  if (!player) return <div className="soc-empty">{t('Игрок не найден', 'Player not found')}</div>
  const target = player.id
  const voted = me.voted.includes(target)
  const pending = me.offers.filter((o) => o.from === target)
  const toggle = (key) => {
    clearNotice()
    setPanel(panel === key ? '' : key)
  }
  const send = async (data, message) => {
    if (await run({ ...data, target }, message)) setPanel('')
  }
  const stealWait = me.stealAt > now
  const giftWait = !me.giftsLeft && me.giftsReset > now
  return (
    <>
      <IdentityCard player={player} t={t} fallbackBanner={backdrop} />
      <div className="soc-profile">
        <Mini {...player} />
        <div className="soc-bio">
          <Genes tree={player} t={t} />
          <small>
            {player.online ? t('В сети', 'Online') : t('Не в сети', 'Offline')}
            {player.twitchName && (
              <>
                {' '}
                · Twitch <bdi>@{player.twitchName}</bdi>
              </>
            )}
          </small>
        </div>
        {target === me.id && open && (
          <button className="btn soft open-studio" onClick={() => open('studio')}>
            <Art name="profile" />
            {t('Примерочная', 'Dressing room')}
          </button>
        )}
      </div>
      <div className="soc-stats">
        {tabs.slice(0, 3).map(([key, art, ru, en]) => (
          <div key={key}>
            <small>{t(ru, en)}</small>
            <span key={player[key]} className="soc-score">
              <Art name={art} />
              {key === 'contribution' && '+'}
              {player[key]}
              {key === 'height' && t(' см', ' cm')}
            </span>
          </div>
        ))}
      </div>
      <button className="btn" disabled={busy} onClick={() => visit(target)}>
        <Art name="fir-icon" />
        {t('Посмотреть ёлку', 'View tree')}
      </button>
      {target !== me.id && (
        <>
          <div className="soc-actions">
            <button
              className="btn soft"
              disabled={busy || voted}
              onClick={() => send({ type: 'vote' }, t('Голос учтён!', 'Vote counted!'))}
            >
              <Art name="love" />
              {voted ? t('Голос отдан', 'Voted') : t('Голосовать', 'Vote')}
            </button>
            <button
              className="btn soft"
              disabled={busy || giftWait}
              aria-expanded={panel === 'gift' && !giftWait}
              onClick={() => toggle('gift')}
            >
              <Art name="gift" />
              {t('Подарить', 'Give gift')}
              {giftWait && (
                <span>
                  <Timer until={me.giftsReset} offset={clockOffset} />
                </span>
              )}
            </button>
            <button
              className="btn soft"
              disabled={busy || stealWait}
              aria-expanded={panel === 'steal' && !stealWait}
              onClick={() => toggle('steal')}
            >
              <Art name="steal" />
              {t('Украсть', 'Steal')}
              {stealWait && (
                <span>
                  <Timer until={me.stealAt} offset={clockOffset} />
                </span>
              )}
            </button>
            <button className="btn soft" disabled={busy} onClick={lab}>
              <Art name="lab" />
              {t('Гены', 'Genes')}
            </button>
          </div>
          {feedback}
          {panel === 'gift' && !giftWait && (
            <div ref={options} className="soc-box">
              <GiftPicker
                {...{ me, t, busy, toy, now, open }}
                recipient={player}
                send={(i) => send({ type: 'give', id: i.id }, t('Подарок отправлен!', 'Gift sent!'))}
              />
            </div>
          )}
          {panel === 'steal' && !stealWait && (
            <div ref={options} className="soc-box">
              <span>
                {t(
                  'Забрать у соседа случайную игрушку? Следующая кража через три часа.',
                  'Take a random ornament? You’ll have to wait three hours to steal again.',
                )}
              </span>
              <button
                className="btn danger"
                disabled={busy || stealWait}
                onClick={() =>
                  send({ type: 'steal' }, (i) => t('Теперь у вас', 'You got') + ' · ' + toy(i).name)
                }
              >
                {t('Забрать игрушку', 'Take ornament')}
              </button>
            </div>
          )}
          {pending.length > 0 && (
            <button className="soc-link" disabled={busy} onClick={inbox}>
              <Art name="mail" />
              {t('Открыть предложения', 'View offers')} · {pending.length}
            </button>
          )}
        </>
      )}
    </>
  )
}

export default function Social({
  me: account,
  clockOffset = 0,
  players,
  catalog,
  act,
  open,
  lang,
  visit,
  visits,
  visiting,
  cancelVisit,
  initial = 'height',
  shop,
  earn,
  onTitle,
}) {
  const now = useServerTime(
    clockOffset,
    account.offers.map((o) => o.expires),
  )
  const live = account.offers.filter((o) => o.expires > now)
  const me = live.length === account.offers.length ? account : { ...account, offers: live }
  const startsOnBoard = tabs.some(([key]) => key === initial)
  const [board, setBoard] = useState(startsOnBoard ? initial : 'height')
  const [inVisits, setVisits] = useState(initial === 'visits')
  const [selected, setSelected] = useState(
    startsOnBoard || inVisits || initial === 'offers' ? null : initial,
  )
  const [readOffer, setReadOffer] = useState(false)
  const [inLab, setLab] = useState(initial === 'offers')
  const [query, search] = useState('')
  const [online, toggle] = useState(false)
  const [limit, setLimit] = useState(30)
  useEffect(() => {
    setLimit(30)
  }, [online, query, board])
  const [notice, setNotice] = useState(null)
  const status = useRef(null)
  useEffect(() => {
    if (notice && !inLab) status.current?.scrollIntoView({ block: 'nearest' })
  }, [notice, inLab])
  const [busy, setBusy] = useState(false)
  const container = useRef(null)
  const lastControl = useRef(null)
  function trackAction(event) {
    // Profiles, rankings and trades share one dialog. Only a repeat on the
    // same control should keep a pending visit alive.
    const control = event.target.closest('button, input')
    if (!control) return
    if (visiting && lastControl.current !== control) cancelVisit()
    lastControl.current = control
  }
  const previous = useRef(null)
  const fromVisits = useRef(false)
  const fromPinned = useRef(false)
  const t = useCallback((ru, en) => (lang === 'ru' ? ru : en), [lang])
  const find = useMemo(() => (inVisits ? null : directory(players)), [players, inVisits])
  const catalogMap = useMemo(() => new Map(catalog.map((entry) => [entry.key, entry])), [catalog])
  const inspect = useCallback((id, pinned = false) => {
    fromPinned.current = pinned
    setSelected(id)
    setNotice(null)
  }, [])
  function toy(i) {
    const entry = catalogMap.get(i?.key)
    if (!entry) return { key: i.key, name: t('Игрушка', 'Ornament'), image: '/art/toy1.webp' }
    return entry
  }
  const incoming = me.offers.filter((o) => o.to === me.id).length

  useEffect(() => {
    onTitle?.(
      inLab
        ? t('Обмен генами', 'Gene exchange')
        : inVisits
          ? t('В гостях', 'Recent visits')
          : t('Соседи', 'Neighbors'),
    )
  }, [inLab, inVisits, t, onTitle])

  useEffect(() => {
    const node = container.current
    if (selected || inLab || inVisits) node.querySelector('.soc-link')?.focus()
    else if (fromVisits.current) {
      const focus = node.querySelector('.soc-visit-all') || node.querySelector('[aria-pressed=true]')
      focus?.focus()
    } else if (previous.current) {
      const row = Array.from(node.querySelectorAll('[data-player]')).find(
        (el) => el.dataset.player === previous.current,
      )
      const focus =
        (fromPinned.current && node.querySelector('.soc-own')) ||
        row ||
        node.querySelector('[aria-pressed=true]')
      focus?.focus()
    }
    previous.current = selected
    fromVisits.current = inVisits
  }, [selected, inLab, inVisits])

  function lab() {
    setReadOffer(false)
    setNotice(null)
    setLab(true)
  }
  function back(retain = false) {
    if (!retain) setNotice(null)
    if (inLab) setLab(false)
    else if (inVisits) setVisits(false)
    else setSelected(null)
  }

  async function run(action, success) {
    if (busy) return false
    setBusy(true)
    setNotice(null)
    try {
      const result = await act(action)
      const ornament =
        action.type === 'give'
          ? me.items.find((i) => i.id === action.id)
          : action.type === 'steal'
            ? result
            : null
      setNotice({ action, ornament, text: typeof success === 'function' ? success(result) : success })
      return true
    } catch {
      // The app shows localized errors for failed actions.
      return false
    } finally {
      setBusy(false)
    }
  }

  const clearNotice = () => setNotice(null)
  const common = { me, t, run, busy, visit, clockOffset, clearNotice }
  const icon = { vote: 'love', accept: 'sprout', offer: 'mail', buy: 'syringe' }[notice?.action.type]
  const feedback = (
    <div role="status" ref={status} className="soc-feedback" data-action={notice?.action.type}>
      {notice && (
        <>
          {notice.ornament ? (
            <Bauble entry={toy(notice.ornament)} shape={notice.ornament.shape} size={34} />
          ) : icon ? (
            <Art name={icon} size={30} />
          ) : (
            <Check size={18} />
          )}
          {notice.text}
        </>
      )}
    </div>
  )
  return (
    <section ref={container} className="social" onClickCapture={trackAction}>
      {selected || inLab || inVisits ? (
        <button className="soc-link" disabled={busy} onClick={() => back()}>
          <ArrowLeft size={17} />
          {inLab && selected ? t('К соседу', 'Back to player') : t('К рейтингу', 'Rankings')}
        </button>
      ) : (
        <div className="soc-tabs">
          {tabs.map(([key, art, ru, en]) => (
            <button key={key} aria-pressed={board === key} onClick={() => setBoard(key)}>
              <Art name={art} size={32} />
              {t(ru, en)}
            </button>
          ))}
          <button onClick={lab}>
            <Art name="lab" size={32} />
            <span>{t('Обмен', 'Offers')}</span>
            {incoming > 0 && <b key={incoming}>{incoming}</b>}
          </button>
        </div>
      )}
      {inLab ? (
        <Lab
          {...common}
          players={players}
          shop={shop}
          earn={earn}
          find={find}
          peer={selected}
          back={back}
          readOffer={readOffer}
          feedback={feedback}
          completed={notice?.action.id}
        />
      ) : inVisits ? (
        <Visits {...{ visits, t, visit, visiting }} />
      ) : selected ? (
        <Profile
          {...common}
          player={selected === me.id ? me : players.find((p) => p.id === selected)}
          backdrop={visitScene(visits?.entries?.find(({ player }) => player.id === selected)?.scene)}
          open={open}
          feedback={feedback}
          toy={toy}
          lab={lab}
          inbox={() => {
            lab()
            setReadOffer(true)
          }}
        />
      ) : (
        <>
          {!online && !query.trim() && (
            <Visits {...{ visits, t, visit, visiting }} expand={() => setVisits(true)} />
          )}
          <Board
            {...{ players, t, board, query, search, inspect, online, toggle, find, limit, setLimit }}
            self={me.id}
          />
        </>
      )}
    </section>
  )
}
