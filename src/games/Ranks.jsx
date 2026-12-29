import React, { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Play } from 'lucide-react'
import { kinds } from '../../shared/arcade.mjs'
import { PlayerDirectory } from './PlayerDirectory'
import { Portrait, StyledName } from '../profile/Identity'
import { Connection, Modes, Preview } from './Arcade'
import { recordLabel } from './arcadeProgress'
import { title } from './arcadeCopy'
import './ranks.css'

// A late reply belongs to the exact game, difficulty, page and connection
// that requested it. A refresh never hides a usable board behind a spinner.
function useStandings(socket, online, query) {
  const [snapshot, set] = useState(null)
  const [attempt, retry] = useState(0)
  const sameBoard = (prev) => prev?.query.kind === query.kind && prev.query.medal === query.medal
  useEffect(() => {
    if (!socket || !online) return
    const { kind, medal, offset } = query
    let disposed = false,
      inFlight = false,
      dirty = false
    const connection = socket.id
    function request() {
      if (disposed || document.hidden || !socket.connected || socket.id !== connection) return
      if (inFlight) {
        dirty = true
        return
      }
      inFlight = true
      socket.timeout(6000).emit('game:ranks', kind, medal, offset, (error, data) => {
        if (disposed || !socket.connected || socket.id !== connection) return
        inFlight = false
        const failure = error || !Array.isArray(data?.rows)
        set((prev) => {
          if (failure)
            return {
              query,
              error: data?.error || 'TIMEOUT',
              attempt,
              page: sameBoard(prev) ? prev.page : null,
            }
          if (
            prev?.query === query &&
            prev.connection === connection &&
            !prev.error &&
            prev.page?.revision === data.revision
          )
            return prev
          return { query, page: data, connection }
        })
        if (dirty && !failure) {
          dirty = false
          request()
        }
      })
    }
    function changed(game, mode) {
      if (kind === game && medal === mode) request()
    }
    socket.on('game:ranks:changed', changed)
    document.addEventListener('visibilitychange', request)
    request()
    return () => {
      disposed = true
      socket.off('game:ranks:changed', changed)
      document.removeEventListener('visibilitychange', request)
    }
  }, [socket, online, query, attempt])

  useEffect(() => {
    if (!socket || !online) return
    return () => {
      if (socket.connected) socket.emit('game:ranks:leave')
    }
  }, [socket, online])
  return {
    page: sameBoard(snapshot) ? snapshot.page : null,
    pending: snapshot?.query !== query || !!(snapshot.error && snapshot.attempt !== attempt),
    error: snapshot?.query === query && snapshot.attempt === attempt && snapshot.error,
    reload: () => retry((n) => n + 1),
  }
}

function GameSelect({ kind, select, t }) {
  const index = kinds.indexOf(kind)
  const next = (delta) => select(kinds[(index + delta + kinds.length) % kinds.length])
  return (
    <div className="wg-rank-game">
      <button type="button" aria-label={t('Предыдущая игра', 'Previous game')} onClick={() => next(-1)}>
        <ChevronLeft size={20} aria-hidden />
      </button>
      <label>
        <Preview kind={kind} />
        <strong>{title(kind, t)}</strong>
        <ChevronDown size={16} aria-hidden />
        <select
          value={kind}
          aria-label={t('Выберите игру', 'Choose game')}
          onChange={(e) => select(e.target.value)}
        >
          {kinds.map((key) => (
            <option key={key} value={key}>
              {title(key, t)}
            </option>
          ))}
        </select>
      </label>
      <button type="button" aria-label={t('Следующая игра', 'Next game')} onClick={() => next(1)}>
        <ChevronRight size={20} aria-hidden />
      </button>
    </div>
  )
}

function Results({ page, kind, t }) {
  const players = useContext(PlayerDirectory)
  const index = useMemo(() => {
    const want = new Set(page.rows.map((r) => r.id))
    const result = new Map()
    for (const p of players ?? []) {
      if (want.has(p.id)) result.set(p.id, p)
      if (result.size === want.size) break
    }
    return result
  }, [players, page])
  return (
    <table aria-label={t('Лидеры', 'Rankings') + ' · ' + title(kind, t)}>
      <thead>
        <tr>
          <th scope="col" aria-label={t('Место', 'Rank')}>
            #
          </th>
          <th scope="col">{t('Игрок', 'Player')}</th>
          <th scope="col">
            {kind === 'match'
              ? t('Ходы', 'Moves')
              : kind === 'catch'
                ? t('Подарки', 'Gifts')
                : kind === 'snow'
                  ? t('Попадания', 'Hits')
                  : t('Время', 'Time')}
          </th>
        </tr>
      </thead>
      <tbody>
        {page.rows.map(({ id, rank, value }) => {
          const player = index.get(id) ?? { name: t('Игрок', 'Player') }
          const me = id === page.mine?.id
          return (
            <tr key={id} data-mine={me || undefined} data-place={rank}>
              <td>{rank}</td>
              <th scope="row">
                <div>
                  <Portrait player={player} lazy />
                  <span>
                    <StyledName player={player} t={t} />
                    {me && <small>{t('Вы', 'You')}</small>}
                  </span>
                </div>
              </th>
              <td>{recordLabel(kind, value, t)}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function metric(kind, t) {
  if (kind === 'match') return t('Меньше ходов до победы', 'Fewest moves to win')
  if (kind === 'catch') return t('Больше подарков за партию', 'Most gifts in one game')
  if (kind === 'snow') return t('Больше попаданий в победной дуэли', 'Most hits in a winning duel')
  return t('Лучшее время', 'Fastest win')
}

export default function Ranks({ initial, t, socket, online, status, play, ready, network }) {
  const [query, change] = useState(() => ({ kind: initial.kind, medal: initial.medal, offset: 0 }))
  const { kind, medal, offset } = query
  const { page, pending, error, reload } = useStandings(socket, online, query)
  const area = useRef(null)
  const mine = page?.mine
  const seek = (start, end = false) => {
    if (online && !pending) change({ ...query, offset: start, end })
  }
  function pageKey(e) {
    if (
      !online ||
      pending ||
      !page ||
      e.defaultPrevented ||
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      e.shiftKey ||
      e.target.tagName === 'SELECT'
    )
      return
    const list = area.current
    if (e.target === list) {
      // Read the rest of the visible ten before loading another page.
      if ((e.key === 'PageUp' || e.key === 'Home') && list.scrollTop > 1) return
      if (
        (e.key === 'PageDown' || e.key === 'End') &&
        list.scrollTop + list.clientHeight < list.scrollHeight - 1
      )
        return
    }
    const { total, limit, offset: first } = page
    const step = {
      Home: 0,
      End: Math.max(0, total - 1),
      PageUp: first - limit,
      PageDown: first + limit,
    }[e.key]
    if (step === undefined || step < 0 || step >= total) return
    e.preventDefault()
    seek(step, e.key === 'End' || (e.target === list && e.key === 'PageUp'))
  }
  useLayoutEffect(() => {
    if (!page || pending || error) return
    const el = area.current
    if (offset !== 'me') {
      el.scrollTop = query.end ? el.scrollHeight : 0
      return
    }
    const row = el.querySelector('[data-mine]')
    if (!row) return

    let width
    let height
    let top
    function center() {
      width = el.clientWidth
      height = el.clientHeight
      const header = el.querySelector('thead')?.offsetHeight ?? 0
      el.scrollTop = row.offsetTop - (height + header - row.offsetHeight) / 2
      top = el.scrollTop
    }
    const resize = new ResizeObserver(center)
    function stop() {
      resize.disconnect()
      el.removeEventListener('scroll', onScroll)
    }
    function onScroll() {
      if (el.scrollTop !== top && el.clientWidth === width && el.clientHeight === height) stop()
    }
    center()
    resize.observe(el)
    el.addEventListener('scroll', onScroll)
    return stop
  }, [query, pending, error, page?.offset, offset === 'me' ? mine?.index : null])
  const entries = page && page.total > 0
  function retry() {
    area.current.focus({ preventScroll: true })
    reload()
  }
  return (
    <section
      className="wg-ranks"
      data-kind={kind}
      data-mode={medal ? 'medal' : 'normal'}
      onKeyDown={pageKey}
    >
      <div className="wg-rank-filters">
        <GameSelect
          {...{ kind, t }}
          select={(value) => value !== kind && change({ kind: value, medal, offset: 0 })}
        />
        <Modes
          {...{ medal, t }}
          changeMode={(value) => value !== medal && change({ kind, medal: value, offset: 0 })}
        />
      </div>
      <div className="wg-rank-caption">
        <span>{metric(kind, t)}</span>
        {entries && (
          <span>
            {t('Игроков', 'Players')} <b>{page.total}</b>
          </span>
        )}
      </div>
      <div
        className="wg-rank-list"
        ref={area}
        tabIndex={entries ? 0 : -1}
        role="region"
        aria-label={t('Результаты', 'Results')}
        aria-busy={online && pending && !error}
      >
        {entries ? (
          <Results {...{ page, kind, t }} />
        ) : (
          <div className="wg-rank-empty" role="status">
            {!online ? (
              <Connection {...{ socket, status, t }} />
            ) : error ? (
              <>
                <strong>
                  {error === 'RATE'
                    ? t('Подождите пару секунд', 'Wait a moment')
                    : t('Рейтинг не загрузился', 'Rankings unavailable')}
                </strong>
                <button type="button" className="btn soft" onClick={retry}>
                  {t('Повторить', 'Retry')}
                </button>
              </>
            ) : !page ? (
              t('Загружаем результаты…', 'Loading scores…')
            ) : (
              <>
                <Preview kind={kind} />
                <strong>{t('Первое место свободно', 'First place is yours to claim')}</strong>
                <span>
                  {medal
                    ? t(
                        'Заработайте медаль, чтобы открыть счёт.',
                        'Earn a medal to set the first score.',
                      )
                    : t('Выиграйте партию, чтобы открыть счёт.', 'Win a game to set the first score.')}
                </span>
              </>
            )}
          </div>
        )}
      </div>
      <div className="wg-rank-tools" data-sync={(online && !ready) || undefined}>
        {entries && !online ? (
          <Connection {...{ socket, status, t }} />
        ) : entries && error ? (
          <button type="button" className="btn soft" onClick={retry}>
            {t('Обновить', 'Refresh')}
          </button>
        ) : entries && mine ? (
          <button
            type="button"
            className="wg-rank-mine"
            aria-label={
              t('Моё место', 'My rank') + ' ' + mine.rank + ' · ' + recordLabel(kind, mine.value, t)
            }
            aria-disabled={pending}
            onClick={() => seek('me')}
          >
            <span className="wg-rank-summary">
              <span>
                <span className="wg-rank-prefix">{t('Моё место', 'My rank')} </span>
                <span className="wg-rank-symbol">#</span>
                <b>{mine.rank}</b>
              </span>
              <small>{recordLabel(kind, mine.value, t)}</small>
            </span>
          </button>
        ) : entries ? (
          <span className="wg-unranked">{t('Нет рекорда', 'No record yet')}</span>
        ) : null}
        {entries && (!online || ready) && page.total > page.limit && (
          <nav aria-label={t('Страницы', 'Pages')}>
            <button
              type="button"
              aria-label={t('Предыдущая страница', 'Previous page')}
              aria-disabled={!online || pending || !page.offset}
              disabled={!online}
              onClick={() => page.offset && seek(page.offset - page.limit)}
            >
              <ChevronLeft size={18} aria-hidden />
            </button>
            <button
              type="button"
              title={t('К началу', 'Back to top')}
              aria-label={t('Первая страница', 'First page')}
              disabled={!online}
              onClick={() => seek(0)}
            >
              <span aria-live="polite">
                {Math.floor(page.offset / page.limit) + 1}/{Math.ceil(page.total / page.limit)}
              </span>
            </button>
            <button
              type="button"
              aria-label={t('Следующая страница', 'Next page')}
              disabled={!online}
              aria-disabled={!online || pending || page.offset + page.limit >= page.total}
              onClick={() => page.offset + page.limit < page.total && seek(page.offset + page.limit)}
            >
              <ChevronRight size={18} aria-hidden />
            </button>
          </nav>
        )}
        {ready ? (
          <button
            type="button"
            className="btn wg-rank-play"
            onClick={() => play(kind, medal)}
            aria-label={t('Сыграть', 'Play') + ' · ' + title(kind, t)}
          >
            <Play size={16} aria-hidden />
            <span>{t('Сыграть', 'Play')}</span>
          </button>
        ) : online ? (
          network
        ) : null}
      </div>
    </section>
  )
}
