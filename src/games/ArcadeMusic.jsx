import React, { useLayoutEffect, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import note from './previews/music-note.webp?inline'
import { createArcadeMusic } from '../music/arcadeMusic'

// Session-only positions also survive closing and reopening the arcade.
const positions = new Map()

export function useArcadeMusic(host) {
  const [, refresh] = useState(0)
  const [music] = useState(() =>
    createArcadeMusic({ host, positions, notify: () => refresh((n) => n + 1) }),
  )
  useLayoutEffect(() => {
    document.addEventListener('visibilitychange', music.visibility)
    window.addEventListener('pagehide', music.leave)
    return () => {
      document.removeEventListener('visibilitychange', music.visibility)
      window.removeEventListener('pagehide', music.leave)
      music.leave()
    }
  }, [music])
  return music
}

export function ArcadeMusicButton({ music, t, lightKeys = false }) {
  const shortcut = lightKeys ? 'Shift+N' : 'N'
  const status = music.getStatus()
  const enabled = !['off', 'error'].includes(status)
  const label = t('Музыка мини-игр', 'Mini-game music')
  const description = {
    off: t('Включить музыку мини-игр', 'Enable mini-game music'),
    ready: t('Музыка начнётся вместе с игрой. Выключить', 'Music starts with the game. Turn off'),
    loading: t('Загружаем музыку. Выключить', 'Loading music. Turn off'),
    playing: t('Выключить музыку мини-игр', 'Turn off mini-game music'),
    paused: t('Музыка на паузе. Выключить', 'Music paused. Turn off'),
    error: t('Не удалось включить музыку. Повторить', 'Couldn’t play music. Retry'),
    unavailable: t('В этой игре пока нет музыки. Выключить', 'No music for this game yet. Turn off'),
  }[status]
  return (
    <button
      type="button"
      className="wg-music"
      aria-label={label}
      aria-description={description}
      aria-keyshortcuts={shortcut}
      aria-pressed={enabled}
      aria-busy={status === 'loading'}
      data-state={status}
      title={description + ' (' + shortcut + ')'}
      onClick={music.toggle}
    >
      {status === 'error' ? (
        <TriangleAlert size={20} aria-hidden />
      ) : (
        <img width="23" height="23" src={note} alt="" draggable="false" />
      )}
    </button>
  )
}
