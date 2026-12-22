import { useEffect, useEffectEvent } from 'react'
import { LoaderCircle, Music, Pause, SkipForward } from 'lucide-react'
import { useMusic } from './useMusic'
import { pulseMs } from './tracks'
import './music.css'

export default function MusicButton({ t, notify }) {
  const { on, loading, toggle, error, track, next } = useMusic(t)
  const label = on ? t('Выключить музыку', 'Pause music') : t('Включить музыку', 'Play music')
  const skip = t('Следующий трек', 'Next track')
  const title = track && !error ? t(track.ru, track.en) : ''
  const Icon = loading ? LoaderCircle : on ? Pause : Music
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
        className="glass music-toggle"
        aria-label={label}
        aria-description={title || undefined}
        title={title ? label + ' · ' + title : label}
        aria-pressed={on}
        aria-busy={loading}
        onClick={toggle}
      >
        <Icon aria-hidden="true" size={23} strokeWidth={2.4} />
        {on && <span>{title}</span>}
      </button>
      {on && (
        <button type="button" className="glass music-next" aria-label={skip} title={skip} onClick={next}>
          <SkipForward aria-hidden="true" size={20} strokeWidth={2.3} />
        </button>
      )}
    </div>
  )
}
