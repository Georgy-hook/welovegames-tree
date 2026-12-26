import React, { useState } from 'react'
import { discoveryKeys, discoveryCount, hasDiscovery } from '../../shared/discoveries.mjs'
import { clearingStatus, lanterns } from '../../shared/clearing.mjs'
import TinselSwatch from '../tree/TinselSwatch'
import { DEFAULT_TINSEL, tinselByKey } from '../../shared/tinsels.mjs'
import './album.css'

const duck = '/guide/duck.webp'
const badge = 'badge'

function clues(t) {
  return {
    feed: {
      art: 'food',
      title: t('Первые 10 см', 'First 10 cm'),
      question: t(
        'Один пакетик на две ёлки. Что в нём?',
        'One little bag helps two trees grow. What’s inside?',
      ),
      hint: t(
        'Нажми «Подкормить» под ёлкой. Обе ёлки сразу подрастут.',
        'Tap Feed below your tree. Both trees will grow.',
      ),
      action: t('К ёлке', 'My tree'),
    },
    place: {
      art: 'heart-toy',
      title: t('Моя ветка', 'My branch'),
      question: t(
        'Где на ёлке поселится твой любимый смайлик?',
        'Which branch would your favorite emote pick?',
      ),
      hint: t(
        'Выбери игрушку в рюкзаке, нажми «Повесить на ёлку» и укажи свободную ветку.',
        'Pick an ornament in your bag, tap Hang on tree and choose a free branch.',
      ),
      action: t('В рюкзак', 'Open bag'),
    },
    shape: {
      art: 'baubles/drop',
      title: t('С сюрпризом', 'A little twist'),
      question: t('Кто сказал, что все игрушки круглые?', 'Who says ornaments have to be round?'),
      hint: t(
        'Перед тем как повесить игрушку, нажми «Форма» и смени «Оригинал» на каплю или звезду.',
        'Before hanging an ornament, tap Shape and change Original to Star or Teardrop.',
      ),
      action: t('В рюкзак', 'Open bag'),
    },
    tinsel: {
      title: t('Серпантин', 'All wrapped up'),
      question: t(
        'Что вьётся вокруг ёлки от макушки до нижних веток?',
        'What can wrap around a tree from tip to trunk?',
      ),
      hint: t(
        'Развесь мишуру хотя бы в один оборот и нажми «Сохранить».',
        'Wrap the tree in at least one turn of tinsel and tap Save.',
      ),
      action: t('К мишуре', 'Try tinsel'),
    },
    gift: {
      art: 'gift',
      title: t('Раз в час', 'On the hour'),
      question: t(
        'Что появляется каждый час и помещается в рюкзак?',
        'What arrives every hour and fits in your bag?',
      ),
      hint: t(
        'Забери бесплатную игрушку по кнопке с подарком на поляне.',
        'Tap the gift in the clearing to collect your free ornament.',
      ),
      action: t('На поляну', 'To the tree'),
    },
    arcade: {
      art: 'games',
      title: t('Первый рекорд', 'First record'),
      question: t(
        'Знаешь, где можно ловить Утю и ставить рекорды?',
        'Where can you catch Ducky and set a high score?',
      ),
      hint: t(
        'Выиграй в любой мини-игре в обычном режиме. Первая победа уже рекорд!',
        'Win a round in any mini-game in normal mode. Your first win sets a record!',
      ),
      action: t('Мини-игры', 'Mini-games'),
    },
    together: {
      art: 'forest',
      title: t('Всем чатом', 'All together'),
      question: t(
        'Как повесить одну игрушку сразу на две ёлки?',
        'How can one ornament hang on two trees at once?',
      ),
      hint: t(
        'Открой «Нарядить» на общей ёлке и отправь копию. Можно и проголосовать за ёлку соседа.',
        'Tap Decorate on the shared tree and send a copy. Voting for another tree also counts.',
      ),
      action: t('К общей ёлке', 'Shared tree'),
    },
    badge: {
      title: t('Значок «Утя»', 'Ducky badge'),
      hint: t(
        'Собери семь находок в любом порядке. За них ты получишь значок для профиля.',
        'Find all seven in any order to unlock Ducky for your profile.',
      ),
    },
  }
}

export default function Discoveries({ ctx: { me, t, open, followClue, clockOffset } }) {
  const { available, levels } = clearingStatus(me)
  const lit = lanterns.filter(({ goal }, i) => levels[i] === goal)
  const count = discoveryCount(me)
  const total = discoveryKeys.length
  const complete = count === total
  // Rotate the default clue at midnight Moscow time. Every clue stays available.
  const [picked, pick] = useState(() => {
    const left = discoveryKeys.filter((key) => !hasDiscovery(me, key))
    const day = Math.floor((Date.now() + (clockOffset || 0) + 3 * 3600000) / 86400000)
    return left.length ? left[day % left.length] : badge
  })
  const [hint, reveal] = useState(false)
  const options = clues(t)
  const isBadge = picked === badge
  const current = options[picked]
  const found = hasDiscovery(me, picked)
  const studio = () => open('studio', { slot: 'badge', focusReward: 'd10', discoveries: true })
  const reward = complete
    ? t(
        'Все семь на месте! Теперь значок Ути можно надеть в профиле.',
        'All seven found! You can now wear Ducky on your profile.',
      )
    : options.badge.hint
  const showClue = !isBadge && !found && !hint
  return (
    <section className="duck-album">
      <div className="duck-score">
        <span>{complete ? t('Готово!', 'Complete!') : t('Загадки', 'Riddles')}</span>
        <progress value={count} max={total} aria-label={t('Собрано', 'Found')} />
        <b>
          {t('Найдено ', 'Found ')}
          {count}
          {t(' из ', ' of ')}
          {total}
        </b>
      </div>
      <div className="duck-stickers">
        {[...discoveryKeys, badge].map((key) => {
          const prize = key === badge
          const earned = prize ? complete : hasDiscovery(me, key)
          const label = options[key].title
          return (
            <button
              type="button"
              key={key}
              data-discovery={prize ? undefined : key}
              data-found={earned || undefined}
              data-duck-prize={prize || undefined}
              aria-pressed={picked === key}
              aria-label={label + (earned ? t(', собрано', ', collected') : '')}
              onClick={() => {
                pick(key)
                reveal(false)
              }}
            >
              {key === 'tinsel' ? (
                <TinselSwatch entry={tinselByKey.get(me.tinselKey) || tinselByKey.get(DEFAULT_TINSEL)} />
              ) : (
                <img src={prize ? duck : '/art/' + options[key].art + '.webp'} alt="" />
              )}
              <span className="duck-seal" aria-hidden="true">
                {earned ? '✓' : prize ? '★' : '?'}
              </span>
            </button>
          )
        })}
      </div>
      <div className="duck-clue">
        <div aria-live="polite" aria-atomic="true">
          <h3>
            {current.title}
            {found && <small>{t('Собрано', 'Found')}</small>}
          </h3>
          <p>{isBadge ? reward : showClue ? current.question : current.hint}</p>
        </div>
        <div className="duck-clue-actions">
          <button
            type="button"
            className="textbtn"
            onClick={() => {
              if (isBadge) open('menu')
              else if (found) {
                pick(badge)
                reveal(false)
              } else reveal(!hint)
            }}
          >
            {isBadge
              ? t('Меню', 'Menu')
              : found
                ? t('Награда', 'Reward')
                : hint
                  ? t('Загадка', 'Riddle')
                  : t('Подсказка', 'Hint')}
          </button>
          <button
            type="button"
            className="btn"
            data-duck-action={picked}
            onClick={() => (isBadge ? studio() : followClue(picked))}
          >
            {isBadge ? t('К значку', 'View badge') : current.action}
          </button>
        </div>
      </div>
      <button type="button" className="duck-to-clearing" onClick={() => open('lantern')}>
        <img
          alt=""
          src={lit.length ? '/clearing/' + lit[0].key + '-on.webp' : '/clearing/berry-off.webp'}
        />
        <strong>{t('Огни поляны', 'Clearing lights')}</strong>
        <span>
          {available
            ? t('Искр ', 'Sparks ') + available
            : t('Фонари ', 'Lit ') + lit.length + '/' + lanterns.length}
        </span>
        <b aria-hidden="true">›</b>
      </button>
    </section>
  )
}
