import { useMemo, useState } from 'react'
import { ArrowLeftRight } from 'lucide-react'
import { GraftTraits } from '../tree/Genealogy'
import { graftChanges, hybrid, TRAITS } from '../../shared/genes.mjs'
import { TreePortrait } from '../tree/TreeInfo'
import './gene-bag.css'

export function TraitPicker({ ctx, vial, trait, pick }) {
  const { me, t } = ctx
  const changed = graftChanges(me, vial)
  const names = {
    all: t('Все', 'All'),
    color: t('Цвет', 'Color'),
    crown: t('Крона', 'Crown'),
    species: t('Вид', 'Species'),
    tips: t('Кончики', 'Tips'),
  }
  return (
    <>
      <div className="vial-traits" role="group" aria-label={t('Что привить', 'Traits to graft')}>
        {TRAITS.map((key) => (
          <button
            type="button"
            key={key}
            aria-pressed={key === trait}
            data-graft-trait={key}
            disabled={key !== 'all' && !changed.includes(key)}
            onClick={() => pick(key)}
          >
            {names[key]}
          </button>
        ))}
      </div>
      {changed.length > 0 && (
        <GraftTraits entry={{ ...vial, trait, changed: changed.join(',') }} t={t} />
      )}
    </>
  )
}

export function AuctionPreview({ ctx, vial }) {
  const [trait, pick] = useState('all')
  return (
    <div className="vial-trial">
      <GenePreview ctx={ctx} vial={vial} trait={trait} />
      <div className="vial-options">
        <TraitPicker {...{ ctx, vial, trait, pick }} />
      </div>
    </div>
  )
}

export default function GenePreview({ ctx, vial, trait = 'all' }) {
  const { t, me } = ctx
  const [before, compare] = useState(false)
  const [shown, remember] = useState(trait)
  if (shown !== trait) {
    remember(trait)
    compare(false)
  }
  const after = useMemo(() => hybrid(me, vial, trait), [me, vial, trait])
  return (
    <div className="gene-view" data-gene-preview={before ? 'before' : 'after'}>
      <TreePortrait ctx={ctx} tree={before ? me : after} personal />
      <span aria-live="polite">
        {before ? t('Сейчас', 'Now') : t('После прививки', 'After grafting')}
      </span>
      <button type="button" aria-pressed={before} data-preview-before onClick={() => compare(!before)}>
        <ArrowLeftRight size={17} aria-hidden="true" />
        {before ? t('Примерить', 'Try on') : t('Сравнить', 'Compare')}
      </button>
    </div>
  )
}
