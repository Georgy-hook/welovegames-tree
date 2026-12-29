import React, { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Play, Volume2, VolumeX, WifiOff } from 'lucide-react'
import { arcade, kinds, coinLimit, coinWindow, rulesFor, medalCount } from '../../shared/arcade.mjs'
import { commitDelay } from '../../shared/snake.mjs'
import { nextReward, recordLabel } from './arcadeProgress'
import { title, mission, howTo } from './arcadeCopy'
import { exportsByName } from './spriteSizes'
import { MenuArt } from './MenuArt'
import { PadSwitch } from './PadSwitch'
import coin from './previews/rule-coin.webp?inline'

// Rules display 38 CSS pixels per icon. The tiny preview is inline, then
// the smallest export covering the display density replaces it.
function rulePicture(name) {
  if (name === 'coin') return coin
  if (name === 'snow') return '/hud/snow.webp'
  if (name === 'present-duck') return '/arcade/present-duck.webp'
  const short = 38 * window.devicePixelRatio <= exportsByName[name]
  return (short ? '/arcade/' : '/art/') + name + '.webp'
}

function displayed(e) {
  e.currentTarget.dataset.ready = ''
}

export function Preview({ kind, ...props }) {
  return (
    <MenuArt
      key={kind}
      alt=""
      draggable="false"
      data-preview={kind}
      src={poster(kind)}
      onLoad={displayed}
      {...props}
    />
  )
}

export function poster(kind) {
  return '/art/game' + (kinds.indexOf(kind) + 1) + '.webp'
}

export function useTime(end, now = performance.now()) {
  const [, refresh] = useState(0)
  const seconds = Math.max(0, Math.ceil((end - now) / 1000))
  useEffect(() => {
    if (!seconds) return
    const next = end - (seconds - 1) * 1000
    const timer = setTimeout(
      () => refresh((n) => n + 1),
      Math.max(1, Math.ceil(next - performance.now()) + 1),
    )
    return () => clearTimeout(timer)
  }, [end, seconds])
  return seconds
}

function formatTime(seconds) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

export function Clock({ g, t }) {
  const duration = rulesFor(g.kind, g.medal).seconds
  // The result is already settled while the last action plays. Do not
  // count down to zero or start an urgency warning during the celebration.
  const end = g.end - (g.kind === 'snake' ? commitDelay : 0)
  const live = useTime(g.finishing ? 0 : end)
  const frozen = Math.max(0, Math.ceil((end - g.received) / 1000))
  const seconds = Math.min(duration, g.finishing ? frozen : live)
  return (
    <span
      className="wg-clock"
      role="timer"
      aria-label={t('Осталось времени', 'Time left')}
      data-urgent={(!g.finishing && seconds <= 10) || undefined}
      style={{ '--remaining': seconds / duration }}
    >
      {formatTime(seconds)}
    </span>
  )
}

export function SoundButton({ sound, globalMuted, toggleSound, t }) {
  const Icon = sound ? Volume2 : VolumeX
  const help = globalMuted
    ? t('Включить звуки мини-игр и общие эффекты (M)', 'Enable game sounds and global effects (M)')
    : sound
      ? t('Выключить звуки игр (M)', 'Mute game sounds (M)')
      : t('Включить звуки игр (M)', 'Enable game sounds (M)')
  return (
    <button
      type="button"
      className="wg-sound"
      aria-pressed={sound}
      title={help}
      aria-description={globalMuted ? help : undefined}
      aria-keyshortcuts="M"
      aria-label={t('Звуки мини-игр', 'Mini-game sounds')}
      onClick={toggleSound}
    >
      <Icon aria-hidden size={21} />
    </button>
  )
}

export function Wallet({ entries, t }) {
  const now = performance.now()
  const { left, next, refund } = nextReward(entries || [], now)
  const seconds = useTime(next, now)
  const minutes = coinWindow / 60000
  return (
    <small className="wg-wallet" data-capped={left === 0 || undefined}>
      <img alt={t('Монеты', 'Coins')} src={coin} />
      {next ? (
        <>
          <span>
            {t('Доступно ', 'Available ')}
            <b>
              {left}/{coinLimit}
            </b>
          </span>
          <span>
            +{refund} {t('через', 'in')} <b>{formatTime(seconds)}</b>
          </span>
        </>
      ) : (
        <span
          className="wg-wallet-total"
          title={t('Общий лимит для всех игр', 'Shared across all games')}
        >
          {t(
            `До ${coinLimit} монет за ${minutes} минут`,
            `Up to ${coinLimit} coins every ${minutes} minutes`,
          )}
        </span>
      )}
    </small>
  )
}

function browse(e) {
  if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing || e.defaultPrevented) return
  const options = [...e.currentTarget.querySelectorAll('.wg-choice')]
  const current = options.indexOf(e.target)
  if (current < 0) return
  const nextRow = options.findIndex((b) => b.offsetTop !== options[0].offsetTop)
  const columns = nextRow === -1 ? options.length : nextRow
  const step = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: -columns,
    ArrowDown: columns,
    Home: -current,
    End: options.length - current - 1,
  }[e.key]
  if (step === undefined) return
  e.preventDefault()
  const next = current + step
  if (
    columns > 1 &&
    (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
    Math.floor(next / columns) !== Math.floor(current / columns)
  )
    return
  options[next]?.focus()
}

// Reuse the wallet or start slot while disconnected. A banner above
// the toolbar would push the bottom row off a small phone.
export function Connection({ status, socket, t }) {
  const wait = status === 'offline' || status === 'loading' || status === 'online'
  const expired = status === 'expired'
  const limit = status === 'limit'
  const label = expired
    ? t('Сеанс истёк. Обновить', 'Session ended. Reload')
    : limit
      ? t('Закройте одну из 8 вкладок и повторите', 'Close one of the 8 tabs and retry')
      : wait
        ? t('Ждём подключения…', 'Reconnecting…')
        : t('Нет связи. Повторить', 'Offline. Retry')
  if (wait)
    return (
      <span className="wg-network" role="status" title={label}>
        <WifiOff size={17} aria-hidden />
        <span>{t('Подключение…', 'Connecting…')}</span>
      </span>
    )
  return (
    <button
      type="button"
      className="wg-network"
      title={label}
      aria-label={label}
      onClick={() => (expired ? location.reload() : socket?.connect())}
    >
      <span>
        {expired
          ? t('Сеанс истёк', 'Session ended')
          : limit
            ? t('Закройте вкладку', 'Close a tab')
            : t('Нет связи', 'Offline')}
        <b>{expired ? t('Обновить', 'Reload') : t('Повторить', 'Retry')}</b>
      </span>
    </button>
  )
}

export function Modes({ t, medal, changeMode }) {
  const modeName = t('На медаль', 'Medal run')
  return (
    <div className="wg-modes" role="group" aria-label={t('Сложность', 'Difficulty')}>
      <button
        type="button"
        className="wg-normal"
        aria-pressed={!medal}
        onClick={() => changeMode(false)}
      >
        {t('Обычная', 'Normal')}
      </button>
      <button
        type="button"
        className="wg-medal"
        aria-pressed={medal}
        aria-label={modeName}
        title={t('Сыграть на медаль', 'Play for a medal')}
        onClick={() => changeMode(true)}
      >
        <MenuArt data-preview="medal" onLoad={displayed} src="/hud/medal1.webp" alt="" />
        {modeName}
      </button>
    </div>
  )
}

export function RankButton({ t, onClick }) {
  const label = t('Лидеры', 'Rankings')
  return (
    <button type="button" className="wg-rank-entry" onClick={onClick} title={label} aria-label={label}>
      <MenuArt
        alt=""
        width="31"
        height="31"
        data-preview="badge"
        onLoad={displayed}
        src="/hud/cup.webp"
      />
      <span>{label}</span>
    </button>
  )
}

export function Lobby({
  records = {},
  pad,
  togglePad,
  sound,
  globalMuted,
  toggleSound,
  medal,
  changeMode,
  openGuide,
  openRecords,
  openRanks,
  network,
  left,
  entries,
  t,
  online,
  play,
  lastKind,
}) {
  const medals = medalCount(records)
  const focus = useRef(lastKind || kinds[0])
  const help = t('Правила игр', 'Game rules')
  return (
    <>
      <SoundButton {...{ sound, globalMuted, toggleSound, t }} />
      <div className="wg-options">
        <Modes {...{ t, medal, changeMode }} />
        <button
          type="button"
          className="wg-help"
          aria-label={help}
          title={help}
          onClick={() => openGuide(focus.current)}
        >
          <MenuArt onLoad={displayed} src="/hud/book.webp" alt="" />
          <span>{t('Правила', 'Rules')}</span>
        </button>
        <PadSwitch {...{ pad, togglePad, t }} compact />
      </div>
      <div className="wg-lobby" onKeyDown={browse}>
        {kinds.map((kind) => {
          const name = title(kind, t)
          const subtitle = mission(kind, medal, t)
          const best = records[kind]?.[medal ? 'medal' : 'normal']
          const note = best ? t('Рекорд · ', 'Best · ') + recordLabel(kind, best, t) : undefined
          return (
            <button
              type="button"
              key={kind}
              data-kind={kind}
              className="wg-choice"
              disabled={!online}
              onFocus={() => {
                focus.current = kind
              }}
              onClick={() => play(kind)}
              title={note}
              aria-description={note}
            >
              <Preview kind={kind} className="wg-poster" />
              <span className="wg-caption">
                <strong>{name}</strong>
                <span>{subtitle}</span>
              </span>
              <b
                className="wg-gold"
                data-allowance={entries ? Math.min(left, arcade[kind].max) : undefined}
              >
                {!entries ? (
                  '…'
                ) : left ? (
                  <>
                    <img alt={t('Монеты', 'Coins')} src={coin} /> {t('до', 'up to')}{' '}
                    {Math.min(left, arcade[kind].max)}
                  </>
                ) : medal && !best ? (
                  t('За медаль', 'Medal run')
                ) : (
                  t('За рекорд', 'Records')
                )}
              </b>
              {records[kind]?.medal && (
                <span className="wg-won">
                  <MenuArt
                    onLoad={displayed}
                    src="/hud/medal1.webp"
                    alt={t('Медаль получена', 'Medal earned')}
                  />
                </span>
              )}
            </button>
          )
        })}
      </div>
      <div className="wg-lobby-footer">
        {network || <Wallet {...{ entries, t }} />}
        <button
          type="button"
          className="wg-trophies"
          onClick={openRecords}
          aria-description={t('Медали и награды за победы', 'Medals and rewards for wins')}
        >
          <MenuArt
            alt=""
            width="23"
            height="31"
            data-preview="medal"
            onLoad={displayed}
            src="/hud/medal1.webp"
          />
          <span>{t('Рекорды', 'Records')}</span>{' '}
          <b>
            {medals}/{kinds.length}
          </b>
        </button>
        <RankButton t={t} onClick={() => openRanks(focus.current)} />
      </div>
    </>
  )
}

// Match layout.css so hidden reminders never fetch artwork on small screens.
export const goalSpace = window.matchMedia('(min-width: 732px) and (min-height: 640px)')
export const Goal = React.memo(function Goal({ kind, medal, value, records, t }) {
  const [visible, setVisible] = useState(goalSpace.matches)
  useEffect(() => {
    const sync = () => setVisible(goalSpace.matches)
    goalSpace.addEventListener('change', sync)
    sync()
    return () => goalSpace.removeEventListener('change', sync)
  }, [])
  if (!visible) return null
  const best = records?.[kind]?.[medal ? 'medal' : 'normal']
  const { goal, moves, gifts } = rulesFor(kind, medal)
  const target = {
    snake: t('Соберите 10 смайликов', 'Collect 10 emotes'),
    catch: t(`Поймайте ${goal} из ${gifts}`, `Catch ${goal} of ${gifts}`),
    lights: t('Зажгите 3 гирлянды', 'Light all 3 boards'),
    memory: medal
      ? t(`8 пар за ${moves} ходов`, `8 pairs in ${moves} moves`)
      : t('Найдите все пары', 'Find all the pairs'),
    snow: medal
      ? t('Выиграйте с 8+ попаданиями', 'Win with 8+ hits')
      : t('Опередите соперника', 'Beat your rival'),
    match: t(`Наберите ${goal} очка`, `Score ${goal} points`),
  }[kind]
  return (
    <div className="wg-goal">
      <Preview kind={kind} />
      <strong>{target}</strong>
      {goal != null && (
        <div
          className="wg-progress"
          role="progressbar"
          aria-label={target}
          aria-valuenow={value}
          aria-valuemin={0}
          aria-valuemax={goal}
          style={{ '--done': value / goal }}
        />
      )}
      {(medal || best) && (
        <span>
          {medal && (
            <MenuArt
              data-preview="medal"
              onLoad={displayed}
              src="/hud/medal1.webp"
              alt={t('На медаль', 'Medal run')}
            />
          )}
          {best ? t('Рекорд · ', 'Best · ') + recordLabel(kind, best, t) : t('На медаль', 'Medal run')}
        </span>
      )}
    </div>
  )
})

export function BackButton({ t, playing, leave, back }) {
  const label = back ? t('Назад', 'Back') : t('Игры', 'Games')
  return (
    <button
      type="button"
      className="btn soft wg-back-button"
      aria-label={label}
      title={
        playing
          ? t('Выйти из партии без награды', 'Leave without a reward')
          : back
            ? label
            : t('К играм', 'Back to games')
      }
      onClick={leave}
    >
      <ArrowLeft size={20} /> <span>{label}</span>
    </button>
  )
}

export function Guide({ kind, openGuide, leave, play, medal, records = {}, t, network, left }) {
  const guide = useRef(null)
  const index = kinds.indexOf(kind)
  const record = records[kind]?.[medal ? 'medal' : 'normal']
  const rows = howTo(kind, medal, t)
  const change = (by) => openGuide(kinds[(index + by + kinds.length) % kinds.length])
  useEffect(() => {
    const dialog = guide.current.closest('.dialog')
    const key = (e) => {
      if (e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault()
        change(e.key === 'ArrowRight' ? 1 : -1)
      }
    }
    dialog.addEventListener('keydown', key)
    return () => dialog.removeEventListener('keydown', key)
  }, [kind])
  useEffect(() => {
    const sheet = guide.current
    if (document.activeElement === document.body) {
      const target =
        sheet.querySelector('.wg-guide-play') ??
        sheet.closest('.dialog').querySelector('.wg-back-button')
      target?.focus({ preventScroll: true })
    }
    sheet.closest('.dialog').scrollTop = 0
  }, [kind])
  return (
    <>
      <div className="wg-bar">
        <BackButton {...{ t, leave }} />
        <strong>{t('Правила', 'Rules')}</strong>
        <span className="wg-guide-index">
          {index + 1} / {kinds.length}
        </span>
      </div>
      <div className="wg-guide" ref={guide} data-kind={kind}>
        <div className="wg-guide-head">
          <button
            className="btn soft"
            aria-label={t('Предыдущая игра', 'Previous game')}
            onClick={() => change(-1)}
          >
            <ChevronLeft />
          </button>
          <span aria-live="polite">
            <Preview kind={kind} />
            <span>
              <strong>{title(kind, t)}</strong>
              <small>{medal ? t('На медаль', 'Medal run') : t('Обычная', 'Normal')}</small>
            </span>
          </span>
          <button
            className="btn soft"
            aria-label={t('Следующая игра', 'Next game')}
            onClick={() => change(1)}
          >
            <ChevronRight />
          </button>
        </div>
        <div className="wg-guide-copy" key={kind}>
          <ul>
            {rows.map(([art, copy]) => (
              <li key={art}>
                <MenuArt
                  key={art}
                  data-preview={art === 'game4' ? 'match' : 'rule-' + art}
                  src={rulePicture(art)}
                  onLoad={displayed}
                  alt=""
                />
                <span>{copy}</span>
              </li>
            ))}
          </ul>
          {kind !== 'snake' && kind !== 'catch' && (
            <small>
              <span className="wg-guide-keys">
                {t(
                  'Выберите клетку стрелками или WASD. Нажмите Enter или пробел.',
                  'Move with arrows or WASD. Press Enter or Space to select.',
                )}
              </span>
              <span className="wg-guide-keys-short">
                {t('Стрелки / WASD · Enter / пробел', 'Arrows / WASD · Enter / Space')}
              </span>
            </small>
          )}
        </div>
        <div className="wg-guide-go">
          {network || (
            <>
              {left < arcade[kind].max ? (
                <small className="wg-guide-limit">
                  {left
                    ? t(
                        `До ${left} из ${arcade[kind].max} монет`,
                        `Up to ${left} of ${arcade[kind].max} coins`,
                      )
                    : t('Лимит монет исчерпан', 'Coin limit reached')}
                </small>
              ) : (
                record && (
                  <small>
                    {t('Рекорд · ', 'Best · ')}
                    {recordLabel(kind, record, t)}
                  </small>
                )
              )}
              <button type="button" className="btn wg-guide-play" onClick={() => play(kind)}>
                <Play size={16} fill="currentColor" />
                {left
                  ? t('Играть', 'Play')
                  : medal && !record
                    ? t('За медаль', 'Medal run')
                    : t('За рекорд', 'For a record')}
              </button>
            </>
          )}
        </div>
      </div>
    </>
  )
}
