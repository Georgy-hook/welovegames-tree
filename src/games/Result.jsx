import React from 'react'
import { BookOpen, ImageOff, RotateCcw, WifiOff } from 'lucide-react'
import { coinLimit, coinWindow } from '../../shared/arcade.mjs'
import { mission, retryTip } from './arcadeCopy'
import { recordLabel } from './arcadeProgress'
import coin from './previews/rule-coin.webp?inline'
import { MenuArt } from './MenuArt'
import { Prize } from './Records'
import { poster, Wallet, RankButton } from './Arcade'

function summary(g, t) {
  switch (g.kind) {
    case 'memory':
      return [
        t('Пары', 'Pairs') + ' ' + g.pairs + '/8',
        t('Ходы', 'Moves') + ' ' + g.tries + (g.moves ? '/' + g.moves : ''),
        t('Лучшая серия', 'Best streak') + ' ' + g.bestStreak,
      ]
    case 'snow':
      return [
        <>
          {t('Вы', 'You')} {g.mine}&nbsp;∶&nbsp;{g.theirs}{' '}
          <bdi title={g.rival}>{g.rival || t('Бот', 'Bot')}</bdi>
        </>,
        t('Серия', 'Streak') + ' ' + g.bestStreak,
        g.fastest && t('Лучший бросок ', 'Fastest hit ') + g.fastest + t(' мс', ' ms'),
      ]
    case 'snake':
      return [
        t('Собрано', 'Collected') + ' ' + g.count + '/10',
        t('Уровень', 'Level') + ' ' + g.level,
        t('Бонусы', 'Power-ups') + ' ' + g.powers,
      ]
    case 'match':
      return [
        t('Очки', 'Score') + ' ' + g.score + '/' + g.goal,
        t('Ходы', 'Moves') + ' ' + g.turn + '/' + g.moves,
        t('Лучшая группа', 'Largest group') + ' ' + g.largest,
      ]
    case 'lights':
      return [
        t('Поля', 'Boards') + ' ' + g.cleared + '/3',
        t('Ходы', 'Moves') + ' ' + g.taps,
        t('Лучшая серия', 'Best streak') + ' ' + g.bestStreak,
      ]
    case 'catch':
      return [
        t('Подарки', 'Gifts') + ' ' + recordLabel('catch', g.caught, t),
        t('Серия', 'Streak') + ' ' + g.best,
        t('Снежки', 'Snowballs') + ' ' + g.hits,
      ]
  }
}

export default function Result({
  g,
  t,
  network,
  play,
  entries,
  openGuide,
  openRanks,
  records,
  tryPrize,
}) {
  const title = {
    art: t('Не удалось загрузить поле.', 'Couldn’t load the board.'),
    busy: t('Игра уже открыта в другой вкладке.', 'You’re already playing in another tab.'),
    stalled: t('Сервер не ответил вовремя.', 'The server took too long to respond.'),
    offline: g.beforeStart
      ? t('Связь прервалась. Игра не началась.', 'Connection lost before the game started.')
      : t('Связь прервалась. Партия завершена.', 'Connection lost. The round has ended.'),
    failed: t('Не удалось начислить монеты', 'Couldn’t add coins'),
    win: g.badge && g.personal?.first ? t('Медаль ваша!', 'Medal earned!') : t('Победа!', 'You won!'),
    loss:
      g.kind === 'snow'
        ? t('Соперник оказался быстрее', 'Your rival was quicker')
        : t('Ходы кончились', 'Out of moves'),
    crash: t('Хвост попался на зуб!', 'Ouch! You bit your tail!'),
    draw: t('Ничья!', 'A tie!'),
    timeout: t('Время вышло!', 'Time’s up!'),
  }[g.result]
  const played = ['win', 'loss', 'timeout', 'crash', 'draw'].includes(g.result)
  const icon = g.badge
    ? '/art/medal1.webp'
    : g.result === 'win'
      ? '/hud/cup.webp'
      : g.result === 'crash'
        ? '/art/snake-head.webp'
        : poster(g.kind)
  const ErrorIcon =
    g.result === 'offline' || g.result === 'stalled' ? WifiOff : g.result === 'art' ? ImageOff : null
  const best = g.personal
  const tip = retryTip(g, t)
  const challenge = !network && g.result === 'win' && !g.medal && !records?.[g.kind]?.medal
  return (
    <div className="wg-center wg-final" role="status" data-result={g.result}>
      {ErrorIcon ? (
        <ErrorIcon aria-hidden="true" size={44} />
      ) : (
        <MenuArt
          alt=""
          width="78"
          height="78"
          src={icon}
          data-preview={
            g.badge
              ? 'medal'
              : g.result === 'win'
                ? 'badge'
                : g.result === 'crash'
                  ? 'rule-snake-head'
                  : g.kind
          }
          onLoad={(e) => {
            e.currentTarget.dataset.ready = ''
          }}
        />
      )}
      <strong>{title}</strong>
      {played && (
        <>
          <div className="wg-summary">
            {summary(g, t)
              .filter(Boolean)
              .map((s, i) => (
                <span key={i}>{s}</span>
              ))}
          </div>
          {best && (
            <small className="wg-best" data-improved={best.better || undefined}>
              <span>
                {best.better ? t('Личный рекорд', 'Personal best') : t('Рекорд', 'Best')} ·{' '}
                <bdi>{recordLabel(g.kind, best.best, t)}</bdi>
              </span>
              {best.value !== best.best && (
                <span>
                  {t('Сейчас', 'This run')} · <bdi>{recordLabel(g.kind, best.value, t)}</bdi>
                </span>
              )}
            </small>
          )}
          {g.result === 'win' && g.medal && !g.badge && g.kind === 'snow' && (
            <small>
              {t('Медаль и рекорд — от 8 попаданий.', 'You need 8 hits for a medal and a record.')}
            </small>
          )}
          {tip && <small className="wg-retry-tip">{tip}</small>}
        </>
      )}
      {(!!g.coins || g.capped) && (
        <div className="wg-payout">
          {!!g.coins && (
            <b className="wg-gold">
              <img alt={t('Монеты', 'Coins')} src={coin} /> +{g.coins}
            </b>
          )}
          {g.capped && (
            <small>
              {t(
                `За ${coinWindow / 60000} минут получено ${coinLimit} монет.`,
                `You reached ${coinLimit} coins in ${coinWindow / 60000} minutes.`,
              )}
            </small>
          )}
        </div>
      )}
      {g.capped && entries && <Wallet {...{ entries, t }} />}
      <Prize {...{ g, t, records, tryPrize }} />
      <div className="wg-result-buttons">
        {network || (
          <button type="button" className="btn" onClick={() => play(g.kind)}>
            <RotateCcw aria-hidden="true" size={17} />
            <span>{played ? t('Ещё раз', 'Play again') : t('Повторить', 'Retry')}</span>
          </button>
        )}
        {challenge && (
          <button
            type="button"
            className="btn soft wg-challenge"
            onClick={() => play(g.kind, true)}
            title={mission(g.kind, true, t)}
          >
            <MenuArt
              data-preview="medal"
              alt=""
              src="/hud/medal1.webp"
              onLoad={(e) => {
                e.currentTarget.dataset.ready = ''
              }}
            />
            <span>{t('На медаль', 'Medal run')}</span>
          </button>
        )}
        {played && !challenge && (
          <button type="button" className="btn soft" onClick={() => openGuide(g.kind)}>
            <BookOpen aria-hidden="true" size={17} />
            <span>{t('Правила', 'Rules')}</span>
          </button>
        )}
        {played && <RankButton t={t} onClick={() => openRanks(g.kind)} />}
      </div>
    </div>
  )
}
