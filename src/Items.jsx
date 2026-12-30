import React, { useState, useCallback, useMemo, useRef, useLayoutEffect } from 'react'
import { Check, ArrowLeft, Move, MinusCircle } from 'lucide-react'
import { figureImage } from './tree/figureAssets.js'
import { cabinetFigures, figureName } from './tree/figureSeats.js'
import { figureIds, gnomeIds, gnomeColor } from '../shared/figurines.mjs'
import { TinselCollection } from './tree/TinselCollection'
import { BAG_CAPACITY } from '../shared/limits.mjs'
import { treeLimit, treeSpace } from '../shared/ornaments.mjs'
import { PAINT_PRICE } from '../shared/paint.mjs'
import { PaintOffer } from './paint/PaintOffer'
import { HOURLY_COINS } from '../shared/draw.mjs'
import { art, fallback, meter } from './session'
import {
  bagCatalog,
  collectionIndex,
  isEmote,
  inventoryIndex,
  previewReady,
  rarityName,
  slotKey,
} from './collection'
import { Bauble, lookLabel, toyTitle } from './tree/Bauble'
import { defaultLook } from '../shared/baubles.mjs'
import { OrnamentEditor, StyleButton } from './tree/OrnamentChoices'
import { PaintPreview } from './social/PaintPreview'
import { Painting } from './tree/PaintPreview'
import { Wardrobe, Pic, Coins, EarnIcon } from './Wardrobe'
import { FlipIcon } from './FlipIcon'
import { Draw, ShopRewards } from './ShopRewards'
import { BoxOpening } from './BoxOpening'
import BagTip from './guide/BagTip'
import { deferred } from './deferred'
import './collection.css'
import './collection-motion.css'
import './shelves.css'
import './bag-genes.css'
export { Coins }

const GeneBag = deferred(() => import('./social/GeneBag'))

function Rarity({ entry, t }) {
  return (
    <span className={'rarity ' + entry.rarity}>
      {rarityName(entry, t)}
      {entry.animated && <> · GIF</>}
    </span>
  )
}
export function Toy({ entry, size = 56, eager = false }) {
  return (
    <img
      loading={eager ? 'eager' : 'lazy'}
      src={entry?.image || art('toy1')}
      draggable={false}
      width={size}
      height={size}
      alt=""
      onError={fallback}
    />
  )
}
function OwnedToy({ item, entry, t }) {
  const { shape, finish } = defaultLook(item)
  const label = lookLabel(item, t)
  if (!label && !entry.painted && !isEmote(entry)) return <Toy entry={entry} />
  return (
    <span className="bag-frame">
      {entry.painted ? (
        <PaintPreview entry={entry} shape={shape} finish={finish} t={t} lazy />
      ) : (
        <Bauble entry={entry} shape={shape} finish={finish} lazy />
      )}
      {label && <span className="sr-only">{label}</span>}
    </span>
  )
}
function PrizeStars({ rarity }) {
  const special = rarity === 'epic' || rarity === 'legendary'
  return (
    <span className="unwrap" aria-hidden="true">
      <img className="star-left" alt="" src={art('top-gold')} />
      <img className="star-right" alt="" src={art('top-gold')} />
      {special && (
        <>
          <img className="star-high" alt="" src={art('top-gold')} />
          <img className="star-low" alt="" src={art('top-gold')} />
        </>
      )}
    </span>
  )
}

function Reward({ item, entry, t, prize = false, cover, children, editing, onPreview, ctx }) {
  const { shape, finish } = defaultLook(item)
  const label = !editing && lookLabel(item, t)
  return (
    <div className={prize ? 'reward prize' : 'reward'} data-tier={entry.rarity} data-cover={cover}>
      {entry.painted || !prize ? (
        <Painting
          key={item.id}
          item={item}
          editing={editing}
          entry={entry}
          shape={shape}
          finish={finish}
          ctx={ctx}
          onPreview={onPreview}
        />
      ) : label || isEmote(entry) ? (
        <Bauble entry={entry} shape={shape} finish={finish} />
      ) : (
        <Toy entry={entry} size={prize ? 124 : 104} eager={prize} />
      )}
      {prize && !cover && <PrizeStars rarity={entry.rarity} />}
      <h3>
        {toyTitle(item, entry, t)}
        {label && ' · ' + label}
      </h3>
      <Rarity entry={entry} t={t} />
      {children}
    </div>
  )
}
function ShelfTabs({ t, tab, set, shop, busy, suggestToys, geneCount = 0 }) {
  return (
    <div
      className="switch shelves"
      role="group"
      aria-label={
        shop ? t('Разделы магазина', 'Shop categories') : t('Разделы рюкзака', 'Bag categories')
      }
      onKeyDown={(event) => {
        if (busy || event.altKey || event.metaKey || event.ctrlKey) return
        const buttons = [...event.currentTarget.children]
        const index = buttons.indexOf(event.target)
        if (index < 0) return
        const next = {
          ArrowRight: (index + 1) % buttons.length,
          ArrowLeft: (index + buttons.length - 1) % buttons.length,
          Home: 0,
          End: buttons.length - 1,
        }[event.key]
        if (!Number.isInteger(next)) return
        event.preventDefault()
        buttons[next].focus()
        set(buttons[next].dataset.shelf)
      }}
    >
      {[
        ...(shop ? [['supplies', 'chest', t('Товары', 'Supplies')]] : []),
        ['toys', 'face', t('Игрушки', 'Ornaments')],
        ['tops', 'bag-star', t('Верхушки', 'Toppers')],
        ['tinsel', 'ribbon', t('Мишура', 'Tinsel')],
        ...(!shop
          ? [
              ['figurines', 'lamb', t('Фигурки', 'Figurines')],
              ['genes', 'lab', t('Гены', 'Genes')],
            ]
          : []),
      ].map(([k, pic, label]) => (
        <button
          key={k}
          type="button"
          data-shelf={k}
          data-duck-suggest={suggestToys && k === 'toys' ? '' : undefined}
          disabled={busy}
          aria-pressed={tab === k}
          aria-description={
            k === 'genes' ? t('Заполненные шприцы', 'Filled syringes') + ' · ' + geneCount : undefined
          }
          onClick={() => set(k)}
        >
          {k === 'figurines' ? (
            <img src={figureImage(pic)} alt="" draggable={false} />
          ) : k === 'tinsel' ? (
            <img src={art(pic)} alt="" />
          ) : (
            <Pic name={pic} />
          )}
          <span className="shelf-label">{label}</span>
          {k === 'genes' && (
            <b className="bag-gene-count" data-filled={geneCount > 0 || undefined} aria-hidden="true">
              {geneCount}
            </b>
          )}
        </button>
      ))}
    </div>
  )
}

function useShelf(ctx, active, initial) {
  const [filter, show] = useState(initial?.filter || 'all')
  const [query, search] = useState(initial?.query || '')
  const [sort, order] = useState(initial?.sort || 'default')
  const index = useMemo(() => active && collectionIndex(ctx.catalog), [active, ctx.catalog])
  const owned = useMemo(() => active && new Set(ctx.me.items.map((i) => i.key)), [active, ctx.me.items])
  const results = useMemo(
    () => (index ? index(query, filter, owned, sort) : []),
    [index, query, filter, owned, sort],
  )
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
        <Pic key={filter + sort} name="find" />
        <input
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          value={query}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(event) => {
            if (event.isComposing || event.nativeEvent.isComposing) return
            if (event.key === 'Escape' && query) {
              event.preventDefault()
              search('')
            } else if (event.key === 'Enter') {
              event.preventDefault()
              event.currentTarget
                .closest('.collection')
                ?.querySelector('.products button:enabled')
                ?.focus()
            }
          }}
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
            <option value="painted">{t('Рисунки', 'Painted')}</option>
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
function Empty({ t, reset, guide, paint }) {
  return (
    <div className="stack">
      {!guide && (
        <small role="status">
          {paint
            ? t('Здесь появятся игрушки с рисунками.', 'Your painted ornaments will appear here.')
            : t('Таких игрушек нет.', 'No ornaments match.')}
        </small>
      )}
      {paint && (
        <button className="btn soft" onClick={paint}>
          {t('Нарисовать игрушку', 'Paint an ornament')}
        </button>
      )}
      <button
        className="textbtn"
        data-duck-suggest={guide ? '' : undefined}
        onClick={(event) => {
          const input = event.currentTarget.closest('.collection')?.querySelector('input[type="search"]')
          reset()
          input?.focus()
        }}
      >
        {t('Сбросить фильтры', 'Clear filters')}
      </button>
    </div>
  )
}
const ShopCard = React.memo(function ShopCard({ e, owned, short, disabled, t, purchase }) {
  return (
    <button
      className="product-card"
      data-buy={e.key}
      data-short={short || undefined}
      aria-description={owned ? t('Уже есть', 'Owned') : undefined}
      disabled={disabled}
      onClick={() => purchase.current(e)}
    >
      <span className="sr-only">{t('Купить', 'Buy')}</span>
      {owned && <Check className="placed" size={17} aria-hidden="true" />}
      {isEmote(e) ? <OwnedToy item={e} entry={e} t={t} /> : <Toy entry={e} />}
      <b>{e.name}</b>
      <Rarity entry={e} t={t} />
      <Coins value={e.price} />
    </button>
  )
})
const ShopCards = React.memo(function ShopCards({ entries, owned, coins, disabled, t, purchase }) {
  return entries.map((e) => (
    <ShopCard
      key={e.key}
      e={e}
      owned={owned.has(e.key)}
      short={e.price > coins}
      disabled={disabled}
      t={t}
      purchase={purchase}
    />
  ))
})

const BagCard = React.memo(function BagCard({ item: i, count, entry: e, t, inspect, suggested }) {
  return (
    <button
      data-item={i.id}
      data-painted={e.painted || undefined}
      data-duck-suggest={suggested ? '' : undefined}
      className="product-card"
      onClick={(event) => inspect(i.id, event.currentTarget)}
    >
      {count > 1 && <span className="copies">×{count}</span>}
      {i.x !== null && <img alt={t('На ёлке', 'On tree')} className="placed" src={art('my-tree')} />}
      {i.shared && <img alt={t('Копия отправлена', 'Shared')} className="copied" src={art('forest')} />}
      <OwnedToy item={i} entry={e} t={t} />
      <b>{toyTitle(i, e, t)}</b>
      <Rarity entry={e} t={t} />
    </button>
  )
})
const BagCards = React.memo(function BagCards({ slots, lookup, t, inspect, suggestion }) {
  return slots.map(({ item, count }) => (
    <BagCard
      key={item.id}
      item={item}
      count={count}
      entry={lookup(item)}
      t={t}
      inspect={inspect}
      suggested={suggestion === item}
    />
  ))
})

export function Shop({ ctx, initial }) {
  const { me, t, act, notify, open, reveal } = ctx
  const [tab, set] = useState(initial?.tab || (typeof initial === 'string' ? initial : 'supplies')),
    [busy, wait] = useState(false)
  const shelf = useShelf(ctx, tab === 'toys', initial)
  const panel = useRef(null)
  const returnToTicket = useRef(false)
  const [delivery, delivered] = useState(null)
  const full = me.items.length >= BAG_CAPACITY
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
  const visible = useMemo(() => shelf.results.filter((e) => !e.hidden), [shelf.results])
  // Keep the latest balance and return position without rebinding every card.
  const purchase = useRef(null)
  useLayoutEffect(() => {
    purchase.current = buy
  })
  async function buy(entry) {
    if (busy) return
    if (me.coins < entry.price) {
      const missing = entry.price - me.coins
      if (me.coinsAt <= Date.now() + ctx.clockOffset) {
        const claim = panel.current.querySelector('[data-hourly-coins]')
        claim?.focus({ preventScroll: true })
        claim?.scrollIntoView({ block: 'nearest' })
        notify(
          t(
            `Не хватает монет. В «Товарах» можно забрать ${HOURLY_COINS} бесплатно.`,
            `Short on coins? Claim ${HOURLY_COINS} for free in Supplies.`,
          ),
        )
        return
      }
      notify(
        t(
          `Не хватает монет. Доберите ${missing} в мини-играх.`,
          `Earn ${missing} more coins in mini-games.`,
        ),
      )
      return
    }
    if (entry.key === 'box') ctx.prepareGift?.()
    wait(true)
    try {
      const item = await act({ type: 'buy', key: entry.key })
      if (!panel.current) return
      if (item)
        reveal({
          ...item,
          shop: {
            tab,
            key: entry.key,
            query: shelf.query,
            filter: shelf.filter,
            sort: shelf.sort,
            scroll: panel.current.closest('.dialog')?.scrollTop,
          },
        })
      else {
        delivered({ key: entry.key, balance: me.coins })
        notify(entry.name + ' +1')
      }
    } catch {
    } finally {
      wait(false)
    }
  }
  useLayoutEffect(() => {
    const dialog = panel.current?.closest('.dialog')
    if (!dialog || (!initial?.key && !initial?.previewed && !initial?.painting)) return
    dialog.scrollTop = initial.scroll || 0
    // Wait until the modal has set its own initial focus.
    const frame = requestAnimationFrame(() => {
      if (document.activeElement !== dialog) return
      if (initial.painting) {
        const studio = dialog.querySelector('[data-paint-open]')
        studio?.focus({ preventScroll: true })
        studio?.scrollIntoView({ block: 'nearest' })
        return
      }
      if (initial.previewed) {
        const selected = dialog.querySelector('[data-tinsel-choice][aria-pressed="true"]')
        selected?.scrollIntoView({ block: 'center' })
        dialog.querySelector('[data-trim-try]')?.focus({ preventScroll: true })
        return
      }
      const previous = [...dialog.querySelectorAll('[data-buy]:enabled')].find(
        (button) => button.dataset.buy === initial.key,
      )
      if ((initial.fromGenes || initial.fromAuction) && previous) {
        // A held Enter must not buy a syringe as the dialog opens.
        dialog.querySelector('[data-back-to-genes]')?.focus({ preventScroll: true })
        previous.closest('.product').scrollIntoView({ block: 'center' })
        return
      }
      const target = previous || dialog.querySelector('input[type="search"]')
      target?.focus({ preventScroll: true })
      target?.scrollIntoView({ block: 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [initial])
  useLayoutEffect(() => {
    if (tab !== 'supplies' || !returnToTicket.current) return
    returnToTicket.current = false
    panel.current.closest('.dialog').scrollTop = 0
    const trigger = panel.current.querySelector('[data-open-draw]')
    trigger.focus({ preventScroll: true })
    trigger.scrollIntoView({ block: 'nearest' })
  }, [tab])
  const backToShop = useCallback(() => {
    returnToTicket.current = true
    set('supplies')
  }, [])
  if (tab === 'draw') return <Draw key={me.id} ctx={ctx} back={backToShop} />
  return (
    <div
      className="stack collection"
      ref={panel}
      data-supplies={tab === 'supplies' || undefined}
      onKeyDown={(e) => {
        if (e.repeat && (e.key === 'Enter' || e.key === ' ') && e.target.closest('button'))
          e.preventDefault()
      }}
    >
      <div className="spread">
        <Coins value={me.coins} />
        <button className="textbtn" onClick={() => open('games')}>
          <EarnIcon />
          {t('Заработать монеты', 'Earn coins')}
        </button>
      </div>
      <ShelfTabs
        {...{ tab, t, busy }}
        set={(next) => {
          delivered(null)
          set(next)
        }}
        shop
      />
      {tab === 'supplies' && (
        <ShopRewards
          ctx={ctx}
          busy={busy}
          enter={() => {
            delivered(null)
            set('draw')
          }}
        />
      )}
      {(tab === 'supplies' || tab === 'toys') && (
        <PaintOffer
          owner={me.id}
          t={t}
          price={PAINT_PRICE}
          compact={tab === 'toys'}
          disabled={busy}
          enter={() =>
            open('paint', {
              tab,
              painting: true,
              query: shelf.query,
              filter: shelf.filter,
              sort: shelf.sort,
              scroll: panel.current?.closest('.dialog')?.scrollTop,
            })
          }
        />
      )}
      {full && tab !== 'tops' && tab !== 'tinsel' && (
        <button className="textbtn" onClick={() => open('bag')}>
          <Pic name="bag" />
          {t('Рюкзак полон. Освободить место', 'Bag full. Make room')}
        </button>
      )}
      {tab === 'tinsel' ? (
        <TinselCollection shop ctx={ctx} initial={initial?.tinselKey} busy={busy} wait={wait} />
      ) : tab === 'tops' ? (
        <Wardrobe ctx={ctx} initial={initial?.topper} />
      ) : tab === 'supplies' ? (
        <>
          {supplies.map((entry) => (
            <div key={entry.key} className="row product">
              <FlipIcon name={entry.key} src={art(entry.key)} width="62" />
              {delivery?.key === entry.key && (
                <span key={delivery.balance} aria-hidden="true" className="delivery">
                  +1
                </span>
              )}
              <div className="grow">
                <b>{entry.name}</b>
                <small>{entry.desc}</small>
              </div>
              <button
                className="btn price"
                disabled={full && entry.key === 'box'}
                aria-disabled={busy}
                data-buy={entry.key}
                data-short={entry.price > me.coins || undefined}
                onClick={(event) => event.detail <= 1 && buy(entry)}
                aria-label={t('Купить ', 'Buy ') + entry.name + ' · ' + entry.price}
              >
                <Coins value={entry.price} />
              </button>
            </div>
          ))}
          {(initial?.fromGenes || initial?.fromAuction || delivery?.key === 'syringe') && (
            <button
              type="button"
              className="textbtn center"
              data-back-to-genes
              disabled={busy}
              onClick={() =>
                initial?.fromAuction
                  ? open('social', 'auction')
                  : open('bag', initial?.fromGenes || 'genes')
              }
            >
              <Pic name={initial?.fromAuction ? 'trade' : 'bag'} />
              {initial?.fromAuction
                ? t('К аукциону', 'Back to auction')
                : t('Гены в рюкзаке', 'Genes in bag')}
            </button>
          )}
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
            <FlipIcon className="ui-icon" name="frame" src={art('profile/f4')} />
          </button>
        </>
      ) : (
        <>
          <Filters t={t} shelf={shelf} shop />
          <div className="products">
            <ShopCards
              entries={visible}
              owned={shelf.owned}
              coins={me.coins}
              disabled={busy || full}
              t={t}
              purchase={purchase}
            />
          </div>
          {!visible.length && <Empty t={t} reset={shelf.reset} />}
        </>
      )}
    </div>
  )
}
function fullTreeHint({ count, next, limit }, shared, t) {
  // Old saves can exceed several stages' limits. Only promise a spot when
  // there is room for one more item, even if the tree grew several times.
  while (next && treeLimit(next) <= count) next = treeSpace({ height: next, items: [] }).next
  const unlock = next && meter(next, t).replace(' ', ' ')
  if (shared) {
    return unlock
      ? t(
          `Общая ёлка заполнена. Вырастите её до ${unlock}.`,
          `The shared tree is full. Feed it to reach ${unlock}.`,
        )
      : t(
          'На общей ёлке заняты все места. Игрушка останется у вас.',
          'The shared tree is full. You keep the ornament.',
        )
  }
  if (count > limit)
    return t(
      'Лимит на вашей ёлке превышен. Снимите часть игрушек.',
      'Your tree is over its limit. Take down some ornaments.',
    )
  if (unlock)
    return t(
      `Нет мест. Снимите игрушку или вырастите ёлку до ${unlock}.`,
      `Your tree is full. Remove an ornament or grow the tree to ${unlock}.`,
    )
  return t(
    'На вашей ёлке нет мест. Снимите одну из игрушек.',
    'Your tree is full. Take down an ornament to make room.',
  )
}

function TreeAction({ t, space, shared, moving, soft, busy, onClick, children, suggested }) {
  const { count, limit, full } = space
  const hint = full && !moving ? fullTreeHint(space, shared, t) : null
  return (
    <div className="tree-action" data-full={hint ? true : undefined}>
      <button
        className={soft ? 'btn soft' : 'btn'}
        data-duck-suggest={suggested && !hint ? '' : undefined}
        disabled={busy || !!hint}
        aria-description={
          hint || t(`Занято мест · ${count} из ${limit}`, `${count} of ${limit} spots used`)
        }
        onClick={onClick}
      >
        {children}
        <span className="branch-count" aria-hidden="true">
          {count} / {limit}
        </span>
      </button>
      {hint && <small role="status">{hint}</small>}
    </div>
  )
}

function BagFigures({ me, t, busy, showFigure, returnCard, previous }) {
  const placed = me.figurines ?? []
  const gnomes = gnomeIds.filter((id) => placed.includes(id))
  const paints = gnomes.length
    ? gnomes.slice(0, 3).map((id) => gnomeColor(id, me.gnomeColors))
    : ['red', 'pine', 'blue']
  return (
    <section className="bag-collection" aria-label={t('Фигурки', 'Figurines')}>
      <div className="bag-figure-heading">
        <span>{t('Под моей ёлкой', 'Under my tree')}</span>
        <b>
          {placed.length} / {figureIds.length}
        </b>
      </div>
      <div className="bag-figures">
        {cabinetFigures.map((item) => {
          const group = item.id === 'gnome'
          const id = group ? (gnomes[0] ?? item.id) : item.id
          const label = group ? t('Гномики', 'Gnomes') : figureName(item, t)
          const count = group ? gnomes.length : Number(placed.includes(id))
          return (
            <button
              type="button"
              key={item.id}
              data-bag-figure={item.id}
              ref={previous === item.id ? returnCard : null}
              data-on-snow={count > 0 || undefined}
              aria-label={
                label +
                (count ? t(', под моей ёлкой', ', under my tree') + (group ? ' · ' + count : '') : '')
              }
              disabled={busy}
              onClick={(event) => showFigure(item.id, id, event.currentTarget)}
            >
              <span className="bag-sculpture" aria-hidden="true">
                {(group ? paints : [undefined]).map((color, index) => (
                  <img key={index} src={figureImage(id, color)} alt="" draggable={false} />
                ))}
              </span>
              <b>{label}</b>
              {group ? (
                <span className="bag-placed" aria-hidden="true">
                  {count}/{gnomeIds.length}
                </span>
              ) : (
                count > 0 && <Check size={19} className="bag-placed" aria-hidden="true" />
              )}
            </button>
          )
        })}
      </div>
    </section>
  )
}

export function Inventory({ ctx, initial }) {
  const { t, me, open, act, notify, choose, lookup, shared } = ctx
  const ownSpace = treeSpace(me)
  const worldSpace = treeSpace(ctx.world)
  const current = shared ? worldSpace : ownSpace
  const section = initial?.tab ?? initial
  const [tab, set] = useState(
    ['tops', 'tinsel', 'figurines', 'genes'].includes(section) ? section : 'toys',
  )
  const [id, select] = useState(tab === 'toys' && typeof initial === 'string' ? initial : null),
    [confirm, ask] = useState(false),
    [busy, wait] = useState(false)
  const item = id == null ? null : me.items.find((i) => i.id === id),
    entry = item && lookup(item)
  const [design, draft] = useState(null)
  const editor = useRef(null)
  const styleButton = useRef(null)
  const editing = !!(item && design && design.id === item.id)
  const original = defaultLook(item)
  const dirty = editing && (design.shape !== original.shape || design.finish !== original.finish)
  const [previewed, markPreview] = useState(null)
  const ready = previewReady(entry, previewed)
  const sale = item ? Math.floor(entry.price / 2) : 0
  const browsing = !item && tab === 'toys'
  const genes = tab === 'genes'
  const [vialId, selectVial] = useState(initial?.vialId)
  const paid = genes && !vialId && initial?.alertKind === 'auctionSold'
  const returned = genes && !vialId && initial?.alertKind === 'auctionReturned'
  const supply = useRef(null)
  useLayoutEffect(() => {
    if (returned) supply.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  }, [returned])
  const catalog = useMemo(
    () => (browsing ? bagCatalog(ctx.catalog, me.items, lookup) : ctx.catalog),
    [browsing, ctx.catalog, me.items, lookup],
  )
  const shelf = useShelf({ catalog, me }, browsing, initial)
  const index = useMemo(() => browsing && inventoryIndex(me.items), [browsing, me.items])
  const slots = useMemo(
    () => (index ? index(shelf.results, shelf.filter) : []),
    [index, shelf.results, shelf.filter],
  )
  const guide = !shared && !confirm && ctx.decorateGuide
  const canPaint =
    !guide && shelf.filter === 'painted' && !shelf.query.trim() && me.items.length < BAG_CAPACITY
  // Match a real, visible stack. A full tree can still be rearranged.
  const suggestion =
    guide && browsing
      ? (slots.find(({ item }) => (item.x !== null) === ownSpace.full)?.item ?? slots[0]?.item)
      : null
  const blocked = ownSpace.full && item?.x === null
  const filteredFull = ownSpace.full && suggestion?.x === null
  const detail = useRef(null)
  const keep = useRef(null)
  const grid = useRef(null)
  const returnCard = useRef(null)
  useLayoutEffect(() => {
    const card = returnCard.current
    if (!card || !initial?.fromFigures) return
    // Modal takes focus on mount. Restore the exact card after its focus
    // trap, including when rotation has changed the number of columns.
    queueMicrotask(() => {
      if (!card.isConnected) return
      const dialog = card.closest('.dialog')
      if (dialog) dialog.scrollTop = initial.scrollTop ?? 0
      card.focus({ preventScroll: true })
      card.scrollIntoView({ block: 'nearest' })
    })
  }, [initial])

  function showFigure(type, id, card) {
    const { query, filter, sort } = shelf
    open('figurines', {
      id,
      bag: {
        tab,
        query,
        filter,
        sort,
        tinselKey: initial?.tinselKey,
        paint: initial?.paint,
        scrollTop: card.closest('.dialog')?.scrollTop ?? 0,
        fromFigures: type,
      },
    })
  }
  const previous = useRef(null)
  const rowIndex = useRef(0)
  const [sold, markSold] = useState(false)
  const inspect = useCallback((id, card) => {
    markSold(false)
    draft(null)
    // Resolve the fallback position only on selection so reordering can reuse each card.
    rowIndex.current = Array.prototype.indexOf.call(grid.current.children, card)
    ask(false)
    select(id)
  }, [])
  const sell = useRef(null)
  const restoreAction = useRef(null)
  useLayoutEffect(() => {
    if (item) {
      previous.current = item
      const next = editing
        ? editor.current?.querySelector('.style-forms [aria-pressed=true]')
        : confirm
          ? keep.current
          : (restoreAction.current?.current ?? detail.current)
      restoreAction.current = null
      next?.focus({ preventScroll: true })
      if (next && next === detail.current) next.closest('.dialog')?.scrollTo(0, 0)
      else next?.scrollIntoView({ block: 'nearest' })
    } else if (previous.current) {
      // Selling the first copy promotes a different id, possibly further down the list.
      const rows = Array.from(grid.current?.querySelectorAll('[data-item]') || [])
      const row = rows.find((el) => el.dataset.item === previous.current.id)
      const sameStack = slots.findIndex(({ item }) => slotKey(item) === slotKey(previous.current))
      const next =
        row ||
        rows[sameStack] ||
        grid.current?.children[Math.min(rowIndex.current, grid.current.childElementCount - 1)] ||
        grid.current?.closest('.dialog')?.querySelector('.shelves button')
      next?.focus({ preventScroll: true })
      next?.scrollIntoView({ block: 'nearest' })
      previous.current = null
    }
  }, [item?.id, confirm, editing])
  function stopEditing() {
    restoreAction.current = styleButton
    draft(null)
  }
  useLayoutEffect(() => {
    if (!editing) return
    const back = (event) => {
      event.stopPropagation()
      if (!busy) stopEditing()
    }
    document.addEventListener('wlg:back', back, true)
    return () => document.removeEventListener('wlg:back', back, true)
  }, [editing, busy])
  async function saveStyle() {
    if (!dirty || busy) return
    wait(true)
    try {
      await act({ type: 'style', id, shape: design.shape, finish: design.finish })
      stopEditing()
    } catch {
      // The session reports the error. Keep the chosen look for retry.
    } finally {
      wait(false)
    }
  }
  async function change(type) {
    if (busy) return
    wait(true)
    try {
      await act({ type, id })
      if (type === 'share') notify(t('Копия теперь на общей ёлке!', 'Added a copy to the shared tree!'))
      if (type === 'sell') {
        markSold(true)
        const unit = { one: 'монета', few: 'монеты', many: 'монет' }[
          new Intl.PluralRules('ru').select(sale)
        ]
        notify('+' + sale + ' ' + t(unit, 'coins'))
      }
      if (type === 'remove') notify(t('Игрушка в рюкзаке', 'Back in your bag'))
      ask(false)
      select((current) => (current === id ? null : current))
    } catch {
    } finally {
      wait(false)
    }
  }
  return item ? (
    <div
      className="stack item-detail"
      ref={editor}
      data-editing={editing || undefined}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && editing) {
          event.preventDefault()
          if (!busy) stopEditing()
        } else if (event.key === 'Escape' && confirm && !busy) {
          event.preventDefault()
          restoreAction.current = sell
          ask(false)
        }
      }}
    >
      <button
        ref={detail}
        className="textbtn"
        data-duck-suggest={guide && blocked ? '' : undefined}
        disabled={busy}
        onClick={() => {
          if (editing) return stopEditing()
          select(null)
          ask(false)
        }}
      >
        <ArrowLeft size={17} />
        {editing ? t('К игрушке', 'Back to ornament') : t('Все игрушки', 'All ornaments')}
      </button>
      <Reward
        item={editing ? { ...item, ...design } : item}
        entry={entry}
        t={t}
        ctx={ctx}
        editing={editing}
        onPreview={markPreview}
      >
        {!guide && !confirm && !editing && (
          <StyleButton
            t={t}
            buttonRef={styleButton}
            busy={busy}
            onClick={() => draft({ id, ...original })}
          />
        )}
      </Reward>
      {entry.painted && !confirm && !editing && (
        <small className="copy-hint">
          {t('Оригинал нельзя украсть.', 'The original can’t be stolen.')}
        </small>
      )}
      {guide && !editing && <BagTip guide={guide} t={t} item={item} full={ownSpace.full} />}
      {editing ? (
        <OrnamentEditor
          entry={entry}
          draft={design}
          change={(patch) => draft((old) => ({ ...old, ...patch }))}
          undo={stopEditing}
          apply={saveStyle}
          busy={busy}
          dirty={dirty}
          shared={item.shared}
          t={t}
        />
      ) : confirm ? (
        <>
          <p>
            {entry.painted
              ? item.x !== null
                ? t('Снять с ёлки и продать оригинал?', 'Take the original off your tree and sell it?')
                : t('Продать оригинал?', 'Sell the original?')
              : item.x !== null
                ? t('Снять с ёлки и продать?', 'Take this off your tree and sell it?')
                : t('Продать одну игрушку?', 'Sell one ornament?')}
            {entry.painted &&
              item.shared &&
              t(' Копия останется на общей ёлке.', ' The copy stays on the shared tree.')}
          </p>
          <div className="sale-choice">
            <button
              ref={keep}
              disabled={busy}
              className="btn soft grow"
              onClick={() => {
                restoreAction.current = sell
                ask(false)
              }}
            >
              {t('Оставить', 'Keep')}
            </button>
            <button className="btn danger grow" disabled={busy || !ready} onClick={() => change('sell')}>
              {t('Продать', 'Sell')} <Coins value={sale} />
            </button>
          </div>
        </>
      ) : (
        <>
          {!shared && (
            <TreeAction
              t={t}
              space={ownSpace}
              suggested={!!guide}
              moving={item.x !== null}
              busy={busy}
              onClick={() => choose(item)}
            >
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
            </TreeAction>
          )}
          {item.x !== null && (
            <button className="btn soft" disabled={busy} onClick={() => change('remove')}>
              <MinusCircle size={18} />
              {shared ? t('Снять с моей ёлки', 'Take down from my tree') : t('Снять', 'Take down')}
            </button>
          )}
          {item.shared ? (
            <button className="btn soft" disabled>
              <Check size={18} />
              {t('Копия уже отправлена', 'Already shared')}
            </button>
          ) : (
            <TreeAction
              t={t}
              space={worldSpace}
              shared
              soft={!shared}
              busy={busy || !ready}
              onClick={() => change('share')}
            >
              <Pic name="forest" />
              {t('Копия для общей ёлки', 'Copy to shared tree')}
            </TreeAction>
          )}
          {shared && !item.shared && !worldSpace.full && (
            <small className="copy-hint">
              {t(
                'Игра выберет свободную ветку. Оригинал останется у вас.',
                'The game picks a free branch. You keep the original.',
              )}
            </small>
          )}
          <button
            ref={sell}
            className="textbtn center"
            disabled={busy || !ready}
            onClick={() => ask(true)}
          >
            {t('Продать за', 'Sell for')} <Coins value={sale} />
          </button>
        </>
      )}
    </div>
  ) : (
    <div className="stack collection bag-inventory">
      <div className="spread">
        <span
          className="row stock"
          data-sold={sold || paid || undefined}
          data-auction-paid={paid || undefined}
        >
          <Coins value={me.coins} />
          <img alt={t('Подкормка', 'Food')} src={art('food')} />
          {me.food}
          {!genes && (
            <>
              <img alt={t('Пустые шприцы', 'Empty syringes')} src={art('syringe')} />
              {me.syringes}
            </>
          )}
        </span>
        <button
          className="textbtn"
          data-tinsel-shop={tab === 'tinsel' || undefined}
          onClick={() => {
            if (!genes) return open('shop', tab === 'tinsel' ? 'tinsel' : undefined)
            const { query, filter, sort } = shelf
            open('shop', {
              tab: 'supplies',
              key: 'syringe',
              fromGenes: {
                tab,
                vialId,
                query,
                filter,
                sort,
                paint: initial?.paint,
                tinselKey: initial?.tinselKey,
              },
            })
          }}
        >
          <Pic name="shop" />
          {genes ? t('За шприцем', 'Syringe shop') : t('Магазин', 'Shop')}
        </button>
      </div>
      {me.mutagen && (
        <button className="textbtn center" data-lab-bag disabled={busy} onClick={() => open('worldLab')}>
          <img alt="" width={28} height={28} src={art('syringe')} />
          {t('Мутаген для общей ёлки · 1', 'Shared tree mutagen · 1')}
        </button>
      )}
      <ShelfTabs
        {...{ tab, set, t, busy }}
        geneCount={me.geneVials?.length}
        suggestToys={guide && !browsing}
      />
      {guide && !browsing && <BagTip guide={guide} t={t} otherTab />}
      {genes ? (
        <>
          <div className="bag-gene-supply">
            <span ref={supply} data-syringe-return={returned || undefined}>
              <img alt="" width="34" height="34" src={art('syringe')} />
              {t('Пустые шприцы', 'Empty syringes')}
              <b>{me.syringes}</b>
            </span>
            <button type="button" className="btn soft" onClick={() => open('social', 'offers')}>
              <img alt="" width="26" height="26" src={art('mail')} />
              {t('К обмену', 'Gene exchange')}
            </button>
          </div>
          <GeneBag ctx={ctx} initialId={vialId} onPick={selectVial} chooseFirst={!paid && !returned} />
        </>
      ) : tab === 'figurines' ? (
        <BagFigures {...{ me, t, busy, showFigure, returnCard }} previous={initial?.fromFigures} />
      ) : tab === 'tinsel' ? (
        <TinselCollection ctx={ctx} initial={initial?.tinselKey} busy={busy} wait={wait} />
      ) : tab === 'tops' ? (
        <Wardrobe ctx={ctx} />
      ) : (
        <>
          <small className="bag-hint">
            <span>
              {t('Всего', 'Total')}{' '}
              <b>
                {me.items.length} / {BAG_CAPACITY}
              </b>
            </span>
            <span data-full={current.full || undefined}>
              {shared ? t('Общая ёлка', 'Shared tree') : t('Моя ёлка', 'My tree')}{' '}
              <b>
                {current.count} / {current.limit}
              </b>
            </span>
          </small>
          {shared && !current.full && !!me.items.length && (
            <small>
              {t(
                'Выберите игрушку, чтобы добавить копию на общую ёлку.',
                'Pick an ornament to copy to the shared tree.',
              )}
            </small>
          )}
          {current.full && (
            <small className="branch-limit" role="status">
              {fullTreeHint(current, shared, t)}
            </small>
          )}
          {me.items.length > 0 && <Filters t={t} shelf={shelf} />}
          {guide && (
            <BagTip
              guide={guide}
              t={t}
              empty={!me.items.length}
              full={ownSpace.full}
              suggestion={suggestion}
            />
          )}
          {guide && filteredFull && <Empty t={t} reset={shelf.reset} guide />}
          <div className="products" ref={grid}>
            <BagCards
              slots={slots}
              lookup={lookup}
              t={t}
              inspect={inspect}
              suggestion={filteredFull ? null : suggestion}
            />
          </div>
          {!slots.length &&
            (me.items.length || shelf.filter === 'painted' ? (
              <Empty
                t={t}
                reset={shelf.reset}
                guide={guide}
                paint={canPaint ? () => open('paint', 'bag') : undefined}
              />
            ) : guide ? null : (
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
              {catalog.filter((e) => !e.hidden || shelf.owned.has(e.key)).length}
            </small>
            <button className="textbtn" onClick={() => open('games')}>
              <EarnIcon />
              {t('Заработать', 'Earn coins')}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
export function Prize({ ctx, item }) {
  const { t, lookup, choose, open, shared, me } = ctx,
    e = lookup(item)
  const live = me.items.find((i) => i.id === item.id)
  const cover = !item.shop ? 'gift' : item.shop.key === 'box' ? 'box' : undefined
  const reward = <Reward ctx={ctx} item={live || item} entry={e} t={t} prize cover={cover} />
  const actions = (
    <>
      {live ? (
        <>
          <TreeAction
            t={t}
            space={treeSpace(shared ? ctx.world : me)}
            shared={shared}
            moving={!shared && live.x !== null}
            onClick={() => (shared ? open('bag', live.id) : choose(live))}
          >
            {shared
              ? t('К общей ёлке', 'To the shared tree')
              : live.x !== null
                ? t('Перевесить', 'Move')
                : t('Повесить на ёлку', 'Hang on tree')}
          </TreeAction>
          <button className="btn soft" onClick={() => open(null)}>
            {live.x !== null
              ? t('Оставить на ёлке', 'Keep on tree')
              : t('Оставить в рюкзаке', 'Keep in bag')}
          </button>
        </>
      ) : (
        <>
          <p role="status">
            {t('Этой игрушки уже нет в рюкзаке.', 'This ornament is no longer in your bag.')}
          </p>
          <button className="btn soft" onClick={() => open('bag')}>
            {t('Открыть рюкзак', 'Open bag')}
          </button>
        </>
      )}
      {item.shop && (
        <button className="textbtn center" onClick={() => open('shop', item.shop)}>
          <ArrowLeft size={17} />
          {t('Вернуться в магазин', 'Back to shop')}
        </button>
      )}
    </>
  )
  return cover ? (
    <BoxOpening
      key={item.id}
      cover={cover}
      entry={e}
      sounds={ctx.giftSounds}
      reduced={ctx.reduced}
      t={t}
      reward={reward}
    >
      {actions}
    </BoxOpening>
  ) : (
    <div className="stack prize-body">
      {reward}
      <div className="prize-actions">{actions}</div>
    </div>
  )
}
