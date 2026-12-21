import { useState, useMemo, useEffect, useRef } from 'react'
import { ChevronLeft, ChevronRight, ChevronDown } from 'lucide-react'
import { Art, Avatar, Genes, Lookup, Mini, Timer } from './Common'
import { hybrid, matches } from './directory'
import { StyledName } from '../profile/Identity'

function Experiment({ recipient, donor, t, own = false }) {
  const result = hybrid(recipient, donor)
  const same = result.species === recipient.species && result.secondary === recipient.secondary
  return (
    <div className="lab-experiment">
      <div className="lab-window">
        <Mini {...recipient} />
        <Art name="trade" size={60} />
        <Mini {...result} />
      </div>
      <div className="lab-labels">
        <div>
          <small>{own ? t('Ваша ёлка', 'Your tree') : t('Ёлка соседа', 'Their tree')}</small>
          <Genes tree={recipient} t={t} />
        </div>
        <div>
          <small>{same ? t('Без изменений', 'No change') : t('После прививки', 'After grafting')}</small>
          <Genes tree={result} t={t} />
        </div>
      </div>
    </div>
  )
}

function Compose({ me, target, run, earn, busy, t, sent }) {
  const [paid, setPaid] = useState(false)
  const [price, setPrice] = useState('50')
  const valid = !paid || (/^\d{1,4}$/.test(price) && Number(price) > 0)
  async function submit(e) {
    e.preventDefault()
    if (
      !busy &&
      me.syringes > 0 &&
      valid &&
      (await run(
        { type: 'offer', target, price: paid ? Number(price) : 0 },
        t('Предложение отправлено', 'Offer sent'),
      ))
    )
      sent()
  }
  return (
    <form className="lab-compose" onSubmit={submit}>
      <div className="lab-cost">
        <button type="button" aria-pressed={!paid} onClick={() => setPaid(false)}>
          <Art name="gift" />
          {t('Подарить', 'Gift')}
        </button>
        <button type="button" aria-pressed={paid} onClick={() => setPaid(true)}>
          <Art name="coin" />
          {t('Продать', 'Sell')}
        </button>
        {paid && (
          <input
            className="field"
            aria-label={t('Цена в монетах от 1 до 9999', 'Price in coins from 1 to 9999')}
            aria-invalid={!valid}
            inputMode="numeric"
            placeholder="1–9999"
            value={price}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setPrice(e.target.value)}
          />
        )}
      </div>
      <small>
        {!valid
          ? t('Введите цену от 1 до 9999 монет.', 'Enter a price of 1 to 9999 coins.')
          : t(
              'На ответ есть час. Если сосед не согласится, шприц вернётся.',
              'They have an hour to accept. You get your syringe back if they don’t.',
            )}
      </small>
      {me.syringes > 0 ? (
        <button
          className="btn"
          disabled={busy || !valid}
          aria-description={t('На отправку уйдёт один шприц', 'Sending costs one syringe')}
        >
          {!paid ? (
            t('Предложить бесплатно', 'Offer for free')
          ) : valid ? (
            <>
              {t('Предложить за ', 'Offer for ')}
              {Number(price)} <Art name="coin" size={22} />
            </>
          ) : (
            t('Предложить', 'Offer')
          )}
          <span aria-hidden="true" className="lab-charge">
            −1 <Art name="syringe" size={26} />
          </span>
        </button>
      ) : me.coins >= 75 ? (
        <button
          className="btn"
          type="button"
          disabled={busy}
          onClick={() =>
            run(
              { type: 'buy', key: 'syringe' },
              t(
                'Шприц куплен. Можно отправить предложение.',
                'Syringe ready. Send your offer when you like.',
              ),
            )
          }
        >
          <Art name="syringe" />
          {t('Купить шприц за', 'Buy a syringe for')} 75 <Art name="coin" size={22} />
        </button>
      ) : (
        <button className="btn" type="button" onClick={earn}>
          <Art name="play" />
          {t('Не хватает на шприц', 'Earn for a syringe')} · {75 - me.coins}{' '}
          <Art name="coin" size={22} />
        </button>
      )}
    </form>
  )
}

function Decision({ offer, me, t, run, busy }) {
  const incoming = offer.to === me.id
  const short = offer.price - me.coins
  const [expired, setExpired] = useState(offer.expires <= Date.now())
  useEffect(() => {
    const id = setTimeout(() => setExpired(true), Math.max(0, offer.expires - Date.now()))
    return () => clearTimeout(id)
  }, [offer.expires])
  if (expired) return <small>{t('Срок предложения истёк', 'Offer expired')}</small>
  return (
    <>
      <div className="lab-summary">
        <Art name={offer.price ? 'coin' : 'gift'} />
        <b>{offer.price ? (incoming ? '−' : '+') + offer.price : t('В подарок', 'Free gift')}</b>
        {incoming && offer.price > 0 && (
          <small>
            {short > 0
              ? t('Не хватает ', 'Need ') + short + t(' мон.', ' more')
              : t('Останется ', 'Balance after ') + (me.coins - offer.price)}
          </small>
        )}
        <span>
          <Timer until={offer.expires} />
        </span>
      </div>
      <div className="soc-actions">
        {incoming && (
          <button
            className="btn"
            disabled={busy || short > 0}
            onClick={() => run({ type: 'accept', id: offer.id }, t('Гены получены!', 'Genes received!'))}
          >
            {offer.price ? t('Купить за ', 'Buy for ') + offer.price : t('Принять', 'Accept')}
          </button>
        )}
        <button
          className="btn soft"
          disabled={busy}
          onClick={() =>
            run(
              { type: 'decline', id: offer.id },
              incoming
                ? t('Вы отказались', 'Offer declined')
                : t('Предложение отменено', 'Offer withdrawn'),
            )
          }
        >
          {incoming ? t('Отказаться', 'Decline') : t('Отозвать предложение', 'Withdraw offer')}
        </button>
      </div>
    </>
  )
}

function Picker({ options, choose, find, t }) {
  const [query, search] = useState('')
  const [limit, setLimit] = useState(20)
  const rows = useMemo(() => matches(options, find(query)), [options, find, query])
  return (
    <>
      <Lookup focus {...{ query, search, t }} />
      <div className="soc-list">
        {rows.slice(0, limit).map(({ player, offer }) => (
          <button key={player.id} className="soc-person" onClick={() => choose(player.id)}>
            <Avatar player={player} t={t} />
            <span className="soc-grow">
              <StyledName player={player} t={t} />
              <small>
                <Genes tree={offer || player} t={t} />
              </small>
            </span>
            {offer && (
              <>
                {offer.price || ''}
                <Art name={offer.price ? 'coin' : 'gift'} />
              </>
            )}
            <ChevronRight size={16} />
          </button>
        ))}
        {!rows.length && <small>{t('Ник не найден', 'No match')}</small>}
        {rows.length > limit && (
          <button className="btn soft" onClick={() => setLimit((n) => n + 20)}>
            {t('Показать ещё', 'Show more')}
          </button>
        )}
      </div>
    </>
  )
}

function Solo({ me, t, shop }) {
  const [color, setColor] = useState(me.color === 'orange' ? 'violet' : 'orange')
  const donor = { species: me.species === 'pine' ? 'spruce' : 'pine', color }
  return (
    <>
      <b>{t('Примерьте другой цвет хвои', 'Try a new needle color')}</b>
      <Experiment own recipient={me} donor={donor} t={t} />
      <div className="lab-colors">
        {['green', 'blue', 'orange', 'violet'].map((c) => (
          <button
            key={c}
            aria-pressed={color === c}
            onClick={() => setColor(c)}
            aria-label={t(
              { green: 'Зелёный', blue: 'Голубой', orange: 'Оранжевый', violet: 'Фиолетовый' }[c],
              c,
            )}
          >
            <span data-color={c} />
          </button>
        ))}
      </div>
      <small>
        {t(
          'Это пример. Когда появится сосед, вы сможете предложить ему гены своей ёлки.',
          'This is a preview. Once another player joins, you can offer them your tree’s genes.',
        )}
      </small>
      {!me.syringes && (
        <button className="btn" onClick={shop}>
          <Art name="syringe" />
          {t('Купить шприц', 'Buy a syringe')} · 75 <Art name="coin" />
        </button>
      )}
    </>
  )
}

export default function Lab({
  me,
  players,
  t,
  run,
  busy,
  shop,
  earn,
  find,
  peer,
  back,
  visit,
  readOffer,
}) {
  const people = useMemo(() => new Map(players.map((p) => [p.id, p])), [players])
  const groups = useMemo(() => {
    const incoming = [],
      outgoing = [],
      pending = new Set()
    for (const offer of me.offers) {
      const mine = offer.from === me.id
      if (mine) pending.add(offer.to)
      const player = people.get(mine ? offer.to : offer.from)
      if (player) (mine ? outgoing : incoming).push({ player, offer })
    }
    const compose = players
      .filter((p) => p.id !== me.id && !pending.has(p.id))
      .sort(
        (a, b) =>
          Number(b.online) - Number(a.online) ||
          Number(a.color === me.color || a.secondary === me.color) -
            Number(b.color === me.color || b.secondary === me.color) ||
          Number(a.species === me.species) - Number(b.species === me.species),
      )
      .map((player) => ({ player }))
    return { compose, incoming, outgoing }
  }, [players, people, me.id, me.color, me.species, me.offers])

  const { compose, incoming, outgoing } = groups
  const [mode, setMode] = useState(() =>
    readOffer
      ? 'incoming'
      : peer
        ? outgoing.some((o) => o.player.id === peer)
          ? 'outgoing'
          : 'compose'
        : incoming.length
          ? 'incoming'
          : compose.length
            ? 'compose'
            : 'outgoing',
  )
  const [id, select] = useState(peer || groups[mode][0]?.player.id)
  const [picking, setPicking] = useState(false)
  const recipient = useRef(null)
  const active = groups[mode].length
    ? mode
    : incoming.length
      ? 'incoming'
      : compose.length
        ? 'compose'
        : 'outgoing'
  const options = groups[active]
  const index = Math.max(
    0,
    options.findIndex((o) => o.player.id === id),
  )
  const { player, offer } = options[index] || {}
  function choose(id, tab = active) {
    if (picking) recipient.current?.focus()
    select(id)
    setMode(tab)
    setPicking(false)
  }

  if (!player) return <Solo {...{ me, t, shop }} />
  const receiving = active === 'incoming'
  return (
    <>
      <div className="lab-tabs">
        {[
          ['compose', 'lab', t('Новое', 'New')],
          ['incoming', 'mail', t('Мне', 'Inbox')],
          ['outgoing', 'trade', t('От меня', 'Sent')],
        ].map(([key, art, title]) => (
          <button
            key={key}
            disabled={!groups[key].length || busy}
            aria-pressed={active === key}
            onClick={() => choose(groups[key][0].player.id, key)}
          >
            <Art name={art} />
            {title}
            {key !== 'compose' && ' ' + groups[key].length}
          </button>
        ))}
      </div>
      <div className="lab-recipient">
        {options.length > 1 && (
          <button
            disabled={busy}
            aria-label={t('Предыдущий', 'Previous')}
            onClick={() => choose(options[(index + options.length - 1) % options.length].player.id)}
          >
            <ChevronLeft />
          </button>
        )}
        <button
          ref={recipient}
          className="soc-person"
          disabled={busy}
          onClick={() => setPicking(!picking)}
          aria-expanded={picking}
        >
          <Avatar player={player} t={t} />
          <span className="soc-grow">
            <small>{receiving ? t('От кого', 'From') : t('Кому', 'To')}</small>
            <StyledName player={player} t={t} />
          </span>
          <Art name="find" size={25} />
          <ChevronDown size={16} />
        </button>
        {options.length > 1 && (
          <button
            disabled={busy}
            aria-label={t('Следующий', 'Next')}
            onClick={() => choose(options[(index + 1) % options.length].player.id)}
          >
            <ChevronRight />
          </button>
        )}
      </div>
      {picking ? (
        <Picker {...{ options, choose, find, t }} />
      ) : (
        <>
          <Experiment own={receiving} recipient={receiving ? me : player} donor={offer || me} t={t} />
          {offer ? (
            <Decision key={offer.id} {...{ offer, me, t, run, busy }} />
          ) : (
            <Compose
              key={player.id}
              {...{ me, run, busy, earn, t }}
              target={player.id}
              sent={() => (peer === player.id ? back(true) : choose(player.id, 'outgoing'))}
            />
          )}
          <button className="soc-link" onClick={() => visit(player.id)}>
            <Art name="fir-icon" />
            {t('Посмотреть ёлку', 'View tree')}
          </button>
        </>
      )}
    </>
  )
}
