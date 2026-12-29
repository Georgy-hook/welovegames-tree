import React, { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { Lightbulb, RotateCcw } from 'lucide-react'
import { Board } from './Board'
import { MenuArt } from './MenuArt'
import { RoundIcon, useRoundArt } from './RoundArt'
import { useLightEffects } from './useLightEffects'
import {
  forecastLamps,
  trackLightMiss,
  lightShortcut,
  rechargeAt,
  HINT,
  HINT_BUFFER,
  RESTORE,
} from '../../shared/lights.mjs'
import './lights.css'
import './lights-motion.css'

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

// Keep a recognizable icon during slow/offline starts. Only swap the artwork
// after decoding, never the focusable target or the overlay with its shortcut.
function ActionIcon({ name, shortcut, counter, fallback: Icon }) {
  return (
    <>
      <span className="lights-cap" aria-hidden="true">
        <MenuArt
          alt=""
          src={'/arcade/party/' + name + '.webp'}
          draggable="false"
          onLoad={(e) => {
            e.currentTarget.dataset.ready = ''
          }}
        />
        <Icon strokeWidth={2.6} />
      </span>
      <kbd aria-hidden="true">{shortcut}</kbd>
      {counter != null && <b aria-hidden="true">{counter}</b>}
    </>
  )
}

export default function Lights({ g, move, t, pad }) {
  const extra = useRoundArt(g)
  const glass = ['amber', 'aqua', 'ruby'][g.level - 1]
  const [hover, setHover] = useState(null)
  const [focus, setFocus] = useState(null)
  const [plan, setPlan] = useState(null)
  const press = useRef(null)
  const previewTimer = useRef()
  const skipClick = useRef(false)
  const suggested = useRef(null)
  const actions = useRef(null)
  const [pending, setPending] = useState([])
  const [misses, setMisses] = useState(null)
  const previous = useRef(g)
  const { lamps, input, pulses, wave } = useLightEffects(g, pending, setPending)
  useLayoutEffect(() => {
    const before = previous.current
    previous.current = g
    if (before !== g) setMisses((memory) => trackLightMiss(memory, before, pending[0], g))
    input.sync(g, move)
  }, [input, g, move, pending])
  useLayoutEffect(() => {
    function hide() {
      if (document.hidden) {
        clearTimeout(previewTimer.current)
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
  const checking = !g.blocked && lamps.every(Boolean)
  const waiting = g.blocked || pending.at(-1) >= HINT || checking
  // Neighbors stay put across taps, so a reply between pointerdown and click
  // is safe. A hint, restore or new board invalidates a held pointer instead.
  const phase = (g.turn - g.taps) * 2 + Number(g.blocked)
  const planning = !waiting && plan?.phase === phase
  const preview = waiting ? null : planning ? plan.first : (hover ?? focus)
  const second = planning ? (plan.keyboard ? focus : plan.second) : null
  const forecast = forecastLamps(lamps, g.size, preview, second)
  const isTarget = (i) => preview === i || (forecast?.count === 2 && second === i)
  // A lit link shows two connected lamps. A cyan link follows a proposed
  // move even if two overlapping crosses cancel the toggles at both ends.
  function link(a, b) {
    if (forecast?.effects[a] && forecast.effects[b] && (isTarget(a) || isTarget(b))) return 'preview'
    return lamps[a] && lamps[b] ? 'lit' : 'off'
  }
  const marked =
    !planning && !waiting && !pending.length && misses?.board === lamps.join('') ? misses.cells : 0
  useLayoutEffect(() => {
    press.current = null
    setPlan(null)
    setHover(null)
    return () => clearTimeout(previewTimer.current)
  }, [waiting, phase])
  // The button accepts input slightly early. Dispatch still waits for recharge.
  const seconds = useRecharge(rechargeAt(g))
  // Keep the ref attached on the acknowledgement render so focus can move
  // before the layout effect clears the in-flight hint from the queue.
  const hinted = !g.blocked && !checking && g.hint !== null && (!pending.length || pending[0] === HINT)
  const ready = !waiting && (g.medal ? g.hintsLeft > 0 : !seconds)
  const canRestore = !waiting && (g.canRestore || pending.some((cell) => cell < HINT))
  const restore = t('Вернуть лучший расклад', 'Restore the best position')
  // Teach recovery once, only after the server confirms the mistake.
  // Don't interrupt a series of taps or compete with a requested hint.
  const [firstMiss, setFirstMiss] = useState(null)
  const explainRestore =
    g.canRestore && !hinted && !pending.length && (firstMiss === null || firstMiss === g.turn)
  useEffect(() => {
    if (explainRestore && firstMiss === null) setFirstMiss(g.turn)
  }, [explainRestore, firstMiss, g.turn])
  const lastMove = g.distance === 1 && !hinted && !pending.length
  const moveAdvice = explainRestore
    ? t(
        'Иногда лампы нужно гасить. Стрелка вернёт лучший расклад.',
        'Sometimes lamps need to go dark. The curved arrow restores your best position.',
      )
    : lastMove
      ? t(
          'Нажмите тёмную лампу без горящих соседей по сторонам.',
          'Tap the dark lamp whose direct neighbors are all dark.',
        )
      : marked && !hinted
        ? t('«×» — этот ход уже уводил от цели.', '× marks a move that took you farther from the goal.')
        : ''
  const advice = !planning
    ? g.turn === 0 && !hinted
      ? t(
          'Свет меняется крестом. Проведите от лампы к лампе, чтобы проверить два хода.',
          'A tap flips a cross. Drag between lamps to preview two moves.',
        )
      : moveAdvice
    : forecast.lit === lamps.length
      ? forecast.count === 1
        ? t(
            'Хватит первой лампы! Отпустите и нажмите её.',
            'The first tap solves it! Release and tap that lamp.',
          )
        : t(
            'Все загорятся! Отпустите и нажмите обе по очереди.',
            'All lit! Release, then tap both in order.',
          )
      : plan.keyboard
        ? t(
            'Стрелками выберите вторую лампу. Отпустите P для выхода.',
            'Pick a second lamp with the arrows. Release P to exit.',
          )
        : t(
            'Отпустите, чтобы выйти. «=» — без изменений.',
            'Release to exit the preview. “=” means no change.',
          )
  const hint = hinted
    ? t('Перейти к подсвеченной лампе', 'Locate the highlighted lamp')
    : t('Подсказать ход', 'Show a hint')
  const hintHelp = g.medal
    ? t('Осталось подсказок ', 'Hints left ') + g.hintsLeft
    : seconds
      ? t('Следующая подсказка через ', 'Next hint in ') + seconds + t(' с', 's')
      : t('Покажет лампу, которая приблизит вас к цели.', 'Highlights a lamp that brings you closer.')
  const counter = g.medal ? g.hintsLeft : seconds ? seconds + t('с', 's') : null
  const bonus = g.medal
    ? t('За первую серию из трёх — ещё подсказка.', 'Your first streak of three earns an extra hint.')
    : t('Три точных хода подряд заряжают подсказку.', 'Three good moves in a row recharge your hint.')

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
    if (action === null || g.blocked || document.hidden || planning) return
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

  // Board owns click/tap validation and pointer capture. Starting a preview
  // requires clearing its slip tolerance AND reaching a different lamp.
  function startPress(e, first) {
    if (waiting || e.isPrimary === false || plan?.keyboard) return
    skipClick.current = false
    press.current = { id: e.pointerId, first, x: e.clientX, y: e.clientY }
    // A quick tap needs just the resulting cross. Reserve the preview
    // for a held finger, without delaying a tap or a two-cell drag.
    clearTimeout(previewTimer.current)
    if (e.pointerType === 'touch') previewTimer.current = setTimeout(() => setHover(first), 90)
  }

  function drag(e) {
    const p = press.current
    if (!p || e.pointerId !== p.id) return
    if (
      p.second == null &&
      Math.hypot(e.clientX - p.x, e.clientY - p.y) <= (e.pointerType === 'touch' ? 22 : 10)
    )
      return
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-lamp]')
    if (!over || !e.currentTarget.contains(over)) return
    const next = Number(over.dataset.lamp)
    if ((p.second ?? p.first) === next) return
    clearTimeout(previewTimer.current)
    p.second = next
    setPlan({ phase, first: p.first, second: next })
  }

  function release(e) {
    const p = press.current
    if (!p || e.pointerId !== p.id) return
    clearTimeout(previewTimer.current)
    press.current = null
    if (e.pointerType === 'touch') setHover(null)
    if (p.second == null) return
    // Click follows pointerup for a mouse, even after dragging back home.
    skipClick.current = true
    setPlan(null)
  }

  function cancelPreview() {
    clearTimeout(previewTimer.current)
    press.current = null
    setHover(null)
    setPlan(null)
  }

  function planKey(e) {
    if (
      e.code !== 'KeyP' ||
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      e.shiftKey ||
      e.repeat ||
      e.nativeEvent.isComposing ||
      waiting ||
      press.current ||
      e.target.dataset.lamp == null
    )
      return
    e.preventDefault()
    setPlan({ phase, keyboard: true, first: Number(e.target.dataset.lamp) })
  }

  return (
    <>
      <p className="wg-stats lights-stats" aria-live="polite" aria-atomic="true">
        {planning ? (
          <>
            <span className="lights-forecast" data-count={forecast.count}>
              {t('Проба', 'Preview')} <b>×{forecast.count}</b>
            </span>
            <span>
              {t('Горит', 'Lit')}{' '}
              <b>
                {forecast.lit}/{lamps.length}
              </b>
            </span>
            <span>
              {t('Ходов', 'Moves')} <b>0</b>
            </span>
          </>
        ) : (
          <>
            <span>
              {t('Уровень', 'Level')} <b>{g.level}/3</b>
            </span>
            <span title={t('Минимум ходов до цели', 'Fewest moves to solve')}>
              {t('До цели', 'To go')} <b>{g.distance}</b>
            </span>
            <span data-streak={g.streak >= 3 || undefined} title={bonus}>
              {t('Серия', 'Streak')} <b key={g.streak}>{g.streak}</b>
            </span>
          </>
        )}
      </p>
      <Board
        kind={g.kind}
        columns={g.size}
        phase={phase}
        t={t}
        pad={pad}
        className="wg-grid wg-lights"
        data-glass={glass}
        data-clear={g.blocked || undefined}
        data-checking={checking || undefined}
        data-wave={wave ? (wave.final ? 'final' : 'clear') : undefined}
        data-planning={planning || undefined}
        style={{
          '--columns': g.size,
          '--wave-start': wave && wave.start + 'ms',
          '--wave-step': wave && wave.step + 'ms',
          '--wave-tail': wave && wave.tail + 'ms',
        }}
        aria-label={t('Зажгите все лампы', 'Light up all lamps') + ' ' + g.size + '×' + g.size}
        aria-busy={!!pending.length}
        aria-description={t(
          'Стрелки или WASD — выбор, Enter или пробел — ход. Для пробы удерживайте P и выберите вторую лампу.',
          'Move with arrows or WASD, play with Enter or Space. Hold P and pick a second lamp to preview.',
        )}
        onPointerCancel={cancelPreview}
        onPointerUp={release}
        onPointerMove={drag}
        onKeyDown={planKey}
        onKeyUp={(e) => {
          if (e.code === 'KeyP' && plan?.keyboard) setPlan(null)
        }}
      >
        {lamps.map((lit, i) => {
          const suggestedHere = hinted && g.hint === i
          const effect = forecast?.effects[i]
          const tried = !!(marked & (1 << i))
          const target = isTarget(i)
          const row = Math.floor(i / g.size) + 1
          const col = (i % g.size) + 1
          const step = wave?.route[i]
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
                suggestedHere && !planning
                  ? t('Подсказка. Нажмите здесь', 'Hint. Press here')
                  : tried
                    ? t('Этот ход уводил от цели', 'This move took you farther from the goal')
                    : effect === 'on'
                      ? t('Загорится', 'Will light up')
                      : effect === 'off'
                        ? t('Погаснет', 'Will go dark')
                        : effect === 'same'
                          ? t('Свет не изменится', 'No change')
                          : undefined
              }
              data-lamp={i}
              data-effect={effect}
              data-west={col > 1 ? link(i, i - 1) : undefined}
              data-north={row > 1 ? link(i, i - g.size) : undefined}
              data-hint={suggestedHere || undefined}
              style={{ '--wave': step }}
              data-pulse={pulses[i]}
              data-reverse={(wave && row % 2 === 0) || undefined}
              data-bend={(wave && row > 1 && step % g.size === 0) || undefined}
              data-pending={pending.includes(i) || undefined}
              data-neighbor={(!target && !!effect) || undefined}
              data-target={target || undefined}
              data-second={(forecast?.count === 2 && second === i) || undefined}
              onPointerDown={(e) => startPress(e, i)}
              onPointerEnter={(e) => e.pointerType !== 'touch' && setHover(i)}
              onPointerLeave={() => setHover(null)}
              onFocus={() => {
                setHover(null)
                setFocus(i)
              }}
              onBlur={() => setFocus(null)}
              onClick={(e) => {
                if (
                  document.hidden ||
                  planning ||
                  press.current?.second != null ||
                  (e.detail && skipClick.current)
                )
                  return
                input.press(i, e.timeStamp)
              }}
            >
              <RoundIcon key={g.level} src={extra?.[glass]} fallback={g.pictures['arc-lamp']} />
              {wave && <i className="lights-glint" aria-hidden="true" />}
              {step > 0 && <i className="lights-current" aria-hidden="true" />}
              {tried && (
                <i aria-hidden="true" className="lights-miss">
                  ×
                </i>
              )}
              <i className="lights-effect" aria-hidden="true" />
              {suggestedHere && (
                <b className="lights-hint-tag" aria-hidden="true">
                  <span className="lights-here">{t('Сюда!', 'Here!')}</span>
                  <span className="lights-tiny">{t('Тут', 'Tap')}</span>
                </b>
              )}
            </button>
          )
        })}
      </Board>
      <div className="lights-actions" ref={actions}>
        {checking ? (
          <strong role="status">{t('Проверяем…', 'Checking…')}</strong>
        ) : g.blocked ? (
          <strong className="lights-success" role="status">
            {t('Все горят!', 'All lit!')}
          </strong>
        ) : (
          <>
            <button
              type="button"
              className="lights-action"
              title={hint + ' (N) · ' + hintHelp}
              aria-label={hint}
              aria-description={hintHelp}
              aria-keyshortcuts="N H"
              aria-busy={pending.includes(HINT)}
              aria-disabled={!hinted && !ready}
              data-charged={g.charged || undefined}
              data-fired={g.action === 'hint' || undefined}
              onClick={showHint}
            >
              <ActionIcon name="hint" shortcut="N" counter={counter} fallback={Lightbulb} />
            </button>
            <button
              type="button"
              className="lights-action"
              title={restore + ' (R)'}
              aria-label={restore}
              aria-description={explainRestore ? moveAdvice : undefined}
              data-recovery={explainRestore || undefined}
              data-fired={g.action === 'restore' || undefined}
              aria-keyshortcuts="R"
              aria-busy={pending.includes(RESTORE)}
              aria-disabled={!canRestore}
              onClick={() => !document.hidden && canRestore && input.press(RESTORE)}
            >
              <ActionIcon name="undo" shortcut="R" fallback={RotateCcw} />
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
