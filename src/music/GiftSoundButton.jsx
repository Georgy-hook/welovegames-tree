import { Volume2, VolumeX } from 'lucide-react'
import './gift-sounds.css'

export function GiftSoundButton({ t, enabled, toggle }) {
  const Icon = enabled ? Volume2 : VolumeX
  return (
    <button
      type="button"
      className="gift-sound"
      aria-label={t('Звуки подарков', 'Gift sounds')}
      aria-pressed={enabled}
      title={
        enabled
          ? t('Выключить звуки подарков', 'Mute gift sounds')
          : t('Включить звуки подарков', 'Unmute gift sounds')
      }
      onClick={toggle}
    >
      <Icon aria-hidden="true" size={21} strokeWidth={2.5} />
    </button>
  )
}
