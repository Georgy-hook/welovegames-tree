import { useState, useMemo, useRef } from 'react'
import { ArrowLeftRight, Check, ChevronLeft, ChevronRight, LockKeyhole, RotateCcw } from 'lucide-react'
import { tinsels, tinselByKey } from '../../shared/tinsels.mjs'
import { lanterns, defaultLights, clearingStatus } from '../../shared/clearing.mjs'
import { GRAFT_LIMIT, graftCount } from '../../shared/genes.mjs'
import { treeLimit, treeSpace } from '../../shared/ornaments.mjs'
import { defaultLook } from '../../shared/baubles.mjs'
import { art } from '../session'
import { LabShortcut } from './LabShortcut'
import { GeneticsButton, hasGenealogy } from './Genealogy'
import { TinselButton } from './Tinsel'
import { Genes } from '../social/Common'
import Tree from './Tree'
import { Topper, useCanopy, useSurface } from './Canopy'
import { Bauble } from './Bauble'
import { ArtVisibility } from './ArtVisibility'
import { growth } from './growth'
import { arrange } from './layout'
import { crownFor, growthScale, stageFor, stages } from './stages'
import { snowAmount } from './needles'
import { useStageMotion } from './ornament-motion'
import './info.css'

const plural = new Intl.PluralRules('ru')
const palettes = [{ key: defaultLights, goal: 0, ru: 'Тёплые', en: 'Golden' }, ...lanterns]

function lightKey(key) {
  return palettes.some((option) => option.key === key) ? key : null
}

function TreeLights({ ctx, equipped, candidate, comparing, compare, choose }) {
  const { t, lang, tree, act, open } = ctx
  const { levels, available } = clearingStatus(tree)
  const shown = comparing ? equipped : candidate
  const saving = useRef(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const index = palettes.findIndex(({ key }) => key === shown)
  const { goal, [lang]: name } = palettes[index]
  const level = levels[index - 1] ?? 0
  const locked = level < goal
  const current = shown === equipped
  const canCompare = candidate !== equipped
  const select = (key) => {
    if (saving.current) return
    setFailed(false)
    compare(false)
    choose(key === equipped ? null : key)
  }
  async function apply() {
    if (saving.current || current || locked || comparing) return
    saving.current = true
    setBusy(true)
    setFailed(false)
    try {
      await act({ type: 'lights', key: shown })
      choose(null)
    } catch {
      // The session reports the error. Keep this preview available for retry.
      setFailed(true)
    } finally {
      saving.current = false
      setBusy(false)
    }
  }
  function navigate(event) {
    if (event.altKey || event.ctrlKey || event.metaKey || busy) return
    const buttons = event.currentTarget.children
    const i = Array.prototype.indexOf.call(buttons, event.target)
    const next = {
      ArrowLeft: (i + buttons.length - 1) % buttons.length,
      ArrowRight: (i + 1) % buttons.length,
      Home: 0,
      End: buttons.length - 1,
    }[event.key]
    if (next == null) return
    event.preventDefault()
    buttons[next].focus()
    select(palettes[next].key)
  }
  return (
    <section className="fir-lights" aria-label={t('Огни на ёлке', 'Tree lights')}>
      <div className="fir-lights-title">
        <b>
          {current ? t('На ёлке', 'On tree') : t('Примерка', 'Preview')} · {name}
        </b>
        {canCompare && (
          <button
            type="button"
            data-light-compare=""
            aria-pressed={comparing}
            disabled={busy}
            onClick={() => compare(!comparing)}
          >
            <ArrowLeftRight size={16} aria-hidden="true" />
            {comparing ? t('К примерке', 'Preview') : t('Сравнить', 'Compare')}
          </button>
        )}
      </div>
      <div
        className="fir-light-options"
        role="group"
        aria-label={t('Примерить огни', 'Preview lights')}
        onKeyDown={navigate}
      >
        {palettes.map(({ key, goal, [lang]: label }, i) => {
          const value = levels[i - 1] ?? 0
          const unlocked = value >= goal
          const active = key === equipped
          const state = active ? 'equipped' : unlocked ? 'open' : 'locked'
          const description = active
            ? t('На ёлке', 'On tree')
            : unlocked
              ? t('Открыто', 'Unlocked')
              : t(`Искры · ${value} из ${goal}`, `Sparks · ${value} of ${goal}`)
          return (
            <button
              type="button"
              key={key}
              data-light-option={key}
              data-state={state}
              aria-pressed={key === shown}
              aria-label={label}
              aria-description={description}
              title={label + ' · ' + description}
              disabled={busy}
              onClick={() => select(key)}
            >
              <img
                alt=""
                width="44"
                height="44"
                draggable={false}
                src={
                  key === defaultLights
                    ? art('arc-lamp')
                    : '/clearing/' + key + (unlocked || key === shown ? '-on.webp' : '-off.webp')
                }
              />
              <span aria-hidden="true">
                {active ? (
                  <Check size={14} />
                ) : !unlocked ? (
                  <>
                    <LockKeyhole size={12} />
                    {value}/{goal}
                  </>
                ) : (
                  t('Открыто', 'Open')
                )}
              </span>
            </button>
          )
        })}
      </div>
      <div className="fir-light-status">
        <small role="status" aria-atomic="true">
          <span className="sr-only">{name}. </span>
          {current
            ? comparing
              ? t('Примерка · ', 'Preview · ') + palettes.find(({ key }) => key === candidate)[lang]
              : t('Выбери огни для примерки', 'Choose lights to try on')
            : locked
              ? t(
                  `Искры ${level}/${goal} · в запасе ${available}`,
                  `Sparks · ${level} of ${goal}. You have ${available}`,
                )
              : busy
                ? t('Включаем…', 'Applying…')
                : failed
                  ? t('Попробуй ещё раз', 'Try again')
                  : t('Смена бесплатна', 'Free to switch')}
        </small>
        {!current &&
          (locked ? (
            <button
              className="btn"
              type="button"
              data-light-open={shown}
              onClick={() => open('lantern', shown)}
            >
              {t('К фонарю', 'View lantern')}
            </button>
          ) : (
            <button
              className="btn"
              type="button"
              data-light-apply={shown}
              disabled={busy}
              onClick={apply}
            >
              {t('Применить', 'Apply')}
            </button>
          ))}
      </div>
    </section>
  )
}

function extraSpots(space, t) {
  const capacity = treeLimit(space.next)
  if (space.count > space.limit) return t('Лимит ', 'Limit ') + capacity
  const n = capacity - space.limit
  const ru = { one: 'место', few: 'места', many: 'мест' }
  return '+' + n + ' ' + t(ru[plural.select(n)], n === 1 ? 'spot' : 'spots')
}

function TrimChoices({ ctx, trim, saved, compare, original }) {
  const { t, lang, open } = ctx
  const i = tinsels.indexOf(trim)
  const move = (delta) => {
    compare(false)
    open('trimPreview', tinsels[(i + delta + tinsels.length) % tinsels.length].key)
  }
  return (
    <section className="try-trim">
      <div role="group" aria-label={t('Виды мишуры', 'Tinsel styles')}>
        <button
          type="button"
          aria-label={t('Предыдущая мишура', 'Previous tinsel')}
          onClick={() => move(-1)}
        >
          <ChevronLeft size={22} />
        </button>
        <strong aria-live="polite">{original ? t('Сейчас на ёлке', 'Current tree') : trim[lang]}</strong>
        <button type="button" aria-label={t('Следующая мишура', 'Next tinsel')} onClick={() => move(1)}>
          <ChevronRight size={22} />
        </button>
      </div>
      <small className="trim-placement">
        {original
          ? t('Вот как ёлка выглядит сейчас.', 'This is your current tree.')
          : saved
            ? t('Мишура держится на твоих креплениях.', 'The tinsel follows your own hooks.')
            : t(
                'Пока два витка. Крепления выберешь потом.',
                'Two turns for now. Choose your hooks later.',
              )}
      </small>
      <small className="trim-failed" role="status">
        {t(
          'Мишура не загрузилась. Попробуй другую или открой примерку ещё раз.',
          'Tinsel didn’t load. Try another style or reopen the preview.',
        )}
      </small>
      <div>
        <button
          type="button"
          className="textbtn"
          data-trim-compare=""
          aria-pressed={original}
          onClick={() => compare(!original)}
        >
          <ArrowLeftRight size={17} />
          {original ? t('К примерке', 'Preview') : t('Сравнить', 'Compare')}
        </button>
        <button
          type="button"
          className="btn"
          data-trim-back={trim.key}
          onClick={() => open('shop', { tab: 'tinsel', tinselKey: trim.key, previewed: true })}
        >
          {t('К коллекции', 'Collection')}
        </button>
      </div>
    </section>
  )
}

// The info panel, the bag and the auction use the same tree renderer.
export function TreePortrait({
  ctx,
  tree = ctx.tree,
  shown = tree.height,
  previewKey = lightKey(tree.lights) || defaultLights,
  trimKey,
  original = false,
  preview = false,
  personal = false,
}) {
  const { day, snow, treeLookup: lookup, t } = ctx
  const shared = !personal && ctx.shared && !ctx.guest
  const turns = !personal || ctx.turns?.treeId === tree.id ? ctx.turns : undefined
  // Keep the entire crown, tip and gifts in frame while making even the
  // smallest tree large enough to judge individual lights and ornaments.
  const portraitScale = 0.75 + 0.25 * growthScale(shown)
  const space = treeSpace(tree)
  const capacity = treeLimit(shown)
  const { seed, species, color, secondary, crown, tips } = tree
  const trim = tinselByKey.get(trimKey)
  // Preview an existing layout including pins, even if temporarily hidden.
  // Choose one repeatable path for every style on a bare tree.
  const tryingTrim = trim && !original
  const tinsel = useMemo(
    () =>
      !tryingTrim
        ? tree.tinsel
        : {
            ...(tree.tinsel?.turns ? tree.tinsel : { turns: 2, phase: seed % 360, sag: 46 }),
            key: trim.key,
          },
    [tree.tinsel, seed, trim, tryingTrim],
  )
  const tinselKey = tryingTrim ? trim.key : tree.tinselKey
  const tinselHidden = tryingTrim ? false : tree.tinselHidden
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
  const topper = shared ? 'community' : tree.topper || 'gold'
  const decorations = useMemo(
    () => ({
      topper,
      turns: turns,
      items: mounted.map(({ item, point }) => ({
        id: item.id,
        ...defaultLook(item),
        entry: lookup(item),
        point,
      })),
      diameter,
      surface,
    }),
    [topper, mounted, lookup, diameter, surface, turns],
  )
  return (
    <div className="fir-portrait" data-lights={previewKey} aria-hidden="true">
      <div style={{ width: `calc(min(100cqw, 74cqh) * ${portraitScale})` }}>
        <Tree
          tree={tree}
          lights={previewKey}
          model={model}
          day={day}
          snow={snow}
          onSurface={capture}
          decorations={decorations}
        />
        {decorations.items.map(({ id, entry, shape, finish, point: p }) => (
          <span
            className="fir-sample"
            data-ornament={id}
            key={id}
            style={{
              left: p.x * 100 + '%',
              top: p.y * 100 + '%',
              width: diameter * (p.scale ?? 1) + '%',
            }}
          >
            <Bauble entry={entry} shape={shape} finish={finish} />
          </span>
        ))}
        <Topper surface={surface} value={tree.topper || 'gold'} shared={shared} t={t} />
      </div>
    </div>
  )
}

export default function TreeInfo({ ctx, initial, trimKey }) {
  const { tree, snow, setSnow, t, lang } = ctx
  const owner = !ctx.shared && !ctx.guest
  const equipped = lightKey(tree.lights) || defaultLights
  const [choice, choose] = useState(() => (owner && initial !== equipped ? lightKey(initial) : null))
  const [original, compare] = useState(false)
  const candidate = owner && choice ? choice : equipped
  const comparing = original && candidate !== equipped
  const previewKey = comparing ? equipped : candidate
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
  const trim = tinselByKey.get(trimKey)
  const cm = t(' см', ' cm')
  const given = Math.max(0, Math.floor((height - from) / 10))
  const remaining = Math.ceil((next - height) / 10)
  const percent = Math.round(snowAmount(snow) * 100)
  const reset = t('Вернуть стандартное количество снега', 'Restore default snow cover')
  return (
    <div
      ref={host}
      className="fir-info"
      data-owner={(owner && !trim) || undefined}
      data-try-trim={trim?.key}
    >
      <TreePortrait {...{ ctx, shown, previewKey, trimKey, original, preview }} />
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
        {owner && !trim && hasGenealogy(ctx.me) ? (
          <GeneticsButton ctx={ctx} full />
        ) : (
          (!ctx.shared || ctx.guest) && (
            <small>
              {t('Прививки', 'Grafts')} · {graftCount(tree)} / {GRAFT_LIMIT}
            </small>
          )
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
      {trim ? (
        <TrimChoices
          ctx={ctx}
          trim={trim}
          saved={!!tree.tinsel?.turns}
          compare={compare}
          original={original}
        />
      ) : (
        <>
          {owner && <TreeLights {...{ ctx, equipped, candidate, comparing, compare, choose }} />}
          {owner && <TinselButton ctx={ctx} />}
          {!ctx.guest && ctx.shared && <LabShortcut ctx={ctx} full />}
          {next ? (
            <div className="fir-goal">
              <div>
                <b>{t('Дальше · ', 'Next · ') + stages[index + 1][lang]}</b>
                <span>
                  {preview && height + ' / '}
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
                <img src={art('food')} width="30" height="30" alt={t('Подкормки', 'Feedings')} />
                <b className="fir-fed">
                  {t(`Внесено ${given} · осталось ${remaining}`, `${given} given · ${remaining} left`)}
                </b>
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
          <ArtVisibility ctx={ctx} />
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
              <button
                type="button"
                aria-label={reset}
                title={reset}
                onClick={() => setSnow(snowAmount())}
              >
                <RotateCcw size={19} aria-hidden="true" />
              </button>
            </div>
            <small id="fir-snow-note">
              {t('Для всех ёлок на этом устройстве', 'For all trees on this device')}
            </small>
          </div>
        </>
      )}
    </div>
  )
}
