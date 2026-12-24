import React, { useLayoutEffect, useRef } from 'react'
import { LockKeyhole, ChevronRight, WifiOff } from 'lucide-react'
import { kinds, medalCount } from '../../shared/arcade.mjs'
import { cosmetics } from '../../shared/cosmetics.mjs'
import { MenuArt } from './MenuArt'
import { BackButton, Preview } from './Arcade'
import { title } from './arcadeCopy'
import { recordLabel } from './arcadeProgress'
import './records.css'

const prizes = cosmetics.filter((item) => item.medals)
const label = (item, t) =>
  item.slot === 'title'
    ? t('Титул «' + item.ru + '»', item.en + ' title')
    : t('Значок «' + item.ru + '»', item.en + ' badge')
const art = (item) => (item.slot === 'badge' ? '/hud/cup.webp' : '/art/ribbon.webp')

export function Prize({ g, records, t, tryPrize }) {
  if (!g.badge || !g.personal?.first) return null
  const prize = prizes.find((p) => p.medals === g.personal.medals)
  if (!prize || !records?.[g.kind]?.medal) return null
  return (
    <button type="button" className="wg-prize" onClick={() => tryPrize(prize)}>
      <MenuArt
        key={prize.id}
        alt=""
        src={art(prize)}
        data-preview={prize.slot}
        onLoad={(e) => {
          e.currentTarget.dataset.ready = ''
        }}
      />
      <span>
        {label(prize, t)} <b>{t('Примерить', 'Try on')}</b>
      </span>
      <ChevronRight size={16} aria-hidden />
    </button>
  )
}

export default function Records({ t, records = {}, leave, tryPrize, online, openRanks }) {
  const count = medalCount(records)
  const last = count === kinds.length - 1 && kinds.find((kind) => !records[kind]?.medal)
  const ref = useRef(null)
  useLayoutEffect(() => {
    const dialog = ref.current.closest('.dialog')
    dialog.querySelector('.wg-back-button')?.focus({ preventScroll: true })
  }, [])
  return (
    <>
      <div className="wg-bar">
        <BackButton {...{ t, leave }} />
        <strong>{t('Личные рекорды', 'Personal bests')}</strong>
        <span className="wg-tally">
          {online ? (
            <MenuArt alt={t('Медали', 'Medals')} src="/hud/medal1.webp" />
          ) : (
            <WifiOff size={18} role="img" aria-label={t('Нет связи', 'Offline')} />
          )}{' '}
          {count}/{kinds.length}
        </span>
      </div>
      <div className="wg-records" ref={ref}>
        <table>
          <thead>
            <tr>
              <th scope="col">{t('Игра', 'Game')}</th>
              <th scope="col">{t('Обычная', 'Normal')}</th>
              <th scope="col">{t('На медаль', 'Medal run')}</th>
            </tr>
          </thead>
          <tbody>
            {kinds.map((kind) => (
              <tr key={kind} data-record={kind}>
                <th scope="row">
                  <button
                    type="button"
                    className="wg-record-link"
                    aria-label={t('Лидеры', 'Rankings') + ' · ' + title(kind, t)}
                    onClick={() => openRanks(kind)}
                  >
                    <Preview kind={kind} />
                    {title(kind, t)}
                    <ChevronRight size={14} aria-hidden />
                  </button>
                </th>
                {['normal', 'medal'].map((mode) => {
                  const value = records[kind]?.[mode]
                  return (
                    <td key={mode} data-won={!!value || undefined}>
                      {value ? (
                        recordLabel(kind, value, t)
                      ) : (
                        <span aria-label={t('Нет рекорда', 'No record yet')}>—</span>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="wg-milestones">
          <p aria-live="polite">
            {count === kinds.length
              ? t('Все медали ваши! Примерьте обе награды.', 'All medals earned! Try on both rewards.')
              : last
                ? t(
                    'Последняя медаль ждёт в игре «' + title(last, t) + '».',
                    'One medal left in ' + title(last, t) + '.',
                  )
                : t(
                    'Выигрывайте в разных играх в режиме «На медаль».',
                    'Win different games in Medal run mode.',
                  )}
          </p>
          {prizes.map((item) => {
            const locked = count < item.medals
            return (
              <button
                type="button"
                key={item.id}
                className="wg-prize"
                disabled={locked}
                data-prize={item.id}
                onClick={() => tryPrize(item)}
              >
                <MenuArt
                  alt=""
                  src={art(item)}
                  data-preview={item.slot}
                  onLoad={(e) => {
                    e.currentTarget.dataset.ready = ''
                  }}
                />
                <span>
                  {label(item, t)}
                  <b>
                    {locked
                      ? t('Медали ', 'Medals ') + count + '/' + item.medals
                      : t('Примерить', 'Try on')}
                  </b>
                </span>
                {locked ? <LockKeyhole size={15} aria-hidden /> : <ChevronRight size={18} aria-hidden />}
              </button>
            )
          })}
        </div>
      </div>
    </>
  )
}
