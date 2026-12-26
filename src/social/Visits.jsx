import { ArrowRight, ChevronRight } from 'lucide-react'
import { Art, Avatar } from './Common'
import { StyledName } from '../profile/Identity'
import { meter } from '../session'

function TreeLink({ entry, t, visit, visiting }) {
  const { player, growth, outfit, lights } = entry
  const pending = visiting === player.id
  const change = [
    growth > 0 && '+' + meter(growth, t),
    lights && t('Новые огни', 'New lights'),
    outfit && t('Новый наряд', 'New look'),
  ]
    .filter(Boolean)
    .join(' · ')
  const detail = pending ? t('Открываем…', 'Opening…') : change || meter(player.height, t)
  const label = [t('Посмотреть ёлку', 'View tree'), player.name, detail].join(' · ')
  return (
    <button
      className="soc-visit"
      data-visit={player.id}
      data-updated={!!change}
      aria-label={label}
      title={label}
      aria-busy={pending}
      onClick={() => visit(player.id)}
    >
      <Avatar player={player} t={t} />
      <span className="soc-grow">
        <StyledName player={player} t={t} />
        <small>{detail}</small>
      </span>
      <ArrowRight size={17} aria-hidden="true" />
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
      {entries.map((entry) => (
        <TreeLink key={entry.player.id} entry={entry} {...links} />
      ))}
    </div>
  )
}
