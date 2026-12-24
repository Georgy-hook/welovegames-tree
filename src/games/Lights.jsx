import React, { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { Board } from './Board'
import {
  affects,
  createLightInput,
  lightShortcut,
  projectLamps,
  rechargeAt,
  HINT,
  HINT_BUFFER,
  RESTORE,
} from '../../shared/lights.mjs'
import './lights.css'

function useRecharge(at) {
  const [, tick] = useState(0)
  const wait = Math.max(0, at - performance.now() - HINT_BUFFER)
  const seconds = Math.ceil(wait / 1000)
  useEffect(() => {
    if (!seconds) return
    const id = setTimeout(
      () => tick((n) => n + 1),
      at - HINT_BUFFER - performance.now() - (seconds - 1) * 1000 + 1,
    )
    return () => clearTimeout(id)
  }, [at, seconds])
  return seconds
}

export default function Lights({ g, move, t, pad }) {
  const [hover, setHover] = useState(null)
  const [focus, setFocus] = useState(null)
  const suggested = useRef(null)
  const actions = useRef(null)
  const [pending, setPending] = useState([])
  const [input] = useState(() => createLightInput(setPending))
  useLayoutEffect(() => {
    input.sync(g, move)
  }, [input, g, move])
  useLayoutEffect(() => {
    function hide() {
      if (document.hidden) {
        setHover(null)
        input.suspend()
      }
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      input.reset(true)
    }
  }, [input])
  const lamps = g.blocked ? g.lamps : projectLamps(g, pending)
  const checking = !g.blocked && lamps.every(Boolean)
  const waiting = g.blocked || pending.at(-1) >= HINT || checking
  const preview = waiting ? null : (hover ?? focus)
  // Neighbors stay put across taps, so a reply between pointerdown and click
  // is safe. A hint, restore or new board invalidates a held pointer instead.
  const phase = (g.turn - g.taps) * 2 + Number(g.blocked)
  // The button accepts input slightly early. Dispatch still waits for recharge.
  const seconds = useRecharge(rechargeAt(g))
  // Keep the ref attached on the acknowledgement render so focus can move
  // before the layout effect clears the in-flight hint from the queue.
  const hinted = g.hint !== null && (!pending.length || pending[0] === HINT)
  const ready = !waiting && (g.medal ? g.hintsLeft > 0 : !seconds)
  const canRestore = !waiting && (g.canRestore || pending.some((cell) => cell < HINT))
  const restore = t('Вернуть лучшую позицию уровня', 'Restore the best position on this level')
  // Teach recovery once, only after the server confirms the mistake.
  // Don't interrupt a series of taps or compete with a requested hint.
  const [firstMiss, setFirstMiss] = useState(null)
  const explainRestore =
    g.canRestore && !hinted && !pending.length && (firstMiss === null || firstMiss === g.turn)
  useEffect(() => {
    if (explainRestore && firstMiss === null) setFirstMiss(g.turn)
  }, [explainRestore, firstMiss, g.turn])
  const lastMove = g.distance === 1 && !hinted && !pending.length
  const advice = explainRestore
    ? t(
        'Иногда лампы нужно гасить. «Вернуть» отменит ошибку.',
        'A good move can turn lamps off. Restore undoes this mistake.',
      )
    : lastMove
      ? t(
          'Нажмите тёмную лампу без горящих соседей по сторонам.',
          'Tap the dark lamp whose direct neighbors are all dark.',
        )
      : ''
  const restoreHelp = explainRestore ? restore + '. ' + advice : restore
  const hint = g.medal
    ? t('Совет, осталось подсказок ', 'Hints left ') + g.hintsLeft
    : t('Подсказка — ход к цели', 'Hint — a move towards the goal')
  const bonus = g.medal
    ? t('За первую серию из трёх — ещё подсказка.', 'Your first streak of three earns an extra hint.')
    : t('Три точных хода подряд заряжают подсказку.', 'Three good moves in a row recharge your hint.')
  const hintText = hinted
    ? t('К лампе', 'Locate')
    : g.medal
      ? t('Совет ×', 'Hint ×') + g.hintsLeft
      : seconds
        ? t('Подск. ', 'Hint ') + seconds + t(' с', 's')
        : g.charged
          ? t('Подсказка!', 'Hint!')
          : t('Подсказка', 'Hint')
  const shortHint = hinted || g.medal ? hintText : seconds ? seconds + t(' с', 's') : t('Совет', 'Hint')

  useEffect(() => {
    const stage = actions.current?.closest('.wg-stage')
    const target =
      suggested.current ?? (g.action === 'restore' && stage?.querySelector('.wg-lights [tabindex="0"]'))
    if (!target) return
    const active = document.activeElement
    if (active?.isContentEditable || active?.closest('input,textarea,select,[role="textbox"],[inert]'))
      return
    if (active === document.body || stage?.contains(active) || active?.closest('.wg-pad-switch'))
      target.focus({ preventScroll: true })
  }, [g.hint, g.action, g.turn])

  function showHint() {
    if (hinted) suggested.current?.focus({ preventScroll: true })
    else if (!document.hidden && !waiting && (!g.medal || g.hintsLeft)) input.press(HINT)
  }

  const shortcut = useEffectEvent((e) => {
    const action = lightShortcut(e)
    if (action === null || g.blocked || document.hidden) return
    const root = actions.current?.closest('.wg-games')
    if (!root || root.closest('[inert]') || (e.target !== document.body && !root.contains(e.target)))
      return
    e.preventDefault()
    if (action === HINT) showHint()
    else input.press(RESTORE)
  })
  useEffect(() => {
    const key = (e) => shortcut(e)
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  return (
    <>
      <p className="wg-stats lights-stats" aria-live="polite" aria-atomic="true">
        <span>
          {t('Уровень', 'Level')} <b>{g.level}/3</b>
        </span>
        <span title={t('Минимум ходов до цели', 'Fewest moves to solve')}>
          {t('До цели', 'To go')} <b>{g.distance}</b>
        </span>
        <span data-streak={g.streak >= 3 || undefined} title={bonus}>
          {t('Серия', 'Streak')} <b key={g.streak}>{g.streak}</b>
        </span>
      </p>
      <Board
        columns={g.size}
        phase={phase}
        t={t}
        pad={pad}
        className="wg-grid wg-lights"
        data-clear={g.blocked || undefined}
        style={{ '--columns': g.size }}
        aria-label={t('Зажгите все лампы', 'Light up all lamps') + ' ' + g.size + '×' + g.size}
        aria-busy={!!pending.length}
        onPointerCancel={() => setHover(null)}
        onPointerUp={(e) => e.pointerType === 'touch' && setHover(null)}
      >
        {lamps.map((lit, i) => {
          const suggestedHere = hinted && g.hint === i
          const row = Math.floor(i / g.size) + 1
          const col = (i % g.size) + 1
          return (
            <button
              type="button"
              key={i}
              ref={suggestedHere ? suggested : undefined}
              aria-pressed={lit}
              aria-disabled={waiting}
              aria-label={
                (suggestedHere ? t('Сюда! ', 'Here! ') : '') + t('Лампа ', 'Lamp ') + row + ', ' + col
              }
              aria-description={
                suggestedHere ? t('Подсказка. Нажмите здесь', 'Hint. Press here') : undefined
              }
              data-hint={suggestedHere || undefined}
              style={{ '--wave': row + col - 2 }}
              data-pending={pending.includes(i) || undefined}
              data-neighbor={
                (preview !== null && i !== preview && affects(g.size, preview, i)) || undefined
              }
              data-target={preview === i || undefined}
              onPointerDown={(e) => e.pointerType === 'touch' && setHover(i)}
              onPointerEnter={(e) => e.pointerType !== 'touch' && setHover(i)}
              onPointerLeave={() => setHover(null)}
              onFocus={() => {
                setHover(null)
                setFocus(i)
              }}
              onBlur={() => setFocus(null)}
              onClick={() => !document.hidden && input.press(i)}
            >
              <img src={g.pictures['arc-lamp']} alt="" draggable="false" />
              {suggestedHere && (
                <>
                  <span className="lights-here" aria-hidden="true">
                    {t('Сюда!', 'Here!')}
                  </span>
                  <span className="lights-tiny" aria-hidden="true">
                    {t('Тут', 'Tap')}
                  </span>
                </>
              )}
            </button>
          )
        })}
      </Board>
      <div className="lights-actions" ref={actions}>
        {checking ? (
          <strong role="status">{t('Проверяем…', 'Checking…')}</strong>
        ) : g.blocked ? (
          <strong role="status">{t('Все горят!', 'All lit!')}</strong>
        ) : (
          <>
            <button
              type="button"
              title={hint}
              aria-description={hinted ? t('Подсвеченная лампа', 'Highlighted lamp') : hint}
              aria-keyshortcuts="H"
              aria-busy={pending.includes(HINT)}
              aria-disabled={!hinted && !ready}
              data-charged={g.charged || undefined}
              onClick={showHint}
            >
              <span className="lights-long">{hintText}</span>
              <span className="lights-short">{shortHint}</span>
              <kbd aria-hidden="true">H</kbd>
            </button>
            <button
              type="button"
              title={restoreHelp}
              aria-description={restoreHelp}
              data-recovery={explainRestore || undefined}
              aria-keyshortcuts="R"
              aria-busy={pending.includes(RESTORE)}
              aria-disabled={!canRestore}
              onClick={() => !document.hidden && canRestore && input.press(RESTORE)}
            >
              {t('Вернуть', 'Restore')} <kbd aria-hidden="true">R</kbd>
            </button>
          </>
        )}
      </div>
      <small>
        <span className="lights-advice">
          <span aria-hidden={!!advice}>
            {t(
              'Зажгите все лампы. Свет меняется крестом.',
              'Light every lamp. Tap to flip a lamp and its four neighbors.',
            )}{' '}
            {g.medal
              ? t(
                  'По подсказке на поле. Первая серия из трёх точных ходов даст ещё одну.',
                  'One hint per board. Your first streak of three good moves earns one extra.',
                )
              : bonus}
          </span>
          <span role="status">{advice}</span>
        </span>
      </small>
    </>
  )
}
