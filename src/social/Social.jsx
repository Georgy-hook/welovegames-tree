import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronRight,
  Coins,
  Gift,
  Hand,
  Heart,
  Inbox,
  Ruler,
  Search,
  Sprout,
  Syringe,
  TreePine,
  Users,
} from 'lucide-react'
import './social.css'

const tabs = [
  ['height', Ruler, 'Высота', 'Height'],
  ['votes', Heart, 'Голоса', 'Votes'],
  ['contribution', Sprout, 'Вклад', 'Points'],
  ['offers', Inbox, 'Обмен', 'Offers'],
]

function Avatar({ player, t }) {
  const fallback = '/art/avatar.webp'
  return (
    <span className="soc-avatar">
      <img
        alt=""
        loading="lazy"
        src={player.avatar || fallback}
        onError={(e) => {
          if (e.currentTarget.getAttribute('src') !== fallback) e.currentTarget.src = fallback
        }}
      />
      {player.online && <i role="img" aria-label={t('В сети', 'Online')} />}
    </span>
  )
}

function Genes({ tree, t }) {
  const species = { fir: t('Пихта', 'Fir'), spruce: t('Ель', 'Spruce'), pine: t('Сосна', 'Pine') }
  const colors = {
    green: t('зелёная', 'green'),
    orange: t('оранжевая', 'orange'),
    violet: t('фиолетовая', 'violet'),
    blue: t('голубая', 'blue'),
  }
  return (
    <span>
      {species[tree.species]} · {colors[tree.color]}
      {tree.secondary && <> + {colors[tree.secondary]}</>}
    </span>
  )
}

function Timer({ until }) {
  const [now, setNow] = useState(Date.now)
  const left = Math.max(0, Math.ceil((until - now) / 1000))
  useEffect(() => {
    if (!left) return
    const id = setTimeout(() => setNow(Date.now()), 1000)
    return () => clearTimeout(id)
  }, [left, now])
  const parts = [Math.floor(left / 60) % 60, left % 60]
  if (left >= 3600) parts.unshift(Math.floor(left / 3600))
  return parts.map((n) => String(n).padStart(2, '0')).join(':')
}

function Board({ players, me, t, board, query, search, inspect, limit, showMore }) {
  const needle = query.trim().toLowerCase()
  let rank = 0
  const rows = [...players]
    .sort((a, b) => b[board] - a[board] || a.id.localeCompare(b.id))
    .map((player, index, list) => {
      if (!index || list[index - 1][board] !== player[board]) rank = index + 1
      return { player, rank }
    })
    .filter(({ player }) => player.name.toLowerCase().includes(needle))
  const Icon = tabs.find(([key]) => key === board)[1]
  const label = t('Найти по нику', 'Find a player')

  return (
    <>
      <label className="soc-search">
        <Search size={18} />
        <input
          className="field"
          type="search"
          aria-label={label}
          placeholder={label}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      {board === 'contribution' && (
        <small>
          {t(
            'По очку за подкормку или украшение общей ёлки',
            'One point for each feeding or decoration on the shared tree',
          )}
        </small>
      )}
      <div className="soc-list">
        {rows.slice(0, limit).map(({ player, rank }) => (
          <button
            key={player.id}
            data-player={player.id}
            className="soc-row"
            onClick={() => inspect(player.id)}
          >
            <span className="soc-rank" data-rank={rank}>
              {rank}
            </span>
            <Avatar player={player} t={t} />
            <span className="soc-name">{player.name}</span>
            {player.id === me.id && <small>{t('вы', 'you')}</small>}
            <span className="soc-score">
              <Icon size={16} />
              {board === 'contribution' && '+'}
              {player[board]}
              {board === 'height' && t(' см', ' cm')}
            </span>
            <ChevronRight className="soc-chevron" size={16} />
          </button>
        ))}
        {rows.length > limit && (
          <button className="btn soft" onClick={showMore}>
            {t('Показать ещё', 'Show more')}
          </button>
        )}
      </div>
      {!rows.length ? (
        <div className="soc-empty" role="status">
          {t('Ник не найден. Попробуйте часть имени.', 'No match. Try part of the name.')}
        </div>
      ) : (
        players.length === 1 && (
          <div className="soc-empty">
            <Users />
            {t(
              'Пока здесь только вы. Позовите друзей в игру!',
              'Just you so far. Invite friends to play!',
            )}
          </div>
        )
      )}
    </>
  )
}

function GiftPicker({ me, t, busy, toy, send, now }) {
  const [selected, select] = useState(null)
  const item = me.items.find((i) => i.id === selected)
  if (!me.items.length)
    return <small>{t('За игрушками загляните в магазин.', 'Visit the shop to get ornaments.')}</small>
  return (
    <>
      <small>
        {t('Подарков осталось', 'Gifts left')} · {me.giftsReset <= now ? 3 : me.giftsLeft}
      </small>
      <div className="soc-toys">
        {me.items.map((i) => {
          const name = toy(i).name + (i.x != null ? t(' (на ёлке)', ' (on tree)') : '')
          return (
            <button
              key={i.id}
              title={name}
              aria-label={name}
              aria-pressed={i === item}
              disabled={busy}
              onClick={() => select(i.id)}
            >
              <img alt="" src={toy(i).image} loading="lazy" />
              {i.x != null && <TreePine size={14} />}
            </button>
          )
        })}
      </div>
      {item && (
        <span>
          {toy(item).name} {item.x != null && t('· снимем с ёлки', '· will leave your tree')}
        </span>
      )}
      <button className="btn" disabled={!item || busy} onClick={() => send(item)}>
        {item ? t('Отправить подарок', 'Send gift') : t('Выберите игрушку', 'Choose an ornament')}
      </button>
    </>
  )
}

function OfferForm({ me, t, busy, send }) {
  const [price, setPrice] = useState('0')
  if (!me.syringes)
    return (
      <small>
        {t(
          'Для обмена нужен шприц. Его можно купить в магазине.',
          'Get a syringe at the shop to offer your genes.',
        )}
      </small>
    )
  return (
    <form
      className="soc-box"
      onSubmit={(e) => {
        e.preventDefault()
        if (price && !busy) send(Number(price))
      }}
    >
      <div className="soc-inline">
        <Genes tree={{ ...me, secondary: null }} t={t} />
        <span className="soc-score">
          <Syringe size={16} />
          −1
        </span>
      </div>
      <small>
        {t(
          'Предложение действует час. Если сосед не согласится, шприц вернётся.',
          'Offers last an hour. You get your syringe back if they decline.',
        )}
      </small>
      <label className="soc-inline">
        {t('Цена в монетах', 'Price in coins')}
        <input
          className="field"
          aria-label={t('Цена в монетах от 0 до 9999', 'Price in coins from 0 to 9999')}
          inputMode="numeric"
          pattern="[0-9]{1,4}"
          required
          value={price}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            if (/^[0-9]{0,4}$/.test(e.target.value)) setPrice(e.target.value)
          }}
        />
      </label>
      <button disabled={busy || !price} className="btn">
        {price && !Number(price)
          ? t('Предложить бесплатно', 'Offer for free')
          : t('Предложить гены', 'Offer genes')}
      </button>
    </form>
  )
}

function Offers({ me, players, t, inspect, run, busy, offers }) {
  if (!offers.length)
    return (
      <div className="soc-empty">
        <Inbox size={32} />
        <b>{t('Предложений пока нет', 'No offers yet')}</b>
        <small>
          {t(
            'Выберите соседа в рейтинге и предложите ему гены своей ёлки.',
            'Pick a player in the rankings to offer your tree’s genes.',
          )}
        </small>
      </div>
    )
  return (
    <div className="soc-list">
      {[...offers]
        .sort((a, b) => Number(a.from === me.id) - Number(b.from === me.id))
        .map((o) => {
          const incoming = o.to === me.id
          const other = players.find((p) => p.id === (incoming ? o.from : o.to))
          const short = o.price - me.coins
          return (
            <div key={o.id} className="soc-box">
              <div className="soc-inline">
                <small>{incoming ? t('От', 'From') : t('Кому', 'To')}</small>
                {other && (
                  <button className="soc-link" onClick={() => inspect(other.id)}>
                    <span className="soc-name">{other.name}</span>
                    <ArrowUpRight size={16} />
                  </button>
                )}
                {o.expires && (
                  <small>
                    <Timer until={o.expires} />
                  </small>
                )}
              </div>
              <div className="soc-inline">
                <Genes tree={o} t={t} />
                <span className="soc-score">
                  <Coins size={16} />
                  {o.price}
                </span>
              </div>
              {incoming && (
                <small>
                  {t('После обмена', 'Your tree after the trade')} ·{' '}
                  <Genes
                    t={t}
                    tree={{
                      species: o.species,
                      color: me.color,
                      secondary: o.color !== me.color ? o.color : null,
                    }}
                  />
                </small>
              )}
              {incoming && short > 0 && (
                <small>
                  {t('Не хватает монет', 'Coins needed')} · {short}
                </small>
              )}
              <div className="soc-actions">
                {incoming && (
                  <button
                    className="btn"
                    disabled={busy || short > 0}
                    onClick={() =>
                      run({ type: 'accept', id: o.id }, t('Гены получены!', 'Genes received!'))
                    }
                  >
                    {o.price ? t('Купить за ', 'Buy for ') + o.price : t('Принять', 'Accept')}
                  </button>
                )}
                <button
                  className="btn soft"
                  disabled={busy}
                  onClick={() =>
                    run(
                      { type: 'decline', id: o.id },
                      incoming
                        ? t('Вы отказались', 'Offer declined')
                        : t('Предложение отменено', 'Offer withdrawn'),
                    )
                  }
                >
                  {incoming ? t('Отказаться', 'Decline') : t('Отозвать предложение', 'Withdraw offer')}
                </button>
              </div>
            </div>
          )
        })}
    </div>
  )
}

function Profile({ me, player, t, busy, run, visit, toy, inbox }) {
  const [panel, setPanel] = useState('')
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const next = Math.min(...[me.stealAt, me.giftsReset].filter((date) => date > now))
    if (Number.isFinite(next)) {
      const id = setTimeout(() => setNow(Date.now()), Math.max(0, next - Date.now()))
      return () => clearTimeout(id)
    }
  }, [now, me.stealAt, me.giftsReset])

  if (!player) return <div className="soc-empty">{t('Игрок не найден', 'Player not found')}</div>
  const target = player.id
  const voted = me.voted.includes(target)
  const pending = me.offers.filter((o) => o.from === target || o.to === target)
  const toggle = (key) => setPanel(panel === key ? '' : key)
  const send = async (data, message) => {
    if (await run({ ...data, target }, message)) setPanel('')
  }
  const stealWait = me.stealAt > now
  const giftWait = !me.giftsLeft && me.giftsReset > now
  return (
    <>
      <div className="soc-profile">
        <Avatar player={player} t={t} />
        <div>
          <strong>{player.name}</strong>
          {player.twitchName && <small>Twitch · {player.twitchName}</small>}
          <small>
            {player.online ? t('В сети', 'Online') : t('Не в сети', 'Offline')} ·{' '}
            <Genes tree={player} t={t} />
          </small>
        </div>
      </div>
      <div className="soc-stats">
        {tabs.slice(0, 3).map(([key, Icon, ru, en]) => (
          <div key={key}>
            <small>{t(ru, en)}</small>
            <span className="soc-score">
              <Icon size={16} />
              {key === 'contribution' && '+'}
              {player[key]}
              {key === 'height' && t(' см', ' cm')}
            </span>
          </div>
        ))}
      </div>
      <button className="btn" onClick={() => visit(target)}>
        <TreePine size={19} />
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
              <Heart size={17} fill={voted ? 'currentColor' : 'none'} />
              {voted ? t('Голос отдан', 'Voted') : t('Голосовать', 'Vote')}
            </button>
            <button
              className="btn soft"
              disabled={busy || giftWait}
              aria-expanded={panel === 'gift'}
              onClick={() => toggle('gift')}
            >
              <Gift size={17} />
              {t('Подарить', 'Give gift')}
              {giftWait && <Timer until={me.giftsReset} />}
            </button>
            <button
              className="btn soft"
              disabled={busy || stealWait}
              aria-expanded={panel === 'steal'}
              onClick={() => toggle('steal')}
            >
              <Hand size={17} />
              {t('Украсть', 'Steal')}
              {stealWait && <Timer until={me.stealAt} />}
            </button>
            <button
              className="btn soft"
              disabled={busy}
              aria-expanded={panel === 'genes'}
              onClick={() => (pending.some((o) => o.to === target) ? inbox() : toggle('genes'))}
            >
              <Syringe size={17} />
              {t('Гены', 'Genes')}
            </button>
          </div>
          {panel === 'gift' && (
            <div className="soc-box">
              <GiftPicker
                {...{ me, t, busy, toy, now }}
                send={(i) => send({ type: 'give', id: i.id }, t('Подарок отправлен!', 'Gift sent!'))}
              />
            </div>
          )}
          {panel === 'steal' && (
            <div className="soc-box">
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
          {panel === 'genes' && !pending.some((o) => o.to === target) && (
            <OfferForm
              {...{ me, t, busy }}
              send={(price) => send({ type: 'offer', price }, t('Предложение отправлено', 'Offer sent'))}
            />
          )}
          {pending.length > 0 && (
            <button className="soc-link" onClick={inbox}>
              <Inbox size={17} />
              {t('Открыть предложения', 'View offers')} · {pending.length}
            </button>
          )}
        </>
      )}
    </>
  )
}

export default function Social({ me, players, catalog, act, lang, visit, initial = 'height' }) {
  const startsOnBoard = tabs.some(([key]) => key === initial)
  const [board, setBoard] = useState(startsOnBoard ? initial : 'height')
  const [selected, setSelected] = useState(startsOnBoard ? null : initial)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(30)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const container = useRef(null)
  const previous = useRef(null)
  const t = (ru, en) => (lang === 'ru' ? ru : en)
  function toy(i) {
    const entry = catalog.find((entry) => entry.key === i?.key)
    if (!entry) return { name: t('Игрушка', 'Ornament'), image: '/art/toy1.webp' }
    if (lang === 'en' && /^toy[1-8]$/.test(entry.key)) {
      const names = [
        'Red bauble',
        'Blue bauble',
        'Bell',
        'Gingerbread',
        'Kitten',
        'Candy cane',
        'Penguin',
        'Crescent moon',
      ]
      return { ...entry, name: names[Number(entry.key.slice(3)) - 1] }
    }
    return entry
  }
  const incoming = me.offers.filter((o) => o.to === me.id).length

  useEffect(() => {
    const node = container.current
    if (selected) node.querySelector('.soc-link')?.focus()
    else if (previous.current) {
      const row = Array.from(node.querySelectorAll('[data-player]')).find(
        (el) => el.dataset.player === previous.current,
      )
      const focus = row || node.querySelector('[aria-pressed=true]')
      focus?.focus()
    }
    previous.current = selected
  }, [selected])

  function navigate(tab, player = null) {
    setNotice('')
    if (tab !== board) setLimit(30)
    setBoard(tab)
    setSelected(player)
  }

  async function run(action, success) {
    if (busy) return false
    setBusy(true)
    setNotice('')
    try {
      const result = await act(action)
      setNotice(typeof success === 'function' ? success(result) : success)
      return true
    } catch {
      // The app shows localized errors for failed actions.
      return false
    } finally {
      setBusy(false)
    }
  }

  const inspect = (id) => navigate(board, id)
  const common = { me, players, t, inspect, run, busy }
  return (
    <section ref={container} className="social">
      {selected ? (
        <button className="soc-link" disabled={busy} onClick={() => navigate(board)}>
          <ArrowLeft size={17} />
          {board === 'offers' ? t('К обменам', 'Back to offers') : t('К рейтингу', 'Rankings')}
        </button>
      ) : (
        <div className="soc-tabs">
          {tabs.map(([key, Icon, ru, en]) => (
            <button key={key} aria-pressed={key === board} onClick={() => navigate(key)}>
              <Icon size={18} />
              {t(ru, en)}
              {key === 'offers' && incoming > 0 && <b>{incoming}</b>}
            </button>
          ))}
        </div>
      )}
      <div role="status">
        {notice && (
          <>
            <Check size={18} />
            {notice}
          </>
        )}
      </div>
      {selected ? (
        <Profile
          {...common}
          key={selected}
          player={players.find((p) => p.id === selected)}
          toy={toy}
          visit={visit}
          inbox={() => navigate('offers')}
        />
      ) : board === 'offers' ? (
        <Offers {...common} offers={me.offers} />
      ) : (
        <Board
          {...common}
          board={board}
          query={query}
          limit={limit}
          search={(value) => {
            setQuery(value)
            setLimit(30)
          }}
          showMore={() => setLimit((n) => n + 30)}
        />
      )}
    </section>
  )
}
