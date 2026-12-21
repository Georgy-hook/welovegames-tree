import { useEffect, useEffectEvent } from 'react'
import { LoaderCircle, Music, Pause } from 'lucide-react'
import { useMusic } from './useMusic'
import './music.css'

export default function MusicButton({ t, notify }) {
  const { on, loading, toggle, error } = useMusic()
  const label = on ? t('Выключить музыку', 'Pause music') : t('Включить музыку', 'Play music')
  const Icon = loading ? LoaderCircle : on ? Pause : Music
  const reportFailure = useEffectEvent(() =>
    notify(t('Музыка не запустилась. Нажмите ещё раз.', 'Music couldn’t start. Tap again to retry.')),
  )
  useEffect(() => {
    if (error) return reportFailure()
  }, [error])

  return (
    <button
      type="button"
      className="glass music-toggle"
      aria-label={label}
      title={label}
      aria-pressed={on}
      aria-busy={loading}
      onClick={toggle}
    >
      <Icon aria-hidden="true" size={23} strokeWidth={2.4} />
    </button>
  )
}
