import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Coins } from '../Wardrobe'
import { Maximize2, Box, StickyNote } from 'lucide-react'
import { BAG_CAPACITY } from '../../shared/limits.mjs'
import { treeSpace } from '../../shared/ornaments.mjs'
import { PAINT_PRICE, paintShapes } from '../../shared/paint.mjs'
import { prefs } from '../prefs.js'
import { glass, shapeNames } from '../tree/Bauble'
import PaintPreview from '../tree/PaintPreview'
import SurfaceEditor from './SurfaceEditor'
import DrawingPad from './DrawingPad'
import { BrushSize, Palette, ToolBar } from './Tools'
import { useCheckout } from './checkout'
import './painter.css'
import './glass.css'

function FormChoices({ t, shape, pick, disabled }) {
  return (
    <div className="paint-forms" role="group" aria-label={t('Форма шарика', 'Ornament shape')}>
      <span>
        {t('Форма', 'Shape')} <strong>{t(...shapeNames[shape])}</strong>
      </span>
      <div>
        {paintShapes.map((key) => {
          const title = t(...shapeNames[key])
          return (
            <button
              key={key}
              disabled={disabled}
              aria-label={title}
              title={title}
              data-paint-shape={key}
              aria-pressed={key === shape}
              onClick={() => pick(key)}
            >
              <img alt="" src={glass(key)} />
            </button>
          )
        })}
      </div>
    </div>
  )
}

function usePanel(box, { review, done, edit, saving, exit, pad, drawing }) {
  useLayoutEffect(() => {
    const dialog = box.current.closest('.dialog')
    const cancel = (e) => {
      if (saving || done || review) e.preventDefault()
      if (saving) return
      if (done) exit()
      else if (review) edit()
    }
    const keys = (e) => {
      if (e.repeat && (e.key === 'Enter' || e.key === ' ') && e.target.closest('button'))
        e.preventDefault()
      if (done || review || drawing || e.isComposing || e.altKey || !(e.ctrlKey || e.metaKey)) return
      if (e.code === 'KeyZ' || e.code === 'KeyY') {
        e.preventDefault()
        if (e.shiftKey || e.code === 'KeyY') pad.current.redo()
        else pad.current.undo()
      }
    }
    dialog.addEventListener('cancel', cancel)
    dialog.addEventListener('keydown', keys)
    return () => {
      dialog.removeEventListener('cancel', cancel)
      dialog.removeEventListener('keydown', keys)
    }
  })
  const previous = useRef(null)
  useLayoutEffect(() => {
    if (!done && !review && !previous.current) return
    const el = box.current
    el.closest('.dialog').scrollTop = 0
    const target = done ? '[data-paint-bag]' : review ? '[data-paint-edit]' : previous.current
    const main =
      el.querySelector(target + ':enabled') || el.querySelector('.paint-tools [aria-pressed="true"]')
    main?.focus({ preventScroll: true })
    if (!done && !review) previous.current = null
  }, [review, done, box])
  return (event) => {
    previous.current = event.currentTarget.hasAttribute('data-paint-zoom')
      ? '[data-paint-zoom]'
      : '[data-paint-buy]'
  }
}

export default function Painter({ ctx, initial, socket }) {
  const { t, me, open, day, reduced, status } = ctx
  const pad = useRef(null),
    box = useRef(null)
  const modeKey = 'paint-mode-' + me.id
  const supportsGlass = !!globalThis.WebGL2RenderingContext && globalThis.wlgSurface !== null
  const [surface, setSurface] = useState(() => {
    if (!supportsGlass) return false
    const wrap = prefs.getItem('paint-surface-' + me.id)
    const flat = prefs.getItem('paint-draft-' + me.id)
    if (!!wrap !== !!flat) return !!wrap
    return prefs.getItem(modeKey) !== 'paper'
  })
  const [turning, turn] = useState(false)
  const front = useRef(0)
  const rememberYaw = useCallback((degrees) => {
    front.current = degrees
  }, [])
  const [unavailable, fail] = useState(false)
  function changeMode(glass) {
    if (glass === surface || ink.drawing || saving) return
    setInk({ image: '', loading: true })
    setSurface(glass)
    front.current = 0
    fail(false)
    prefs.setItem(modeKey, glass ? 'glass' : 'paper')
    erase(false)
  }
  // Switching to a paper sketch should never reshape a finished 3D draft.
  const shapeKey = (surface ? 'paint-glass-shape-' : 'paint-shape-') + me.id
  const [forms, setForms] = useState(() => ({
    ['paint-glass-shape-' + me.id]: prefs.getItem('paint-glass-shape-' + me.id),
    ['paint-shape-' + me.id]: prefs.getItem('paint-shape-' + me.id),
  }))
  const selected = forms[shapeKey]
  const form = paintShapes.includes(selected) ? selected : 'round'
  function pick(key) {
    setForms((prev) => ({ ...prev, [shapeKey]: key }))
    prefs.setItem(shapeKey, key)
  }
  const [ink, setInk] = useState({ image: '', loading: true })
  const [eraser, setEraser] = useState(false)
  function erase(value) {
    turn(false)
    setEraser(value)
  }
  const [size, resize] = useState(21)
  const [rubber, rub] = useState(40)
  const [color, tint] = useState('#19cbde')
  const [dark, paper] = useState(false)
  const [review, ask] = useState(false)
  const { bought, saving, purchase, checking, failed, verify } = useCheckout(ctx, socket, pad, ink, form)
  const done = !!bought
  const edit = () => {
    if (surface) pad.current?.face(front.current)
    ask(false)
  }
  const remember = usePanel(box, {
    review,
    done,
    edit,
    saving,
    exit: () => open(null),
    pad,
    drawing: ink.drawing,
  })
  function preview(event) {
    remember(event)
    if (surface) front.current = pad.current?.yaw ?? 0
    ask(true)
  }
  const editing = !review && !done
  const item = done && me.items.find((i) => i.id === bought.id)
  const shape = done ? item?.shape || bought.shape : form
  const name = t('Авторский шарик', 'Hand-painted ornament')
  const entry = useMemo(
    () =>
      bought
        ? ctx.lookup(bought)
        : {
            key: 'paint_preview',
            painted: true,
            surface,
            name,
            image: ink.image,
            rarity: 'legendary',
          },
    [bought, ctx.lookup, name, ink.image, surface],
  )
  const need = PAINT_PRICE - me.coins
  const full = me.items.length >= BAG_CAPACITY
  const canHang = done && item && item.x == null && !treeSpace(me).full
  const problem = ink.tooLarge && !ink.drawing
  const ready = !!ink.image && !!ink.surface === surface && !ink.loading && !ink.drawing && !problem
  const offline = status !== 'online'
  const origin = initial || { tab: 'supplies', painting: true }
  function message() {
    if (checking)
      return t(
        'Сверяем последнюю покупку. Монеты повторно не спишутся.',
        'Checking your last payment. You won’t be charged again.',
      )
    if (problem)
      return t(
        'Слишком много деталей. Попробуй убрать несколько штрихов.',
        'Too much detail. Try removing a few strokes.',
      )
    if (full)
      return t(
        'Рюкзак полон. Освободи место для шарика.',
        'Your bag is full. Make room for one ornament.',
      )
    if (review && !ink.image)
      return t(
        'На стекле пока нет рисунка. Добавь хотя бы один штрих.',
        'This ornament is blank. Add at least one stroke.',
      )
    if (need > 0) {
      const cost = t('Шарик за ' + PAINT_PRICE + ' монет. ', PAINT_PRICE + ' coins. ')
      return (
        cost +
        (ink.image
          ? t('Черновик сохранён.', 'Draft saved here.')
          : t('Рисуй бесплатно.', 'Draw for free.'))
      )
    }
    if (review)
      return t(
        'Поверни шарик нужной стороной к себе. После покупки можно менять форму, но не рисунок.',
        'Turn the side you want to show toward you. You can change the shape later. The artwork is final.',
      )
    if (surface)
      return ink.image && !ink.drawing
        ? t('Черновик сохранён в этом браузере', 'Draft saved in this browser')
        : t('Крути шарик за фон или двумя пальцами', 'Drag the background or use two fingers')
    if (ink.drawing)
      return t('На стекле останутся только штрихи', 'Only your strokes appear on the glass')
    return ink.image
      ? t('Черновик сохранён в этом браузере', 'Draft saved in this browser')
      : t('Примеряй любую форму бесплатно', 'Try every shape for free')
  }
  const confirm = (event) => {
    if (event.detail > 1 || saving || full || need > 0 || !ready || !review || done) return
    purchase(front.current)
  }

  return (
    <div
      className="paint-shop"
      ref={box}
      data-mode={done ? 'done' : review ? 'review' : 'edit'}
      data-medium={supportsGlass ? (surface ? 'glass' : 'paper') : undefined}
      aria-busy={saving}
    >
      {editing && supportsGlass && (
        <div className="paint-modes" role="group" aria-label={t('Где рисовать', 'Paint on')}>
          <button
            data-paint-mode="glass"
            disabled={ink.drawing || saving}
            aria-pressed={surface}
            onClick={() => changeMode(true)}
          >
            <Box size={17} aria-hidden />
            {t('На шарике', 'On glass')}
          </button>
          <button
            data-paint-mode="paper"
            disabled={ink.drawing || saving}
            aria-pressed={!surface}
            onClick={() => changeMode(false)}
          >
            <StickyNote size={16} aria-hidden />
            {t('На бумаге', 'On paper')}
          </button>
        </div>
      )}
      {surface && !done && (
        <SurfaceEditor
          ref={pad}
          owner={me.id}
          shape={form}
          onChange={setInk}
          disabled={!editing || saving}
          {...{ t, day, color, eraser, turning, unavailable, fail, ink }}
          size={eraser ? rubber : size}
          zoom={preview}
        />
      )}
      <div className="paint-sheet">
        <ToolBar {...{ t, pad, ink, eraser, erase, dark, paper, surface, turning, turn, unavailable }} />
        {!surface && (
          <div className="paint-paper" data-dark={dark || undefined}>
            <DrawingPad
              ref={pad}
              owner={me.id}
              label={t('Холст для рисунка', 'Drawing canvas')}
              onChange={setInk}
              disabled={!editing || saving}
              color={color}
              size={eraser ? rubber : size}
              eraser={eraser}
            />
            {!ink.image && !ink.drawing && (
              <span className="paint-prompt" aria-hidden="true">
                <img alt="" src="/paint/brush.webp" />
                {t('Рисуй здесь', 'Draw here')}
                <small>
                  {t('На стекле останутся только штрихи', 'Only your strokes appear on the glass')}
                </small>
              </span>
            )}
          </div>
        )}
        <Palette
          t={t}
          color={color}
          pick={(value) => {
            erase(false)
            tint(value)
          }}
        />
        <BrushSize
          {...{ t, eraser }}
          size={eraser ? rubber : size}
          resize={(value) => {
            turn(false)
            if (eraser) rub(value)
            else resize(value)
          }}
        />
      </div>
      {(!surface || !editing) && (
        <div
          className="paint-room"
          role="group"
          aria-label={t('Примерка', 'Preview') + ' · ' + t(...shapeNames[shape])}
        >
          <PaintPreview
            key={done ? 'ready' : 'draft'}
            {...{ entry, shape, day, reduced, t }}
            initialYaw={done ? (item?.bagYaw ?? bought.bagYaw ?? 0) : front.current}
            onYaw={done ? undefined : rememberYaw}
          />
          {editing && (
            <button
              className="paint-zoom"
              data-paint-zoom=""
              title={t('Рассмотреть шарик', 'Enlarge preview')}
              aria-label={t('Рассмотреть шарик', 'Enlarge preview')}
              disabled={ink.drawing || ink.loading}
              onClick={preview}
            >
              <Maximize2 size={16} aria-hidden />
            </button>
          )}
        </div>
      )}
      {editing && <FormChoices {...{ t, shape, pick }} disabled={ink.drawing} />}
      {done ? (
        <div className="paint-summary" role="status">
          <h3>{t('Шарик готов!', 'Your ornament is ready!')}</h3>
          <p>
            {!item
              ? t(
                  'Покупка прошла. Шарика уже нет в рюкзаке.',
                  'Purchase complete. The ornament has left your bag.',
                )
              : item.x != null
                ? t('Он уже на твоей ёлке.', 'It’s already on your tree.')
                : canHang
                  ? t('Он в рюкзаке. Можно сразу повесить на ёлку.', 'It’s in your bag, ready to hang.')
                  : t(
                      'Пока на ёлке нет места, шарик подождёт в рюкзаке.',
                      'Your tree is full. Your ornament is safe in your bag.',
                    )}
          </p>
          <div className="paint-actions">
            <button className="paint-action" data-paint-bag="" onClick={() => open('bag', item?.id)}>
              {t('В рюкзак', 'Open bag')}
            </button>
            {canHang && (
              <button className="paint-action honey" data-paint-hang="" onClick={() => ctx.choose(item)}>
                {t('Повесить', 'Hang it')}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="paint-summary">
          {review && (
            <>
              <h3>
                {name} · {t(...shapeNames[shape])}
              </h3>
              <p>{message()}</p>
            </>
          )}
          <div className="paint-cost">
            {review && need <= 0 && !saving && ready && !full ? (
              <>
                {t('Останется', 'Balance after purchase')} <Coins value={-need} />
              </>
            ) : (
              <>
                {t('У тебя', 'Balance')} <Coins value={me.coins} />
              </>
            )}
            {need > 0 && !full && (
              <span>
                {t('Ещё', 'Need')} <Coins value={need} />
              </span>
            )}
          </div>
          <div className="paint-actions">
            {review && (
              <button className="paint-action" data-paint-edit="" disabled={saving} onClick={edit}>
                {t('К рисунку', 'Edit')}
              </button>
            )}
            {saving ? (
              <button className="paint-action honey" disabled>
                {t('Создаём…', 'Making…')}
              </button>
            ) : offline ? (
              <button className="paint-action" disabled>
                {t('Нет связи', 'Offline')}
              </button>
            ) : checking ? (
              <button className="paint-action" disabled={!failed} onClick={verify} data-paint-verify="">
                {failed ? t('Проверить оплату', 'Check payment') : t('Проверяем…', 'Checking…')}
              </button>
            ) : full ? (
              <button
                className="paint-action"
                data-paint-room=""
                onClick={() => open('bag', { tab: 'toys', paint: origin })}
              >
                {t('Открыть рюкзак', 'Open bag')}
              </button>
            ) : need > 0 ? (
              <button
                className="paint-action honey"
                data-paint-earn=""
                onClick={() => open('games', { paint: origin })}
              >
                {t('Заработать', 'Earn coins')}
              </button>
            ) : review ? (
              <button
                className="paint-action honey"
                data-paint-confirm=""
                disabled={!ready}
                onClick={confirm}
              >
                {t('Купить', 'Buy')} <Coins value={PAINT_PRICE} />
              </button>
            ) : (
              <button
                className="paint-action honey"
                data-paint-buy=""
                disabled={!ready}
                onClick={preview}
              >
                {t('Создать', 'Create')} <Coins value={PAINT_PRICE} />
              </button>
            )}
          </div>
          {editing && (
            <div className="paint-help" role="status">
              {message()}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
