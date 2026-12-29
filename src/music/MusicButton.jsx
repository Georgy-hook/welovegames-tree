import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { CloseIcon, FlipIcon } from '../FlipIcon'
import { tracks, pulseMs } from './tracks'
import './music.css'
import { Mixer, MixerButton } from './Mixer'

function art(name) {
  return '/music/art/' + name + '.webp'
}

function lengthOf({ seconds }) {
  return Math.round(seconds)
}
const minutes = Math.round(tracks.reduce((sum, item) => sum + item.seconds, 0) / 60)

function time(seconds) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

// Only the open dialog listens to playback time. The tree and HUD stay idle.
function Playhead({ audioRef, track, t }) {
  const [seconds, seek] = useState(0)
  const total = lengthOf(track)
  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return
    const read = () => seek(Math.floor(audio.currentTime))
    read()
    audio.addEventListener('timeupdate', read)
    return () => audio.removeEventListener('timeupdate', read)
  }, [audioRef])
  return (
    <div className="music-time">
      <span>{time(seconds)}</span>
      <input
        type="range"
        min="0"
        max={total}
        value={seconds}
        aria-label={t('Позиция в треке', 'Seek in track')}
        aria-valuetext={time(seconds)}
        onChange={(event) => {
          const audio = audioRef.current
          if (!Number.isFinite(audio?.duration)) return
          const at = event.target.valueAsNumber
          audio.currentTime = Math.min(at, audio.duration - 0.1)
          seek(at)
        }}
      />
      <span>{time(total)}</span>
    </div>
  )
}

function Library({ player, t, title, label, skip, album, close }) {
  const dialog = useRef(null)
  const listView = useRef(null)
  const [mixing, setMixing] = useState(false)
  const heading = mixing ? t('Звук', 'Sound') : album
  const { track, on, loading, error, audioRef, toggle, next, select } = player
  const current = !error && track
  function dismiss() {
    dialog.current.close()
    close()
  }
  function toggleMixer() {
    if (!mixing) {
      const list = dialog.current.querySelector('.music-list')
      listView.current = { top: list.scrollTop, height: list.clientHeight }
    }
    setMixing(!mixing)
  }
  useLayoutEffect(() => {
    if (mixing) return
    const el = dialog.current
    if (!el.open) el.showModal()
    else el.querySelector('.mixer-button').focus({ preventScroll: true })
    const list = el.querySelector('.music-list')
    list.scrollTop = listView.current?.top ?? 0
    let height = listView.current?.height
    const resize = new ResizeObserver(() => {
      if (height === list.clientHeight) return
      height = list.clientHeight
      const song = list.querySelector(':focus-visible') ?? list.querySelector('[aria-current]')
      song?.scrollIntoView({ block: 'nearest' })
    })
    resize.observe(list)
    return () => resize.disconnect()
  }, [mixing])
  return (
    <dialog
      className="music-dialog"
      aria-label={heading}
      ref={dialog}
      onCancel={(event) => {
        event.preventDefault()
        dismiss()
      }}
      onKeyDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        if (event.target !== dialog.current) return
        const rect = dialog.current.getBoundingClientRect()
        if (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        )
          dismiss()
      }}
    >
      <div className="music-heading">
        <MixerButton t={t} active={mixing} onClick={toggleMixer} />
        <h2>{heading}</h2>
        <button
          className="music-close"
          type="button"
          aria-label={t('Закрыть', 'Close')}
          onClick={dismiss}
        >
          <CloseIcon />
        </button>
      </div>
      {mixing ? (
        <Mixer t={t} back={toggleMixer} fromLibrary />
      ) : (
        <div className="music-desk">
          <div className="music-deck" data-playing={on && !loading}>
            <div className="music-sleeve" key={current?.id} aria-hidden="true">
              <img className="music-disc" src={art('vinyl')} alt="" />
              <img
                className="music-cover"
                src={art(current ? current.id : 'gramophone')}
                alt=""
                data-art={current ? 'cover' : 'horn'}
              />
            </div>
            <div className="music-info">
              <strong aria-live="polite" aria-atomic="true">
                {error
                  ? t('Не удалось включить музыку', 'Couldn’t play music')
                  : title || t('10 треков · ' + minutes + ' мин', '10 tracks · ' + minutes + ' min')}
              </strong>
              {current ? (
                <Playhead audioRef={audioRef} track={current} t={t} key={current.id} />
              ) : (
                <p>
                  {error
                    ? t('Попробуйте ещё раз', 'Try again')
                    : t('Выберите трек или включите случайный', 'Pick a song or let it shuffle')}
                </p>
              )}
            </div>
            <div className="music-controls">
              <button
                type="button"
                className="music-play"
                onClick={toggle}
                aria-label={label}
                aria-pressed={on}
                aria-busy={loading}
                title={label}
              >
                <FlipIcon
                  key={String(on)}
                  name={on ? 'pause' : 'play'}
                  src={art(on ? 'pause' : 'play')}
                />
              </button>
              <button type="button" className="music-skip" onClick={next} aria-label={skip} title={skip}>
                <FlipIcon name="next" src={art('next')} />
              </button>
            </div>
          </div>
          <div className="music-list" role="group" aria-label={t('Плейлист', 'Playlist')}>
            {tracks.map((item) => {
              const active = item === current
              const action = active && on ? t('Пауза', 'Pause') : t('Слушать', 'Play')
              return (
                <button
                  type="button"
                  className="music-song"
                  data-track={item.id}
                  key={item.id}
                  aria-current={active || undefined}
                  aria-label={action + ' · ' + t(item.ru, item.en)}
                  onClick={() => select(item)}
                >
                  <img alt="" src={art(item.id)} />
                  <span>{t(item.ru, item.en)}</span>
                  {active && <img alt="" className="music-current" src={art(on ? 'pause' : 'play')} />}
                  <time dateTime={'PT' + lengthOf(item) + 'S'}>{time(lengthOf(item))}</time>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </dialog>
  )
}

export default function MusicButton({ player, t, notify }) {
  const { on, loading, toggle, error, track, next } = player
  const [open, show] = useState(false)
  const label = on ? t('Выключить музыку', 'Pause music') : t('Включить музыку', 'Play music')
  const skip = t('Следующий трек', 'Next track')
  const playlist = t('Открыть плейлист', 'Open playlist')
  const title = track && !error ? t(track.ru, track.en) : ''
  const album = t('Новогодний джаз', 'Holiday jazz')
  const reportFailure = useEffectEvent(() =>
    notify(t('Музыка не запустилась. Нажмите ещё раз.', 'Music couldn’t start. Tap again to retry.')),
  )
  useEffect(() => {
    if (error) return reportFailure()
  }, [error])

  return (
    <div className="soundtrack" style={track ? { '--pulse-time': pulseMs(track) + 'ms' } : undefined}>
      <button
        type="button"
        className="music-toggle"
        aria-label={label}
        aria-description={title || album}
        aria-pressed={on}
        aria-busy={loading}
        onClick={toggle}
      >
        <span className="music-radio">
          <FlipIcon name="radio" src={art('radio')} />
          <FlipIcon key={String(on)} name={on ? 'pause' : 'play'} src={art(on ? 'pause' : 'play')} />
        </span>
        <span className="music-title" aria-hidden="true">
          <span>{title || album}</span>
        </span>
      </button>
      <button
        type="button"
        className="music-library"
        aria-label={playlist}
        title={playlist}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => show(true)}
      >
        <FlipIcon name="list" src={art('list')} />
      </button>
      {on && (
        <button type="button" className="music-next" aria-label={skip} title={skip} onClick={next}>
          <FlipIcon name="next" src={art('next')} />
        </button>
      )}
      {open && <Library {...{ player, t, title, label, skip, album }} close={() => show(false)} />}
    </div>
  )
}
