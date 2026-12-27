import { Check, ChevronRight, Dna, History, TreePine } from 'lucide-react'
import { GRAFT_LIMIT, graftCount, inheritedKeys, latestDonors } from '../../shared/genes.mjs'
import { Portrait, StyledName } from '../profile/Identity'
import { crowns } from './stages'
import './genealogy.css'

export function hasGenealogy(me) {
  return graftCount(me) > 0
}

export function GeneticsButton({ ctx, full = false }) {
  const { me, guest, shared, t, open } = ctx
  if (guest || shared || !hasGenealogy(me)) return null
  const count = graftCount(me)
  const title = t('Генетика', 'Genetics')
  const description = title + ' · ' + t('Прививки', 'Grafts') + ' ' + count + '/' + GRAFT_LIMIT
  return (
    <button
      type="button"
      data-genetics-open={count}
      aria-haspopup="dialog"
      title={description}
      aria-label={description}
      onClick={() => open('genetics')}
    >
      <Dna size={19} aria-hidden="true" />
      {title}
      <b>{full ? count + '/' + GRAFT_LIMIT : count}</b>
    </button>
  )
}

// Never derive a historical trait from today's donor, even after a rename
// or a second graft. In particular, crownFor would invent a legacy crown.
export function GraftTraits({ entry, t, current }) {
  const keys = inheritedKeys(entry)
  const crown = crowns.find((c) => c.id === entry.crown)
  const colors = {
    green: t('Зелёный', 'Green'),
    orange: t('Оранжевый', 'Orange'),
    violet: t('Фиолетовый', 'Violet'),
    blue: t('Голубой', 'Blue'),
  }
  const species = { fir: t('Пихта', 'Fir'), spruce: t('Ель', 'Spruce'), pine: t('Сосна', 'Pine') }
  const tips = { frost: t('Иней', 'Frost'), amber: t('Янтарь', 'Amber'), ruby: t('Рубин', 'Ruby') }
  const traits = [
    ['color', t('Цвет', 'Color'), colors[entry.color]],
    ['species', t('Вид', 'Species'), species[entry.species]],
    ['crown', t('Крона', 'Crown'), crown && t(crown.ru, crown.en)],
    ['tips', t('Кончики хвои', 'Needle tips'), tips[entry.tips]],
  ].filter(([key, , value]) => value && keys.includes(key))
  if (!traits.length) return <small>{t('Признак не сохранился', 'Trait not recorded')}</small>
  return (
    <dl className="graft-traits">
      {traits.map(([key, label, value]) => (
        <div
          key={key}
          data-gene-trait={key}
          data-replaced={(current && current.get(key) !== entry.id) || undefined}
        >
          <dt>
            {label}
            {current && current.get(key) !== entry.id && <span> · {t('в прошлом', 'replaced')}</span>}
          </dt>
          <dd>
            {key === 'color' && <i data-color={entry.color} aria-hidden="true" />}
            {value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function Donor({ ctx, entry, visit }) {
  const { t, me, players, visiting } = ctx
  const player = players?.find((p) => p.id === entry.from)
  const name = player?.name || entry.name
  const canVisit = name && entry.from && entry.from !== me.id
  const content = (
    <>
      <span className="graft-portrait">
        {player ? <Portrait player={player} /> : <TreePine aria-hidden="true" />}
      </span>
      <span>
        {player ? (
          <StyledName player={player} t={t} />
        ) : (
          <bdi>{name || t('Имя не сохранилось', 'Name not recorded')}</bdi>
        )}
        {player && entry.name && player.name !== entry.name && (
          <small>
            {t('При отправке', 'Sent as')} · <bdi>{entry.name}</bdi>
          </small>
        )}
      </span>
    </>
  )
  if (!canVisit) return <div className="graft-donor">{content}</div>
  return (
    <button
      type="button"
      className="graft-donor"
      data-gene-donor={entry.from}
      disabled={!!visiting}
      aria-label={t('Посмотреть ёлку', 'Visit tree') + ' · ' + name}
      onClick={() => visit(entry.from)}
    >
      {content}
      <span>
        {t('К ёлке', 'Visit')}
        <ChevronRight size={17} aria-hidden="true" />
      </span>
    </button>
  )
}

export function Genealogy({ ctx, initial, visit }) {
  const { me, guest, shared, t, lang } = ctx
  if (guest || shared || !hasGenealogy(me)) return null
  const count = graftCount(me)
  const history = me.geneHistory ?? []
  const current = latestDonors(history)
  const older = count - history.length
  return (
    <section className="genealogy">
      <div className="graft-heading">
        <img src="/art/my-tree.webp" alt="" width="42" height="42" />
        <h3>
          {t('Прививки', 'Grafts')} · {count}/{GRAFT_LIMIT}
        </h3>
      </div>
      <ol aria-label={t('История прививок', 'Graft history')}>
        {history
          .slice()
          .reverse()
          .map((entry, index) => {
            const fresh = !!initial && entry.id === initial
            const date = new Date(entry.appliedAt)
            return (
              <li key={entry.id} data-graft-id={entry.id} data-new-graft={fresh || undefined}>
                <div className="graft-caption">
                  <b>
                    {t('Прививка', 'Graft')} {count - index}
                  </b>
                  {fresh ? (
                    <span role="status">
                      <Check size={16} aria-hidden="true" />
                      {t('Привито', 'Grafted')}
                    </span>
                  ) : (
                    entry.appliedAt != null &&
                    Number.isFinite(date.getTime()) && (
                      <time dateTime={date.toISOString()}>
                        {date.toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-GB', {
                          dateStyle: 'medium',
                        })}
                      </time>
                    )
                  )}
                </div>
                <Donor ctx={ctx} entry={entry} visit={visit} />
                <GraftTraits entry={entry} t={t} current={current} />
              </li>
            )
          })}
        {older > 0 && (
          <li className="graft-legacy">
            <History size={22} aria-hidden="true" />
            <div>
              <b>
                {t('Ранние прививки', 'Earlier grafts')} · {older}
              </b>
              <small>
                {t(
                  'Имена дарителей и признаки не сохранились.',
                  'Donor names and traits were not recorded.',
                )}
              </small>
            </div>
          </li>
        )}
      </ol>
    </section>
  )
}
