import React, { useState, useMemo, useRef, useLayoutEffect } from 'react'
import { Check, ArrowLeft, Move, MinusCircle } from 'lucide-react'
import { art, fallback } from './session'
import { collectionIndex, stacks } from './collection'
import { Wardrobe, Pic, Coins } from './Wardrobe'
export { Coins }

const tiers = {
  common: ['Обычная', 'Common'],
  rare: ['Редкая', 'Rare'],
  epic: ['Эпическая', 'Epic'],
  legendary: ['Легендарная', 'Legendary'],
}
function Rarity({ entry, t }) {
  return (
    <span className={'rarity ' + entry.rarity}>
      {t(...tiers[entry.rarity])}
      {entry.animated && <> · GIF</>}
    </span>
  )
}
export function Toy({ entry, size = 56 }) {
  return (
    <img
      loading="lazy"
      src={entry?.image || art('toy1')}
      draggable={false}
      width={size}
      height={size}
      alt=""
      onError={fallback}
    />
  )
}
function ShelfTabs({ t, tab, set, shop }) {
  return (
    <div className="switch shelves">
      {[
        ...(shop ? [['supplies', 'chest', t('Товары', 'Supplies')]] : []),
        ['toys', 'face', t('Игрушки', 'Ornaments')],
        ['tops', 'bag-star', t('Верхушки', 'Toppers')],
      ].map(([k, pic, label]) => (
        <button key={k} aria-pressed={tab === k} onClick={() => set(k)}>
          <Pic name={pic} />
          {label}
        </button>
      ))}
    </div>
  )
}

function useShelf(ctx) {
  const [filter, show] = useState('all')
  const [query, search] = useState('')
  const [sort, order] = useState('default')
  const index = useMemo(() => collectionIndex(ctx.catalog), [ctx.catalog])
  const owned = useMemo(() => new Set(ctx.me.items.map((i) => i.key)), [ctx.me.items])
  const results = useMemo(() => index(query, filter, owned, sort), [index, query, filter, owned, sort])
  const reset = () => {
    show('all')
    search('')
    order('default')
  }
  return { query, search, filter, show, sort, order, results, owned, reset }
}
function Filters({ t, shelf, shop }) {
  const { filter, show, query, search, sort, order } = shelf
  return (
    <div className="filters">
      <label className="row search-toys">
        <Pic name="find" />
        <input
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          value={query}
          onChange={(e) => search(e.target.value)}
          maxLength={50}
          placeholder={t('Имя игрушки', 'Find an ornament')}
          aria-label={t('Поиск игрушек', 'Search ornaments')}
        />
      </label>
      <select value={filter} onChange={(e) => show(e.target.value)} aria-label={t('Фильтр', 'Filter')}>
        <option value="all">{t('Все', 'All')}</option>
        <option value="channel">WLG</option>
        <option value="gif">GIF</option>
        {shop ? (
          <option value="fresh">{t('Ещё нет', 'Missing')}</option>
        ) : (
          <>
            <option value="free">{t('Свободны', 'In bag')}</option>
            <option value="placed">{t('На ёлке', 'On tree')}</option>
            <option value="copies">{t('Повторы', 'Duplicates')}</option>
          </>
        )}
        <option value="local">{t('Классика', 'Classic')}</option>
      </select>
      <select
        value={sort}
        onChange={(e) => order(e.target.value)}
        aria-label={t('Сортировка', 'Sort by')}
      >
        <option value="default">{t('WLG вверху', 'WLG first')}</option>
        <option value="asc">{t('Дешевле', 'Cheapest')}</option>
        <option value="desc">{t('Дороже', 'Priciest')}</option>
      </select>
    </div>
  )
}
function Empty({ t, reset }) {
  return (
    <div className="stack">
      <small>{t('Таких игрушек нет.', 'No ornaments match.')}</small>
      <button className="textbtn" onClick={reset}>
        {t('Сбросить фильтры', 'Clear filters')}
      </button>
    </div>
  )
}
export function Shop({ ctx, initial }) {
  const { me, t, act, notify, open, reveal } = ctx
  const [tab, set] = useState(initial || 'supplies'),
    [busy, wait] = useState(false)
  const shelf = useShelf(ctx)
  const supplies = [
    {
      key: 'food',
      name: t('Подкормка', 'Plant food'),
      desc: t('Обе ёлки вырастут на 10 см.', 'Both trees grow 10 cm.'),
      price: 25,
    },
    {
      key: 'box',
      name: t('Сюрприз', 'Mystery box'),
      desc: t('Одна случайная игрушка.', 'One random ornament.'),
      price: 60,
    },
    {
      key: 'syringe',
      name: t('Шприц', 'Syringe'),
      desc: t('Передайте гены своей ёлки соседу.', 'Pass your tree’s genes to a neighbor.'),
      price: 75,
    },
  ]
  const visible = shelf.results.filter((e) => !e.hidden)
  async function buy(entry) {
    if (busy) return
    wait(true)
    try {
      const item = await act({ type: 'buy', key: entry.key })
      if (item) reveal(item)
      else notify(entry.name + ' +1')
    } catch {
    } finally {
      wait(false)
    }
  }
  return (
    <div className="stack">
      <div className="spread">
        <Coins value={me.coins} />
        <button className="textbtn" onClick={() => open('games')}>
          <Pic name="play" />
          {t('Заработать монеты', 'Earn coins')}
        </button>
      </div>
      <ShelfTabs {...{ tab, set, t }} shop />
      {tab === 'tops' ? (
        <Wardrobe ctx={ctx} />
      ) : tab === 'supplies' ? (
        <>
          {supplies.map((entry) => (
            <div key={entry.key} className="row product">
              <img alt="" src={art(entry.key)} width="62" />
              <div className="grow">
                <b>{entry.name}</b>
                <small>{entry.desc}</small>
              </div>
              <button
                className="btn price"
                disabled={busy}
                onClick={() => buy(entry)}
                aria-label={t('Купить ', 'Buy ') + entry.name + ' · ' + entry.price}
              >
                <Coins value={entry.price} />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="open-studio shop-dressing"
            onClick={() => open('studio', { shop: true })}
          >
            <span className="sample-faces" aria-hidden="true">
              {['p1', 'p3', 'p9'].map((id) => (
                <img key={id} src={art('profile/' + id)} alt="" />
              ))}
            </span>
            <span>
              <b>{t('Примерочная', 'Dressing room')}</b>
              <small>{t('Аватары, рамки и стиль ника', 'Avatars, frames and name colors')}</small>
            </span>
            <Pic name="profile/f4" />
          </button>
          <details>
            <summary>{t('Что в коробке?', 'What’s in the box?')}</summary>
            <p>
              {t(
                'Шансы в коробке и часовом подарке одинаковые. Обычная игрушка — 60%, редкая — 28%, эпическая — 10%, легендарная — 2%. Если есть смайлики этой редкости, шанс получить один из них — 95%.',
                'Odds are 60% common, 28% rare, 10% epic and 2% legendary. Hourly gifts have the same odds. If emotes exist at that tier, there’s a 95% chance of getting one.',
              )}
            </p>
          </details>
        </>
      ) : (
        <>
          <Filters t={t} shelf={shelf} shop />
          <div className="products">
            {visible.map((e) => (
              <button key={e.key} className="product-card" disabled={busy} onClick={() => buy(e)}>
                {shelf.owned.has(e.key) && (
                  <Check className="placed" size={17} aria-label={t('Уже есть', 'Owned')} />
                )}
                <Toy entry={e} />
                <b>{e.name}</b>
                <Rarity entry={e} t={t} />
                <Coins value={e.price} />
              </button>
            ))}
          </div>
          {!visible.length && <Empty t={t} reset={shelf.reset} />}
        </>
      )}
    </div>
  )
}
export function Inventory({ ctx, initial }) {
  const { t, me, open, act, notify, choose, lookup, shared } = ctx
  const [tab, set] = useState(initial === 'tops' ? 'tops' : 'toys')
  const shelf = useShelf(ctx)
  const grouped = useMemo(() => stacks(me.items), [me.items])
  const slots = useMemo(() => {
    const positions = new Map(shelf.results.map((e, i) => [e.key, i]))
    return grouped
      .filter(
        ({ item: i, count }) =>
          positions.has(i.key) &&
          (shelf.filter !== 'placed' || i.x !== null) &&
          (shelf.filter !== 'free' || i.x === null) &&
          (shelf.filter !== 'copies' || count > 1),
      )
      .sort(
        ({ item: a }, { item: b }) =>
          positions.get(a.key) - positions.get(b.key) || Number(a.x !== null) - Number(b.x !== null),
      )
  }, [grouped, shelf.results, shelf.filter])
  const [id, select] = useState(initial === 'tops' ? null : initial || null),
    [confirm, ask] = useState(false),
    [busy, wait] = useState(false)
  const item = me.items.find((i) => i.id === id),
    entry = lookup(item)
  const detail = useRef(null)
  const keep = useRef(null)
  const grid = useRef(null)
  const previous = useRef(null)
  useLayoutEffect(() => {
    if (item) {
      previous.current = item.id
      const next = confirm ? keep.current : detail.current
      next?.focus({ preventScroll: true })
      next?.scrollIntoView({ block: confirm ? 'nearest' : 'start' })
    } else if (previous.current) {
      const row = Array.from(grid.current?.querySelectorAll('[data-item]') || []).find(
        (el) => el.dataset.item === previous.current,
      )
      const next =
        row ||
        grid.current?.querySelector('button') ||
        grid.current?.closest('.dialog')?.querySelector('.shelves button')
      next?.focus({ preventScroll: true })
      next?.scrollIntoView({ block: 'nearest' })
      previous.current = null
    }
  }, [item?.id, confirm])
  async function change(type) {
    if (busy) return
    wait(true)
    try {
      await act({ type, id })
      if (type === 'share') notify(t('Копия теперь на общей ёлке!', 'Added a copy to the shared tree!'))
      if (type === 'sell') notify('+' + Math.floor(entry.price / 2) + ' ' + t('монет', 'coins'))
      if (type === 'remove') notify(t('Игрушка в рюкзаке', 'Back in your bag'))
      ask(false)
      select(null)
    } catch {
    } finally {
      wait(false)
    }
  }
  return item ? (
    <div className="stack">
      <button
        ref={detail}
        className="textbtn"
        disabled={busy}
        onClick={() => {
          select(null)
          ask(false)
        }}
      >
        <ArrowLeft size={17} />
        {t('Все игрушки', 'All ornaments')}
      </button>
      <div className="reward">
        <Toy entry={entry} size={104} />
        <h3>{entry.name}</h3>
        <Rarity entry={entry} t={t} />
      </div>
      {confirm ? (
        <>
          <p>
            {item.x !== null
              ? t('Снять с ёлки и продать?', 'Take this off your tree and sell it?')
              : t('Продать одну игрушку?', 'Sell one ornament?')}
          </p>
          <div className="sale-choice">
            <button ref={keep} disabled={busy} className="btn soft grow" onClick={() => ask(false)}>
              {t('Оставить', 'Keep')}
            </button>
            <button className="btn danger grow" disabled={busy} onClick={() => change('sell')}>
              {t('Продать', 'Sell')} <Coins value={Math.floor(entry.price / 2)} />
            </button>
          </div>
        </>
      ) : (
        <>
          {!shared && (
            <button className="btn" disabled={busy} onClick={() => choose(item)}>
              {item.x === null ? (
                <>
                  <Pic name="my-tree" />
                  {t('Повесить на ёлку', 'Hang on tree')}
                </>
              ) : (
                <>
                  <Move size={18} />
                  {t('Перевесить', 'Move')}
                </>
              )}
            </button>
          )}
          {item.x !== null && (
            <button className="btn soft" disabled={busy} onClick={() => change('remove')}>
              <MinusCircle size={18} />
              {t('Снять', 'Take down')}
            </button>
          )}
          <button
            className={shared ? 'btn' : 'btn soft'}
            disabled={busy || item.shared}
            onClick={() => change('share')}
          >
            {item.shared ? (
              <>
                <Check size={18} />
                {t('Уже на общей ёлке', 'Already shared')}
              </>
            ) : (
              <>
                <Pic name="forest" />
                {t('Копия для общей ёлки', 'Copy to shared tree')}
              </>
            )}
          </button>
          {shared && <small>{t('Оригинал останется у вас.', 'You keep the original.')}</small>}
          <button className="textbtn center" disabled={busy} onClick={() => ask(true)}>
            {t('Продать за', 'Sell for')} <Coins value={Math.floor(entry.price / 2)} />
          </button>
        </>
      )}
    </div>
  ) : (
    <div className="stack">
      <div className="spread">
        <span className="row stock">
          <Coins value={me.coins} />
          <img alt={t('Подкормка', 'Food')} src={art('food')} />
          {me.food}
          <img alt={t('Шприцы', 'Syringes')} src={art('syringe')} />
          {me.syringes}
        </span>
        <button className="textbtn" onClick={() => open('shop')}>
          <Pic name="shop" />
          {t('Магазин', 'Shop')}
        </button>
      </div>
      <ShelfTabs {...{ tab, set, t }} />
      {tab === 'tops' ? (
        <Wardrobe ctx={ctx} />
      ) : (
        <>
          {me.items.length > 0 && (
            <small>
              {shared
                ? t(
                    'Выберите игрушку, чтобы добавить копию на общую ёлку.',
                    'Pick an ornament to copy to the shared tree.',
                  )
                : t('Выберите игрушку, затем коснитесь ветки.', 'Pick an ornament, then tap a branch.')}
            </small>
          )}
          {(me.items.length > 6 || shelf.query || shelf.filter !== 'all') && (
            <Filters t={t} shelf={shelf} />
          )}
          <div className="products" ref={grid}>
            {slots.map(({ item: i, count }) => {
              const e = lookup(i)
              return (
                <button
                  key={i.id}
                  data-item={i.id}
                  className="product-card"
                  onClick={() => {
                    ask(false)
                    select(i.id)
                  }}
                >
                  {count > 1 && <span className="copies">×{count}</span>}
                  {i.x !== null && (
                    <img alt={t('На ёлке', 'On tree')} className="placed" src={art('my-tree')} />
                  )}
                  {i.shared && (
                    <img alt={t('Есть копия', 'Shared')} className="copied" src={art('forest')} />
                  )}
                  <Toy entry={e} />
                  <b>{e.name}</b>
                  <Rarity entry={e} t={t} />
                </button>
              )
            })}
          </div>
          {!slots.length &&
            (me.items.length ? (
              <Empty t={t} reset={shelf.reset} />
            ) : (
              <p>
                {t(
                  'Пока пусто. Загляните за часовым подарком!',
                  'Nothing here yet. Check your hourly gift!',
                )}
              </p>
            ))}
          <div className="spread">
            <small>
              {t('В коллекции', 'Collected')} · {shelf.owned.size} /{' '}
              {ctx.catalog.filter((e) => !e.hidden || shelf.owned.has(e.key)).length}
            </small>
            <button className="textbtn" onClick={() => open('games')}>
              <Pic name="play" />
              {t('Заработать', 'Earn coins')}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
export function Prize({ ctx, item }) {
  const { t, lookup, choose, open, shared } = ctx,
    e = lookup(item)
  return (
    <div className="stack prize-body">
      <div className="reward prize">
        <Toy entry={e} size={124} />
        <h3>{e.name}</h3>
        <Rarity entry={e} t={t} />
      </div>
      <button className="btn" onClick={() => (shared ? open('bag', item.id) : choose(item))}>
        {shared ? t('К общей ёлке', 'To the shared tree') : t('Повесить на ёлку', 'Hang on tree')}
      </button>
      <button className="btn soft" onClick={() => open(null)}>
        {t('Оставить в рюкзаке', 'Keep in bag')}
      </button>
    </div>
  )
}
