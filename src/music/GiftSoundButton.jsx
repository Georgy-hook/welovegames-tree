import { Volume2, VolumeX } from 'lucide-react'
import './gift-sounds.css'

export function GiftSoundButton({ t, enabled, toggle }) {
  const Icon = enabled ? Volume2 : VolumeX
  return (
    <button
      type="button"
      className="gift-sound"
      aria-label={t('Звуковые эффекты', 'Sound effects')}
      aria-pressed={enabled}
      title={
        enabled
          ? t('Выключить все эффекты', 'Mute all effects')
          : t('Включить все эффекты', 'Enable all effects')
      }
      onClick={toggle}
    >
      <Icon aria-hidden="true" size={21} strokeWidth={2.5} />
    </button>
  )
}
