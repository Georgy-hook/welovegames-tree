import React, { useState } from 'react'
import { Check, TreePine, ArrowLeft, ShoppingBag, Heart, Move, MinusCircle, Plus } from 'lucide-react'
import { art, fallback } from './session'

export function Coins({ value }) {
  return (
    <span className="coins">
      <img src={art('coin')} alt="" />
      {value}
    </span>
  )
}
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
      src={entry?.image || art('toy1')}
      draggable={false}
      width={size}
      height={size}
      alt=""
      onError={fallback}
    />
  )
}
export function Shop({ ctx }) {
  const { me, t, act, notify, catalog, open, reveal } = ctx
  const [tab, set] = useState(0),
    [busy, wait] = useState(false)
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
  const visible = catalog.filter(
    (i) => !i.hidden && (tab === 2 ? i.animated : tab === 3 ? i.name.startsWith('wlg') : true),
  )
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
          {t('Заработать монеты', 'Earn coins')} <Plus size={16} />
        </button>
      </div>
      <div className="switch four">
        {[t('Товары', 'Supplies'), t('Игрушки', 'Ornaments'), 'GIF', 'WLG'].map((l, i) => (
          <button key={i} onClick={() => set(i)} aria-pressed={tab === i}>
            {l}
          </button>
        ))}
      </div>
      {!tab ? (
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
          <details>
            <summary>{t('Что в коробке?', 'What’s in the box?')}</summary>
            <p>
              {t(
                'Обычная игрушка выпадает в 60% случаев, редкая в 28%, эпическая в 10%, легендарная в 2%. У часового подарка те же шансы.',
                'Odds are 60% common, 28% rare, 10% epic and 2% legendary. Hourly gifts have the same odds.',
              )}
            </p>
          </details>
        </>
      ) : (
        <div className="products">
          {visible.map((e) => (
            <button key={e.key} className="product-card" disabled={busy} onClick={() => buy(e)}>
              <Toy entry={e} />
              <b>{e.name}</b>
              <Rarity entry={e} t={t} />
              <Coins value={e.price} />
            </button>
          ))}
          {!visible.length && <p>{t('Смайлики Twitch отключены.', 'Twitch emotes are disabled.')}</p>}
        </div>
      )}
    </div>
  )
}
export function Inventory({ ctx, initial }) {
  const { t, me, open, act, notify, choose, lookup, shared } = ctx
  const [id, select] = useState(initial || null),
    [confirm, ask] = useState(false),
    [busy, wait] = useState(false)
  const item = me.items.find((i) => i.id === id),
    entry = lookup(item)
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
        className="textbtn"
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
          <p>{t('Продать эту игрушку?', 'Sell this ornament?')}</p>
          <div className="row">
            <button className="btn soft grow" onClick={() => ask(false)}>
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
            <button className="btn" onClick={() => choose(item)}>
              {item.x === null ? (
                <>
                  <TreePine size={19} />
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
                <Heart size={18} />
                {t('Копия для общей ёлки', 'Copy to shared tree')}
              </>
            )}
          </button>
          {shared && <small>{t('Оригинал останется у вас.', 'You keep the original.')}</small>}
          <button className="textbtn center" onClick={() => ask(true)}>
            {t('Продать за', 'Sell for')} <Coins value={Math.floor(entry.price / 2)} />
          </button>
        </>
      )}
    </div>
  ) : (
    <div className="stack">
      <div className="spread">
        <span className="row stock">
          <img alt="" src={art('food')} />
          {me.food}
          <img alt="" src={art('syringe')} />
          {me.syringes}
        </span>
        <button className="textbtn" onClick={() => open('shop')}>
          <ShoppingBag size={18} />
          {t('Магазин', 'Shop')}
        </button>
      </div>
      <small>
        {shared
          ? t(
              'Выберите игрушку, чтобы добавить её копию на общую ёлку.',
              'Pick an ornament to copy to the shared tree.',
            )
          : t('Выберите игрушку, затем коснитесь ветки.', 'Pick an ornament, then tap a branch.')}
      </small>
      <div className="products">
        {me.items.map((i) => {
          const e = lookup(i)
          return (
            <button key={i.id} className="product-card" onClick={() => select(i.id)}>
              {i.x !== null && <TreePine className="placed" size={18} />}
              <Toy entry={e} />
              <b>{e.name}</b>
              <Rarity entry={e} t={t} />
            </button>
          )
        })}
      </div>
      {!me.items.length && (
        <p>
          {t('Пока пусто. Загляните за часовым подарком!', 'Nothing here yet. Check your hourly gift!')}
        </p>
      )}
    </div>
  )
}
export function Prize({ ctx, item }) {
  const { t, lookup, choose, open, shared } = ctx,
    e = lookup(item)
  return (
    <div className="stack">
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
