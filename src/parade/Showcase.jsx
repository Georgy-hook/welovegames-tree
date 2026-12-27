import React, { useState } from 'react'
import { ArrowLeft, Play, Shuffle } from 'lucide-react'
import { sceneCover, scenes, smallCover } from './catalog.js'
import { previewCast } from './program.js'
import './showcase.css'

const actors = [...new Set(scenes.map((scene) => scene.actor))]
const seconds = { ru: new Intl.NumberFormat('ru'), en: new Intl.NumberFormat('en') }
const intervals = { off: '', rare: '60–110', normal: '24–46', often: '8–17' }

export default function Showcase({ ctx }) {
  const { t, lang, open, reduced, paradeMode, setParadeMode, playScene } = ctx
  const [actor, setActor] = useState('')
  const visible = actor ? scenes.filter((scene) => scene.actor === actor) : scenes
  const names = {
    santa: t('Санта', 'Santa'),
    rabbit: t('Заяц', 'Rabbit'),
    elf: t('Эльф', 'Elf'),
    penguin: t('Пингвин', 'Penguin'),
    fox: t('Лиса', 'Fox'),
    cat: t('Котёнок', 'Kitten'),
    flamingo: t('Фламинго', 'Flamingo'),
    keeper: t('Хранитель', 'Keeper'),
    georgy: t('Георгий', 'Georgy'),
    airmail: t('Авиапочта', 'Air mail'),
    wind: t('Ветер', 'Wind'),
  }
  const groupButtons = ['duet', 'trio'].map((mode) => {
    const cast = previewCast(mode, actor)
    const label = mode === 'duet' ? t('Дуэт', 'Duet') : t('Трио', 'Trio')
    const tip = !cast
      ? t(
          'Георгию на облаке нужно больше места. Подойдёт дуэт с ветром.',
          'Georgy needs more room on his cloud. Try a duet with the wind.',
        )
      : !actor && mode === 'duet'
        ? t('Самолёт и гость на поляне', 'A plane and a visitor in the clearing')
        : cast.map((id) => names[scenes.find((s) => s.id === id).actor]).join(' + ')
    return (
      <button
        key={mode}
        type="button"
        className="btn soft"
        data-scene={mode}
        disabled={reduced || !cast}
        title={tip}
        aria-label={label + ' · ' + tip}
        onClick={() => playScene(mode, actor)}
      >
        {label}
      </button>
    )
  })
  const modes = {
    off: t('Выкл.', 'Off'),
    rare: t('Редко', 'Rarely'),
    normal: t('Обычно', 'Normal'),
    often: t('Часто', 'Often'),
  }
  const pause = (mode) =>
    intervals[mode]
      ? t('Пауза ' + intervals[mode] + ' с', intervals[mode] + ' s between scenes')
      : t('Только вручную', 'Manual only')

  return (
    <div className="scene-showcase">
      <div className="scene-controls">
        <div className="scene-actions">
          <button
            type="button"
            className="btn soft"
            aria-label={t('Меню', 'Menu')}
            title={t('Меню', 'Menu')}
            onClick={() => open('menu')}
          >
            <ArrowLeft size={18} aria-hidden /> <span>{t('Меню', 'Menu')}</span>
          </button>
          <button
            type="button"
            className="btn soft"
            data-scene="random"
            disabled={reduced || !scenes.length}
            onClick={() => playScene('random')}
          >
            <Shuffle size={18} aria-hidden />
            {actor ? t('Случайная из всех', 'Random from all') : t('Случайная', 'Random')}
          </button>
          {groupButtons}
          <button
            type="button"
            className="btn"
            data-scene="playlist"
            disabled={reduced || !scenes.length}
            onClick={() => playScene('playlist')}
          >
            <Play size={16} aria-hidden fill="currentColor" />
            {t('Смотреть подряд', 'Play all')}
          </button>
        </div>

        {actor === 'georgy' && !reduced && (
          <small className="scene-group-note">
            {t(
              'Георгий летит на облаке. В дуэте ему помогает ветер.',
              'Georgy rides a cloud. The wind joins him for a duet.',
            )}
          </small>
        )}
        {reduced && (
          <p className="scene-paused" role="status">
            {ctx.systemReduced
              ? t(
                  'Система ограничивает движение. Проверьте настройки устройства и раздел «Меню → Анимации».',
                  'Your device limits motion. Check your device settings and Menu → Animations.',
                )
              : t(
                  'Чтобы смотреть сценки, включите «Меню → Анимации».',
                  'To watch scenes, turn on Menu → Animations.',
                )}
          </p>
        )}

        <div className="scene-heading">
          <h3 id="scene-auto">{t('Автопоказ', 'Autoplay')}</h3>
          <small aria-live="polite">{pause(paradeMode)}</small>
        </div>
        <div className="switch scene-modes" role="group" aria-labelledby="scene-auto">
          {Object.keys(modes).map((mode) => (
            <button
              type="button"
              key={mode}
              data-mode={mode}
              aria-pressed={mode === paradeMode}
              title={pause(mode)}
              onClick={() => setParadeMode(mode)}
            >
              {modes[mode]}
            </button>
          ))}
        </div>

        {!reduced && (
          <small className="scene-group-note">
            {actor === 'wind'
              ? t(
                  'Нажмите на пустое место на поляне, чтобы поднять снежный вихрь.',
                  'Tap a clear spot to stir up a swirl of snow.',
                )
              : t(
                  'Нажимайте на героев и предметы во время сценки. У каждого своя реакция.',
                  'Tap the characters and props during a scene. Each responds in its own way.',
                )}
          </small>
        )}
        <div className="scene-heading">
          <h3 aria-live="polite">
            {t('Сценки', 'Scenes')} <span>{visible.length}</span>
          </h3>
          <select
            value={actor}
            onChange={(e) => {
              setActor(e.target.value)
              // A landscape filter can stay in view when the list is scrolled to its last row.
              const dialog = e.currentTarget.closest('.dialog')
              if (dialog) dialog.scrollTop = 0
            }}
            aria-label={t('Персонаж', 'Character')}
          >
            <option value="">{t('Все персонажи', 'All characters')}</option>
            {actors.map((key) => (
              <option key={key} value={key}>
                {names[key] ?? key}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="scene-catalog" role="group" aria-label={t('Выбрать сценку', 'Choose a scene')}>
        {visible.map((scene) => (
          <button
            type="button"
            key={scene.id}
            data-scene={scene.id}
            disabled={reduced}
            onClick={() => playScene(scene.id)}
          >
            <img
              width="48"
              height="48"
              alt=""
              loading="lazy"
              decoding="async"
              fetchPriority="low"
              srcSet={
                smallCover(scene)
                  ? smallCover(scene) + ' 1x, ' + smallCover(scene) + ' 3x, ' + sceneCover(scene) + ' 4x'
                  : undefined
              }
              src={sceneCover(scene)}
              onError={(e) => {
                if (e.currentTarget.hasAttribute('srcset')) {
                  e.currentTarget.removeAttribute('srcset')
                  return
                }
                if (e.currentTarget.getAttribute('src') !== '/art/snow.webp')
                  e.currentTarget.src = '/art/snow.webp'
              }}
            />
            <span>
              <strong>{scene[lang] ?? scene.en}</strong>
              <small>
                {names[scene.actor] ?? scene.actor} · {seconds[lang].format(scene.duration / 1000)}{' '}
                {t('с', 's')}
              </small>
              {scene.toy && (
                <small>
                  {t(
                    'Повесьте шарик с краю на нижней ветке. Если котёнок не дотянется, он поиграет со своим.',
                    'Hang a bauble at the tip of a low branch. If it’s out of reach, the kitten will play with its own.',
                  )}
                </small>
              )}
            </span>
            <Play size={16} aria-hidden fill="currentColor" />
          </button>
        ))}
      </div>
    </div>
  )
}
