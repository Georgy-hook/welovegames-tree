import { useLayoutEffect, useRef } from 'react'
import { ArrowLeft, SlidersHorizontal, Volume2, VolumeX } from 'lucide-react'
import SettingToggle from '../SettingToggle'
import { useMix } from './useEffects.js'
import { channels, getMix, setChannelEnabled, setMix } from './mix.js'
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
      {active == null ? (
        <img src="/music/art/gramophone.webp" alt="" draggable={false} />
      ) : (
        <SlidersHorizontal size={21} aria-hidden="true" />
      )}
    </button>
  )
}

const samples = { ui: 'tap', tree: 'glass', arcade: 'card', scene: 'step' }

function preview(key) {
  if (key === 'music') return
  const mix = getMix()
  const scope = key === 'effects' ? channels.find((channel) => mix[channel]) : key
  if (scope && mix.enabled && mix[scope]) playFx(samples[scope], { scope })
}

function Fader({ name, label, value, icon }) {
  const min = name === 'music' ? 1 : 0
  const fill = (value - min) / (100 - min)
  return (
    <label className="fx-fader">
      {icon && (
        <span className="fx-name" aria-hidden="true">
          <img src={icon} width="28" height="28" alt="" />
          {label}
          <b>{value}%</b>
        </span>
      )}
      <span className="fx-rail" style={{ '--fill': fill }}>
        <i aria-hidden="true" />
        <input
          type="range"
          data-level={name}
          min={min}
          max="100"
          step="1"
          value={value}
          aria-label={label}
          aria-valuetext={value + '%'}
          onChange={(event) => setMix(name, event.target.valueAsNumber)}
          onPointerUp={() => preview(name)}
          onKeyUp={({ key }) => {
            if (key.startsWith('Arrow') || ['Home', 'End', 'PageUp', 'PageDown'].includes(key))
              preview(name)
          }}
        />
      </span>
    </label>
  )
}

export function Mixer({ t, back, fromLibrary = false }) {
  const panel = useRef(null)
  const mix = useMix()
  const { enabled, music, effects } = mix
  const groups = [
    ['ui', t('Интерфейс', 'Interface'), 'menu'],
    ['tree', t('Ёлка', 'Tree'), 'my-tree'],
    ['arcade', t('Мини-игры', 'Mini-games'), 'games'],
    ['scene', t('Зимние сценки', 'Winter scenes'), 'snow'],
  ]
  useLayoutEffect(() => {
    const el = panel.current
    const resize = new ResizeObserver(() => {
      el.querySelector(':focus-visible')?.scrollIntoView({ block: 'nearest' })
    })
    resize.observe(el.parentElement)
    return () => resize.disconnect()
  }, [])
  return (
    <div className="fx-mixer" ref={panel} data-quiet={!enabled || undefined}>
      <div className="fx-panel fx-master">
        <SettingToggle
          icon={enabled ? <Volume2 size={24} /> : <VolumeX size={24} />}
          role="switch"
          aria-checked={enabled}
          className="fx-switch"
          onClick={() => setMix('enabled', !enabled)}
        >
          {t('Все эффекты', 'All effects')}
          <b aria-hidden="true">{enabled ? effects : 0}%</b>
        </SettingToggle>
        <Fader
          name="effects"
          label={t('Громкость эффектов', 'Effects volume')}
          value={enabled ? effects : 0}
        />
      </div>
      <div className="fx-groups" role="group" aria-label={t('Группы эффектов', 'Effect groups')}>
        {groups.map(([name, label, icon]) => (
          <div className="fx-channel" data-channel={name} key={name}>
            <Fader name={name} label={label} value={mix[name]} icon={'/hud/' + icon + '.webp'} />
            <button
              type="button"
              className="fx-mute"
              role="switch"
              aria-checked={mix[name] > 0}
              aria-label={label}
              title={mix[name] ? t('Выключить звук', 'Mute') : t('Вернуть звук', 'Unmute')}
              onClick={() => {
                setChannelEnabled(name, !mix[name])
                if (!mix[name]) preview(name)
              }}
            >
              {mix[name] ? <Volume2 size={20} /> : <VolumeX size={20} />}
            </button>
          </div>
        ))}
      </div>
      <p>
        {enabled
          ? t(
              'Общий уровень влияет на все группы. Нажмите на динамик, чтобы выключить группу или вернуть её громкость.',
              'The main slider sets the volume for all groups. Tap a speaker to mute or restore a group.',
            )
          : t(
              'Все эффекты выключены. Можно настроить группы в тишине.',
              'All effects are muted. You can still adjust each group.',
            )}
      </p>
      <div className="fx-panel fx-music">
        <Fader
          name="music"
          label={t('Музыка', 'Music')}
          value={music}
          icon="/music/art/gramophone.webp"
        />
      </div>
      <p>
        {t(
          'Музыку можно включить в граммофоне и мини-играх. При выигрыше она ненадолго стихает.',
          'Start music in the gramophone or a mini-game. It softens briefly when you win.',
        )}
      </p>
      <button className="fx-back" type="button" onClick={back}>
        <ArrowLeft size={17} />
        {fromLibrary ? t('К пластинкам', 'To playlist') : t('В меню', 'To menu')}
      </button>
    </div>
  )
}
