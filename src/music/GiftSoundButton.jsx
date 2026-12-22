import { Volume2, VolumeX } from 'lucide-react'
import './gift-sounds.css'

export function GiftSoundButton({ t, enabled, toggle }) {
  const Icon = enabled ? Volume2 : VolumeX
  return (
    <button
      type="button"
      className="gift-sound"
      aria-label={t('Звуки подарков и лотереи', 'Gift and lottery sounds')}
      aria-pressed={enabled}
      title={
        enabled
          ? t('Выключить звуки подарков и лотереи', 'Mute gift and lottery sounds')
          : t('Включить звуки подарков и лотереи', 'Unmute gift and lottery sounds')
      }
      onClick={toggle}
    >
      <Icon aria-hidden="true" size={21} strokeWidth={2.5} />
    </button>
  )
}
