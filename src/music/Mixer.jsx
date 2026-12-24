import { ArrowLeft, SlidersHorizontal, Volume2, VolumeX, Music2, Snowflake } from 'lucide-react'
import { useEffects } from './useEffects.js'
import { setMix } from './mix.js'
import { playFx } from './effects.js'
import './mixer.css'

export function MixerButton({ t, onClick, active }) {
  const label = t('Настройки звука', 'Sound settings')
  return (
    <button
      type="button"
      className="mixer-button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={active}
    >
      <SlidersHorizontal size={21} aria-hidden="true" />
    </button>
  )
}

export function Mixer({ t, back, fromLibrary = false }) {
  const { enabled, setEnabled, music, effects, scenes } = useEffects()
  const speaker = enabled ? <Volume2 size={21} /> : <VolumeX size={21} />
  function switchRow(text, icon, checked, onChange, disabled = false) {
    return (
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        className="fx-switch"
        disabled={disabled}
        onClick={onChange}
      >
        {icon}
        <span>{text}</span>
        <i aria-hidden="true" />
      </button>
    )
  }
  function level(key, text, value, icon) {
    const fx = key === 'effects'
    const sample = () => {
      if (fx) playFx('glass', { volume: 0.74 })
    }
    return (
      <label className="fx-fader">
        <span>
          {icon}
          {text}
        </span>
        <b aria-hidden="true">{value}%</b>
        <input
          type="range"
          min={fx ? 0 : 1}
          max="100"
          step="1"
          value={value}
          aria-valuetext={value + '%'}
          onChange={(event) => setMix(key, event.target.valueAsNumber)}
          onPointerUp={sample}
          onKeyUp={(e) => {
            if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') sample()
          }}
        />
      </label>
    )
  }
  return (
    <div className="fx-mixer">
      {switchRow(t('Все эффекты', 'All effects'), speaker, enabled, () => setEnabled(!enabled))}
      {level('effects', t('Громкость эффектов', 'Effects volume'), enabled ? effects : 0)}
      {switchRow(
        t('Зимние сценки', 'Winter scenes'),
        <Snowflake size={20} />,
        scenes && enabled,
        () => {
          setMix('scenes', !scenes)
          if (!scenes) playFx('step', { scope: 'scene' })
        },
        !enabled,
      )}
      {level('music', t('Музыка', 'Music'), music, <Music2 size={19} />)}
      <p>
        {t(
          'Музыка граммофона и мини-игр включается отдельно. При выигрыше она ненадолго становится тише.',
          'The gramophone and mini-games have separate play buttons. Music softens briefly when you win.',
        )}
      </p>
      <button className="fx-back" type="button" onClick={back}>
        <ArrowLeft size={17} />
        {fromLibrary ? t('К пластинкам', 'To playlist') : t('В меню', 'To menu')}
      </button>
    </div>
  )
}
