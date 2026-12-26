import { ChevronRight } from 'lucide-react'
import { Art, Avatar } from './Common'
import { StyledName } from '../profile/Identity'
import { meter } from '../session'

const scenes = ['chalet', 'pines', 'bridge']

export const visitScene = (index) => '/clearing/' + (scenes[index] ?? scenes[0]) + '.webp'

function TreeLink({ entry, t, visit, visiting, index = 0 }) {
  const { player, growth, outfit, lights } = entry
  const pending = visiting === player.id
  const details = [
    growth > 0 && '+' + meter(growth, t),
    lights && t('Новые огни', 'New lights'),
    outfit && t('Новый наряд', 'New look'),
  ].filter(Boolean)
  const change = details.join(' · ')
  const detail = pending ? t('Открываем…', 'Opening…') : change || meter(player.height, t)
  const label = [t('Посмотреть ёлку', 'View tree'), player.name, detail].join(' · ')
  return (
    <button
      className="soc-visit"
      data-visit={player.id}
      style={{ '--visit-scene': 'url("' + visitScene(entry.scene) + '")', '--visit-order': index }}
      data-updated={!!change}
      aria-label={label}
      title={label}
      aria-busy={pending}
      onClick={() => visit(player.id)}
    >
      <Avatar player={player} t={t} />
      <span className="soc-grow">
        <StyledName player={player} t={t} />
        <small>
          {!pending && change
            ? details.map((part, i) => (
                <span key={part}>
                  {!!i && <i aria-hidden="true"> · </i>}
                  {part}
                </span>
              ))
            : detail}
        </small>
      </span>
      <ChevronRight className="soc-visit-next" size={20} strokeWidth={3} aria-hidden="true" />
    </button>
  )
}

export default function Visits({ visits, expand, t, visit, visiting }) {
  const { entries = [], changed = 0 } = visits || {}
  const links = { visit, visiting, t }
  if (expand) {
    if (!entries.length) return null
    return (
      <div className="soc-recent">
        <button className="soc-visit-all" onClick={expand}>
          <Art name="my-tree" size={30} />
          {t('В гостях', 'Visits')}
          <ChevronRight size={16} aria-hidden="true" />
        </button>
        <TreeLink key={entries[0].player.id} entry={entries[0]} {...links} />
      </div>
    )
  }
  if (!entries.length)
    return (
      <div className="soc-empty">
        <Art name="my-tree" size={52} />
        {t('Здесь появятся ёлки, которые вы навестите', 'Trees you visit will appear here')}
      </div>
    )
  return (
    <div className="soc-visits">
      <small>
        {changed > 0
          ? t('Обновились с прошлого визита', 'Updated since your visit') + ' · ' + changed
          : t('Недавние визиты', 'Recently visited')}
      </small>
      {entries.map((entry, index) => (
        <TreeLink key={entry.player.id} entry={entry} index={index} {...links} />
      ))}
    </div>
  )
}
