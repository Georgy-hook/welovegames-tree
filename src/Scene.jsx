import React, { useEffect, useRef, useState } from 'react'
import { ArrowUp, ArrowDown, X, Check, Scan, ZoomIn } from 'lucide-react'
import Tree from './tree/Tree'
import { anchor, reach } from './tree/attachments'
import { art, meter } from './session'
import { Toy } from './Items'

const limit = (n, min, max) => Math.max(min, Math.min(max, n))

function Scene({ ctx }) {
  const { me, world, open, day, act, lookup, shared, guest, selected, choose, t, notify } = ctx
  const tree = guest || (shared ? { ...world, color: 'green', seed: 30814134, species: 'fir' } : me)
  const { height } = tree
  const ref = useRef(),
    [page, move] = useState(0),
    [fit, zoom] = useState(shared),
    [cursor, aim] = useState({ x: 0.5, y: 0.55 })
  const [busy, wait] = useState(false)
  const growth = Math.min(1.86, 0.94 + Math.log2(height / 110) * 0.255)
  const canPan = growth > 1
  const size = fit && canPan ? 0.965 : growth
  const occupied = tree.items.filter((i) => i.x != null && i.id !== selected?.id)
  const diameter = Math.min(11, 60 / Math.sqrt(Math.max(1, occupied.length)))
  const own = !guest && !shared
  const previous = useRef(me)
  useEffect(() => {
    const earlier = previous.current
    if (
      earlier.id === me.id &&
      (earlier.color !== me.color ||
        earlier.species !== me.species ||
        earlier.secondary !== me.secondary)
    ) {
      const colors = {
        green: t('зелёная', 'green'),
        blue: t('голубая', 'blue'),
        orange: t('оранжевая', 'orange'),
        violet: t('фиолетовая', 'violet'),
      }
      const species = { spruce: t('Ель', 'Spruce'), fir: t('Пихта', 'Fir'), pine: t('Сосна', 'Pine') }
      const timer = setTimeout(
        () =>
          notify(
            species[me.species] +
              ' · ' +
              colors[me.color] +
              (me.secondary ? ' + ' + colors[me.secondary] : '') +
              (me.height > earlier.height ? t(' · +10 см', ' · +10 cm') : ''),
          ),
        100,
      )
      previous.current = me
      return () => clearTimeout(timer)
    }
    previous.current = me
  }, [me.id, me.color, me.species, me.secondary, me.height])
  const key = guest?.id || (shared ? 'world' : 'my')
  useEffect(() => {
    move(0)
    zoom(shared)
  }, [key])
  useEffect(() => {
    if (selected) aim({ x: 0.5, y: 0.55 })
  }, [selected?.id])
  const stage =
    height < 150
      ? t('Саженец', 'Sapling')
      : height < 250
        ? t('Молодая', 'Young')
        : height < 500
          ? t('Взрослая', 'Mature')
          : height < 1000
            ? t('Великан', 'Giant')
            : t('До небес', 'Sky high')
  function point(e) {
    const r = ref.current.getBoundingClientRect()
    const y = limit((e.clientY - r.top) / r.height, 0.17, 0.87)
    return { x: limit((e.clientX - r.left) / r.width, 0.5 - reach(y), 0.5 + reach(y)), y }
  }
  async function place(pos) {
    if (busy || !selected) return
    wait(true)
    try {
      await act({ type: 'place', id: selected.id, ...pos })
      choose(null)
      notify(t('Игрушка на ветке!', 'Ornament placed!'))
    } catch {
    } finally {
      wait(false)
    }
  }
  function steer(e) {
    const d = {
      ArrowLeft: [-0.05, 0],
      ArrowRight: [0.05, 0],
      ArrowUp: [0, -0.055],
      ArrowDown: [0, 0.055],
    }[e.key]
    if (!d) return
    e.preventDefault()
    const y = limit(cursor.y + d[1], 0.17, 0.87)
    aim({ x: limit(cursor.x + d[0], 0.5 - reach(y), 0.5 + reach(y)), y })
  }
  return (
    <>
      <div className="view" data-view={key}>
        <div
          className="plant"
          ref={ref}
          style={{ '--size': size, '--offset': page * Math.max(0, size - 0.965) }}
        >
          <div className="ground" />
          <Tree tree={tree} day={day} />
          {own && !selected ? (
            <button
              className="winter-star replace-star"
              onClick={() => open('bag', 'tops')}
              title={t('Сменить верхушку', 'Change topper')}
              aria-label={t('Сменить верхушку', 'Change topper')}
            >
              <img alt="" src={art('top-' + (tree.topper || 'gold'))} />
            </button>
          ) : (
            <img alt="" className="winter-star" src={art('top-' + (tree.topper || 'gold'))} />
          )}
          <div className="gifts">
            <img src={art('gift')} alt="" />
            <img src={art('gift')} alt="" />
            <img src={art('gift')} alt="" />
          </div>
          {occupied.map((i) => {
            const { x, y } = anchor(i, height),
              e = lookup(i)
            const attrs = {
              className: 'hanging' + (e.key.startsWith('twitch_') ? ' emote-bauble' : ''),
              style: {
                left: x * 100 + '%',
                top: y * 100 + '%',
                width: 'clamp(13px,' + diameter + '%,70px)',
              },
              title: e.name,
            }
            return own ? (
              <button {...attrs} key={i.id} onClick={() => open('bag', i.id)} aria-label={e.name}>
                <Toy entry={e} />
              </button>
            ) : (
              <span {...attrs} key={i.id}>
                <Toy entry={e} />
              </span>
            )
          })}
          {selected && (
            <>
              <button
                autoFocus
                aria-label={t('Выберите ветку', 'Pick a branch')}
                className="place"
                onKeyDown={steer}
                onPointerMove={(e) => aim(point(e))}
                onClick={(e) => place(e.detail ? point(e) : cursor)}
              />
              <div
                className={
                  'hanging preview' + (selected.key.startsWith('twitch_') ? ' emote-bauble' : '')
                }
                style={{ left: cursor.x * 100 + '%', top: cursor.y * 100 + '%' }}
              >
                <Toy entry={lookup(selected)} />
              </div>
            </>
          )}
        </div>
      </div>
      {canPan && (
        <div className="camera">
          {!fit && (
            <button
              className="glass"
              onClick={() => move(1 - page)}
              aria-label={page ? t('К стволу', 'See base') : t('К макушке', 'See top')}
            >
              {page ? <ArrowDown /> : <ArrowUp />}
            </button>
          )}
          <button
            className="glass"
            onClick={() => zoom(!fit)}
            aria-label={fit ? t('Приблизить', 'Zoom in') : t('Вся ёлка', 'Fit tree')}
          >
            {fit ? <ZoomIn /> : <Scan />}
          </button>
        </div>
      )}
      {!selected ? (
        <div className="growth glass">
          <span>{guest ? guest.name : shared ? 'WELOVEGAMES' : stage}</span>
          <i />
          <img src={art('ruler')} alt="" />
          {meter(height, t)}
          <i />
          {shared ? (
            <>
              <img src={art('friend')} alt="" />
              {world.contribution}
            </>
          ) : (
            <>
              <img src={art('love')} alt="" />
              {tree.votes}
            </>
          )}
        </div>
      ) : (
        <div className="place-help glass">
          {t('Нажмите на ветку', 'Tap a branch')}
          <button onClick={() => place(cursor)} aria-label={t('Повесить', 'Place')}>
            <Check />
          </button>
          <button onClick={() => choose(null)} aria-label={t('Отмена', 'Cancel')}>
            <X />
          </button>
        </div>
      )}
    </>
  )
}

// Socket.IO also carries chat and leaderboard updates. They don't move any ornaments.
export default React.memo(
  Scene,
  ({ ctx: a }, { ctx: b }) =>
    a.me === b.me &&
    a.shared === b.shared &&
    (!a.shared || a.world === b.world) &&
    a.guest === b.guest &&
    a.selected === b.selected &&
    a.day === b.day &&
    a.catalog === b.catalog &&
    a.lang === b.lang,
)
