import { useState, useMemo } from 'react'
import { ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react'
import { GRAFT_LIMIT, graftCount } from '../../shared/genes.mjs'
import { treeLimit, treeSpace } from '../../shared/ornaments.mjs'
import { art } from '../session'
import { LabShortcut } from './LabShortcut'
import { TinselButton } from './Tinsel'
import { Genes } from '../social/Common'
import Tree from './Tree'
import { Topper, useCanopy, useSurface } from './Canopy'
import { Bauble } from './Bauble'
import { growth } from './growth'
import { arrange } from './layout'
import { crownFor, growthScale, stageFor, stages } from './stages'
import { snowAmount } from './needles'
import { useStageMotion } from './ornament-motion'
import './info.css'

const plural = new Intl.PluralRules('ru')

function foodCount(n, t) {
  const form = plural.select(n)
  const ru = { one: 'подкормка', few: 'подкормки', many: 'подкормок' }
  return t('Ещё ' + n + ' ' + ru[form], n + (n === 1 ? ' feeding left' : ' feedings left'))
}

function extraSpots(space, t) {
  const capacity = treeLimit(space.next)
  if (space.count > space.limit) return t('Лимит ', 'Limit ') + capacity
  const n = capacity - space.limit
  const ru = { one: 'место', few: 'места', many: 'мест' }
  return '+' + n + ' ' + t(ru[plural.select(n)], n === 1 ? 'spot' : 'spots')
}

export default function TreeInfo({ ctx }) {
  const { tree, day, snow, setSnow, t, lang, lookup } = ctx
  const { height } = tree
  const { index, from, next } = stageFor(height)
  const [picked, pick] = useState(null)
  const step = picked ?? index
  const host = useStageMotion(step)
  const preview = step !== index
  const shown = preview ? stages[step].from : height
  const space = treeSpace(tree)
  const capacity = treeLimit(shown)
  const chooseStage = (i) => pick(i === index ? null : i)
  const { seed, species, color, secondary, crown, tips, tinsel, tinselKey, tinselHidden } = tree
  const model = useMemo(
    () =>
      growth({
        height: shown,
        seed,
        species,
        color,
        secondary,
        crown,
        tips,
        tinsel,
        tinselKey,
        tinselHidden,
      }),
    [shown, seed, species, color, secondary, crown, tips, tinsel, tinselKey, tinselHidden],
  )
  const { positions, diameter } = useMemo(() => {
    // A preview of a younger tree shows only what would fit at that stage.
    // Never hide existing ornaments on the actual tree, including old saves.
    const items =
      preview && space.count > capacity
        ? tree.items.filter((item) => item.x != null).slice(0, capacity)
        : tree.items
    return arrange(items, shown, null, model)
  }, [tree.items, shown, model, preview, space.count, capacity])
  const { surface, capture } = useSurface(model)
  const { mounted } = useCanopy(surface, positions, diameter)
  const topper = ctx.shared && !ctx.guest ? 'community' : tree.topper || 'gold'
  const decorations = useMemo(
    () => ({
      topper,
      items: mounted.map(({ item, point }) => ({
        id: item.id,
        shape: item.shape || 'classic',
        entry: lookup(item),
        point,
      })),
      diameter,
      surface,
    }),
    [topper, mounted, lookup, diameter, surface],
  )
  const cm = t(' см', ' cm')
  const percent = Math.round(snowAmount(snow) * 100)
  const reset = t('Вернуть стандартное количество снега', 'Restore default snow cover')
  return (
    <div ref={host} className="fir-info">
      <div className="fir-portrait" aria-hidden="true">
        <div style={{ width: `calc(min(100cqw, 74cqh) * ${growthScale(shown)})` }}>
          <Tree
            tree={tree}
            model={model}
            day={day}
            snow={snow}
            onSurface={capture}
            decorations={decorations}
          />
          {mounted.map(({ item, point: p }) => (
            <span
              className="fir-sample"
              data-ornament={item.id}
              key={item.id}
              style={{
                left: p.x * 100 + '%',
                top: p.y * 100 + '%',
                width: diameter * (p.scale ?? 1) + '%',
              }}
            >
              <Bauble entry={lookup(item)} shape={item.shape} />
            </span>
          ))}
          <Topper
            surface={surface}
            value={tree.topper || 'gold'}
            shared={ctx.shared && !ctx.guest}
            t={t}
          />
        </div>
      </div>
      <div className="fir-stats">
        <div className="fir-stage" aria-live="polite" aria-atomic="true">
          <small>
            {preview ? t('Пример', 'Preview') : t('Стадия', 'Stage')} {step + 1} / {stages.length}
          </small>
          <h3>{stages[step][lang]}</h3>
          <strong className={shown >= 100000 ? 'fir-tall' : undefined}>
            {shown}
            {cm}
          </strong>
          <small className="fir-capacity">
            {preview
              ? t(`До ${capacity} игрушек`, `Up to ${capacity} ornaments`)
              : t('Игрушки', 'Ornaments') + ' · ' + space.count + ' / ' + space.limit}
          </small>
        </div>
        <Genes tree={tree} t={t} />
        <div>
          {t('Крона', 'Crown')} · {crownFor(tree)[lang]}
        </div>
        {(!ctx.shared || ctx.guest) && (
          <small>
            {t('Прививки', 'Grafts')} · {graftCount(tree)} / {GRAFT_LIMIT}
          </small>
        )}
        <div
          className="fir-steps"
          role="group"
          aria-label={t('Просмотр стадий роста', 'Preview growth stages')}
        >
          <button
            type="button"
            aria-label={t('Предыдущая стадия', 'Previous stage')}
            disabled={step === 0}
            onClick={() => chooseStage(step - 1)}
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            aria-label={t('Вернуться к текущей высоте', 'Return to current height')}
            disabled={!preview}
            onClick={() => pick(null)}
          >
            {t('Сейчас', 'Now')}
          </button>
          <button
            type="button"
            aria-label={t('Следующая стадия', 'Next stage')}
            disabled={step === stages.length - 1}
            onClick={() => chooseStage(step + 1)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
      {!ctx.guest && !ctx.shared && <TinselButton ctx={ctx} />}
      {!ctx.guest && ctx.shared && <LabShortcut ctx={ctx} full />}
      {next ? (
        <div className="fir-goal">
          <div>
            <b>
              {preview
                ? t('Сейчас · ', 'Now · ') + height + cm
                : t('Дальше · ', 'Next · ') + stages[index + 1][lang]}
            </b>
            <span>
              {next}
              {cm}
            </span>
          </div>
          <progress
            value={Math.max(0, height - from)}
            max={next - from}
            aria-label={t('Рост до следующей стадии', 'Growth towards next stage')}
            aria-valuetext={height + cm + t(' из ', ' of ') + next + cm}
          />
          <div>
            <img src={art('food')} width="30" height="30" alt="" />
            {foodCount(Math.ceil((next - height) / 10), t)}
            <span>{extraSpots(space, t)}</span>
          </div>
        </div>
      ) : (
        <div className="fir-goal">
          {t(
            'Все стадии пройдены! Каждая подкормка даёт ещё 10 см.',
            'All stages reached. Each feeding still adds 10 cm.',
          )}
          {space.next && (
            <div>
              {t('При росте ', 'At ')}
              {space.next}
              {cm}
              <span>{extraSpots(space, t)}</span>
            </div>
          )}
        </div>
      )}
      <div className="fir-snow">
        <label htmlFor="fir-snow-level">
          <img src={art('snow')} width="30" height="30" alt="" />
          {t('Снег на ветках', 'Snow cover')}
          <b aria-hidden="true">{percent}%</b>
        </label>
        <div>
          <input
            id="fir-snow-level"
            type="range"
            min="0"
            max="100"
            step="1"
            value={percent}
            aria-valuetext={percent + '%'}
            aria-describedby="fir-snow-note"
            onChange={(e) => setSnow(e.target.valueAsNumber / 100)}
          />
          <button type="button" aria-label={reset} title={reset} onClick={() => setSnow(snowAmount())}>
            <RotateCcw size={19} aria-hidden="true" />
          </button>
        </div>
        <small id="fir-snow-note">
          {t('Для всех ёлок на этом устройстве', 'For all trees on this device')}
        </small>
      </div>
    </div>
  )
}
