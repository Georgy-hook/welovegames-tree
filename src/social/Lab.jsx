import { useState, useMemo, useEffect, useRef } from 'react'
import { ChevronLeft, ChevronRight, ChevronDown } from 'lucide-react'
import { Art, Avatar, Genes, Lookup, Mini, Timer } from './Common'
import { tradeSelection, resolveTrade } from './trade'
import { hybrid, matches } from './directory'
import { StyledName } from '../profile/Identity'
import { GRAFT_LIMIT, TRAITS, graftCount, graftPreview, graftStatus } from '../../shared/genes.mjs'
import { crownFor } from '../tree/stages.js'

function Characteristics({ tree, t }) {
  const shape = crownFor(tree)
  const tip = { frost: t('иней', 'frost'), amber: t('янтарь', 'amber'), ruby: t('рубин', 'ruby') }
  return (
    <small className="lab-traits">
      {t(shape.ru, shape.en)}
      {tree.tips && ' · ' + tip[tree.tips]}
    </small>
  )
}

function Limitation({ reason, t }) {
  return (
    <small className="lab-limit" role="status">
      {reason === 'GRAFT_FULL'
        ? t('На этой ёлке уже три прививки. Больше добавить нельзя.', 'This tree has all three grafts.')
        : t('У ёлки уже есть эти признаки.', 'This tree already has those traits.')}
    </small>
  )
}

function Experiment({ recipient, donor, t, own = false, trait = 'all' }) {
  const count = graftCount(recipient)
  const same = Boolean(graftStatus(recipient, donor, trait))
  const result = same ? recipient : hybrid(recipient, donor, trait)
  // Replay only the small accents. Keep both branch models mounted on rapid switches.
  const preview = [recipient.id, donor.id, trait, graftPreview(recipient, donor, trait)].join(':')
  return (
    <div className="lab-experiment">
      <div className="lab-window">
        <Mini {...recipient} preview="before" />
        <Art key={preview} name="trade" size={60} />
        <Mini {...result} preview="after" />
        {!same && (
          <span key={'gene' + preview} aria-hidden="true" className="lab-gene lab-colors">
            <span data-color={donor.color} />
          </span>
        )}
      </div>
      <div className="lab-labels">
        <div>
          <small>
            {own ? t('Ваша ёлка', 'Your tree') : t('Ёлка соседа', 'Their tree')} · {count}/{GRAFT_LIMIT}
          </small>
          <Genes tree={recipient} t={t} />
          <Characteristics tree={recipient} t={t} />
        </div>
        <div key={preview}>
          <small>
            {same
              ? t('Без изменений', 'No change')
              : t('Прививка', 'Graft') + ' ' + (count + 1) + '/' + GRAFT_LIMIT}
          </small>
          <Genes tree={result} t={t} />
          <Characteristics tree={result} t={t} />
        </div>
      </div>
    </div>
  )
}

function Compose({ me, player, run, earn, busy, t, sent }) {
  const [paid, setPaid] = useState(false)
  const [price, setPrice] = useState('50')
  const blocked = graftStatus(player, me)
  if (blocked) return <Limitation reason={blocked} t={t} />
  const valid = !paid || (/^\d{1,4}$/.test(price) && Number(price) > 0)
  async function submit(e) {
    e.preventDefault()
    if (
      !busy &&
      me.syringes > 0 &&
      me.offers.length < 30 &&
      valid &&
      (await run(
        {
          type: 'offer',
          target: player.id,
          price: paid ? Number(price) : 0,
          preview: graftPreview(player, me),
        },
        t('Предложение отправлено', 'Offer sent'),
      ))
    )
      sent()
  }
  return (
    <form className="lab-compose" onSubmit={submit}>
      <div className="lab-cost">
        <button type="button" disabled={busy} aria-pressed={!paid} onClick={() => setPaid(false)}>
          <Art name="gift" />
          {t('Подарить', 'Gift')}
        </button>
        <button type="button" disabled={busy} aria-pressed={paid} onClick={() => setPaid(true)}>
          <Art name="coin" />
          {t('Продать', 'Sell')}
        </button>
        {paid && (
          <input
            className="field"
            aria-label={t('Цена в монетах от 1 до 9999', 'Price in coins from 1 to 9999')}
            aria-invalid={!valid}
            inputMode="numeric"
            readOnly={busy}
            autoComplete="off"
            placeholder="1–9999"
            value={price}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setPrice(e.target.value)}
          />
        )}
      </div>
      {!valid && (
        <small role="status">
          {t('Введите цену от 1 до 9999 монет.', 'Enter a price of 1 to 9999 coins.')}
        </small>
      )}
      {me.offers.length >= 30 ? (
        <small role="status">
          {t(
            'У вас 30 предложений. Завершите одно из них.',
            'You have 30 open offers. Close one before sending another.',
          )}
        </small>
      ) : me.syringes > 0 ? (
        <>
          <small className="lab-address">
            {t('Кому', 'To')} · <bdi>{player.name}</bdi>
          </small>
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
        </>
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
          <Art name="interface/coins" />
          {t('Не хватает на шприц', 'Earn for a syringe')} · {75 - me.coins}{' '}
          <Art name="coin" size={22} />
        </button>
      )}
      {valid && me.offers.length < 30 && (
        <small>
          {t(
            'На ответ есть час. Если сосед откажется или не ответит, шприц вернётся.',
            'They have one hour to reply. You get your syringe back if they decline or don’t reply.',
          )}
        </small>
      )}
    </form>
  )
}

function Decision({ offer, me, player, t, run, busy, clockOffset, withdrawn, earn }) {
  const incoming = offer.to === me.id
  const short = offer.price - me.coins
  const [trait, choose] = useState('all')
  const [confirmed, confirm] = useState(false)
  const last = graftCount(me) + 1 === GRAFT_LIMIT
  const recipient = incoming ? me : player
  const blocked = graftStatus(recipient, offer, trait)
  const names = {
    all: t('Всё', 'All'),
    color: t('Цвет', 'Color'),
    species: t('Вид', 'Species'),
    crown: t('Крона', 'Crown'),
    tips: t('Кончики хвои', 'Needle tips'),
  }
  const available = TRAITS.filter((key) => !graftStatus(recipient, offer, key))
  return (
    <>
      <Experiment own={incoming} recipient={recipient} donor={offer} t={t} trait={trait} />
      <div className="lab-decision">
        {incoming && available.length > 2 && (
          <div className="lab-choices" role="group" aria-label={t('Что привить', 'Traits to graft')}>
            {available.map((key) => (
              <button
                key={key}
                type="button"
                disabled={busy}
                aria-pressed={trait === key}
                onClick={() => {
                  choose(key)
                  confirm(false)
                }}
              >
                {names[key]}
              </button>
            ))}
          </div>
        )}
        {blocked ? (
          <Limitation reason={blocked} t={t} />
        ) : (
          incoming && (
            <small>
              {last
                ? t(
                    'Последняя прививка. Остальные входящие предложения закроются.',
                    'Last graft. Your other incoming offers will close.',
                  )
                : t(
                    available.length > 2
                      ? 'Можно перенять всё или один признак. В обоих случаях уйдёт одна прививка.'
                      : 'Это одна из трёх прививок на ёлку.',
                    available.length > 2
                      ? 'Take all traits or just one. Either choice uses one graft.'
                      : 'This uses one of the tree’s three grafts.',
                  )}
            </small>
          )
        )}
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
            <Timer until={offer.expires} offset={clockOffset} />
          </span>
        </div>
        <div className="soc-actions">
          {incoming && !blocked && short > 0 ? (
            <button className="btn" disabled={busy} onClick={earn}>
              <Art name="interface/coins" />
              {t('Заработать', 'Earn coins')}
            </button>
          ) : (
            incoming &&
            !blocked && (
              <button
                className="btn"
                disabled={busy || short > 0}
                onClick={() => {
                  if (last && !confirmed) return confirm(true)
                  run(
                    { type: 'accept', id: offer.id, trait, preview: graftPreview(me, offer, trait) },
                    t('Гены получены!', 'Genes received!'),
                  )
                }}
              >
                {confirmed
                  ? t('Привить', 'Confirm graft') + (offer.price ? ' · ' + offer.price : '')
                  : offer.price
                    ? t('Купить за ', 'Buy for ') + offer.price
                    : t('Принять', 'Accept')}
              </button>
            )
          )}
          <button
            className="btn soft"
            disabled={busy}
            onClick={async () => {
              if (confirmed) return confirm(false)
              const ok = await run(
                { type: 'decline', id: offer.id },
                incoming
                  ? t('Вы отказались', 'Offer declined')
                  : t('Предложение отменено', 'Offer withdrawn'),
              )
              if (ok && !incoming) withdrawn()
            }}
          >
            {confirmed
              ? t('Назад', 'Back')
              : incoming
                ? t('Отказаться', 'Decline')
                : t('Отозвать предложение', 'Withdraw offer')}
          </button>
        </div>
      </div>
    </>
  )
}

function Picker({ options, choose, find, t, cancel }) {
  const [query, search] = useState('')
  const [limit, setLimit] = useState(20)
  const eligible = useMemo(() => new Set(options.map((row) => row.player.id)), [options])
  const rows = useMemo(() => matches(options, find(query, eligible)), [options, find, query, eligible])
  return (
    <>
      <div
        className="lab-picker"
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            cancel()
          }
        }}
      >
        <Lookup focus {...{ query, search, t }} />
        <div className="soc-list" key={query}>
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
            <button
              className="btn soft"
              onClick={(event) => {
                const list = event.currentTarget.parentElement
                setLimit((n) => n + 20)
                requestAnimationFrame(() => list.querySelectorAll('.soc-person')[limit]?.focus())
              }}
            >
              {t('Показать ещё', 'Show more')}
            </button>
          )}
        </div>
      </div>
    </>
  )
}

function Solo({ me, t, shop }) {
  const [color, setColor] = useState(me.color === 'orange' ? 'violet' : 'orange')
  const donor = {
    species: me.species === 'pine' ? 'spruce' : 'pine',
    color,
    crown: crownFor(me).id === 'oval' ? 'spire' : 'oval',
    tips: { green: 'frost', blue: 'frost', orange: 'amber', violet: 'ruby' }[color],
  }
  if (graftCount(me) >= GRAFT_LIMIT) return <Limitation reason="GRAFT_FULL" t={t} />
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
          {t('За шприцем в магазин', 'Shop for a syringe')} · 75 <Art name="coin" />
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
  clockOffset,
  feedback,
  completed,
  clearNotice,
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
    const blocked = new Set(players.filter((p) => graftStatus(p, me)).map((p) => p.id))
    const compose = players
      .filter((p) => p.id !== me.id && !pending.has(p.id))
      .sort(
        (a, b) =>
          Number(blocked.has(a.id)) - Number(blocked.has(b.id)) ||
          Number(b.online) - Number(a.online) ||
          Number(a.color === me.color || a.secondary === me.color) -
            Number(b.color === me.color || b.secondary === me.color) ||
          Number(a.species === me.species) - Number(b.species === me.species),
      )
      .map((player) => ({ player }))
    return { compose, incoming, outgoing }
  }, [players, people, me.id, me.color, me.species, me.crown, me.seed, me.tips, me.offers])

  const { compose, incoming, outgoing } = groups
  const [selection, select] = useState(() => {
    const mode = readOffer
      ? 'incoming'
      : peer
        ? outgoing.some((o) => o.player.id === peer)
          ? 'outgoing'
          : 'compose'
        : incoming.length
          ? 'incoming'
          : compose.length
            ? 'compose'
            : 'outgoing'
    return tradeSelection(groups, mode, peer || groups[mode][0]?.player.id)
  })
  const [picking, setPicking] = useState(false)
  const recipient = useRef(null)
  const active = selection.mode
  const { options, index, row } = resolveTrade(groups, selection)
  const { player, offer } = row || {}
  useEffect(() => {
    // The full roster arrives after the compact session snapshot.
    if (selection.id && (active === 'compose' || selection.offerId || !offer)) return
    const mode = selection.id
      ? active
      : incoming.length
        ? 'incoming'
        : compose.length
          ? 'compose'
          : 'outgoing'
    const id = selection.id || groups[mode][0]?.player.id
    if (id) select(tradeSelection(groups, mode, id))
  }, [active, selection, groups, offer, compose.length, incoming.length])
  function choose(id, tab = active, keepNotice = false) {
    if (!keepNotice) clearNotice()
    if (picking) recipient.current?.focus()
    select(tradeSelection(groups, tab, id))
    setPicking(false)
  }

  if (!compose.length && !outgoing.length && !incoming.length) return <Solo {...{ me, t, shop }} />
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
            aria-pressed={active === key && !!player}
            onClick={() =>
              choose(
                groups[key].find((o) => o.player.id === selection.id)?.player.id ??
                  groups[key][0].player.id,
                key,
              )
            }
          >
            <Art name={art} />
            {title}
            {key !== 'compose' && ' ' + groups[key].length}
          </button>
        ))}
      </div>
      {!player ? (
        <div className="soc-empty" role="status">
          <Art name="mail" size={44} />
          {completed && completed === selection.offerId
            ? feedback
            : t('Предложение больше не активно.', 'This offer is no longer active.')}
          {options.length > 0 ? (
            <button disabled={busy} className="btn soft" onClick={() => choose(options[0].player.id)}>
              {t('Следующее предложение', 'Next offer')}
            </button>
          ) : (
            compose.length > 0 && (
              <button
                className="btn soft"
                disabled={busy}
                onClick={() => choose(compose[0].player.id, 'compose')}
              >
                {t('Новое предложение', 'New offer')}
              </button>
            )
          )}
        </div>
      ) : (
        <>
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
              <Avatar key={player.id} player={player} t={t} />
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
          {picking && <Picker {...{ options, choose, find, t }} cancel={() => choose(player.id)} />}
          <div className="lab-details" hidden={picking}>
            {!offer && <Experiment recipient={player} donor={me} t={t} />}
            {offer ? (
              <Decision
                key={offer.id + graftPreview(receiving ? me : player, offer)}
                {...{ offer, me, player, t, run, busy, clockOffset, earn }}
                withdrawn={() => choose(player.id, 'compose', true)}
              />
            ) : (
              <Compose
                key={player.id}
                {...{ me, run, busy, earn, t }}
                player={player}
                sent={() => (peer === player.id ? back(true) : choose(player.id, 'outgoing', true))}
              />
            )}
            <button className="soc-link" disabled={busy} onClick={() => visit(player.id)}>
              <Art name="fir-icon" />
              {t('Посмотреть ёлку', 'View tree')}
            </button>
            {feedback}
          </div>
        </>
      )}
    </>
  )
}
