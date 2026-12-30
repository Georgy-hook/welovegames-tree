import { useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronRight, Eye } from 'lucide-react'
import { lanterns, clearingStatus, sparkLimit } from '../../shared/clearing.mjs'
import { reach } from './attachments'
import { createSnowSeat, revealSnowArt } from '../snowSeat'
import { airPath } from '../valley/air.js'
import { snowContact } from '../valley/snowContact.js'
import { shedSnow, watchSnowCover } from '../valley/snowCover.js'
import '../valley/brass-snow.css'
import { pulseLight } from '../nightLight.js'
import { motionAllowed } from '../motion.js'
import { playFx } from '../music/effects'
import './clearing.css'

const image = (key, lit) => '/clearing/' + key + (lit ? '-on.webp' : '-off.webp')
const spark = '/hud/top-gold.webp'

function startingLamp({ levels, earned, available }, lights, initial) {
  const choice = initial ?? (earned === sparkLimit && !available ? lights : null)
  const preferred = lanterns.findIndex((lamp) => lamp.key === choice)
  if (preferred >= 0) return preferred
  const started = levels.findIndex((level, i) => level > 0 && level < lanterns[i].goal)
  return started >= 0
    ? started
    : Math.max(
        0,
        lanterns.findIndex(({ goal }, i) => levels[i] < goal),
      )
}

// Footprints of the three 224px cutouts. The wide ice pedestal and the
// slightly off-centre berry base sit at different points in their squares.
const plinths = {
  // The cutouts end at 205 / 203 / 204. The 15px strip below the
  // decorated metal is painted stone and frost, buried in the snow.
  berry: { x: 118, y: 190, width: 124 },
  ice: { x: 111, y: 188, width: 137 },
  aurora: { x: 110, y: 189, width: 122 },
}

// The village owns the projected shadows and reflected light. This lets
// the snow texture show through screen blending, even between two lamps.
// It already moves with the camera, so no frame loop or zoom correction.
function useLanternGround(ref, pinned) {
  useLayoutEffect(() => {
    const spot = ref.current
    const game = spot.parentElement
    const view = game.querySelector(':scope > .view')
    const snow = snowContact(game, 'lantern')
    let seated = []
    const dock = pinned && game.querySelector(':scope > .chat-dock')
    const reflections = document.createElement('span')
    reflections.className = 'clearing-reflections'
    const feet = Array.from(spot.querySelectorAll('.clearing-post'), (el, channel) => {
      const key = el.dataset.lantern
      const projection = document.createElement('span')
      projection.dataset.kind = key
      projection.hidden = true
      const shade = document.createElement('span')
      shade.className = 'lamp-shadow'
      const pool = document.createElement('span')
      pool.className = 'lamp-spill'
      projection.append(shade, pool)
      reflections.append(projection)
      const seat = createSnowSeat(el.querySelector('.lamp-snow'), 'lantern')
      const glass = el.querySelector('.lamp-lens')
      return { el, seat, projection, key, channel, pool, glass }
    })
    game.querySelector(':scope > .village').append(reflections)
    const stopCover = watchSnowCover(spot, (level) => {
      for (const { el, key } of feet) el.style.setProperty('--fresh', level('lamp:' + key))
    })
    function lights() {
      const active = []
      const contacts = []
      // On short landscape screens the placement UI hides the lamp row.
      // Its reflections live in a different layer, behind the scene.
      const hidden = view?.hasAttribute('data-placing') && getComputedStyle(spot).visibility === 'hidden'
      const animate = game.classList.contains('night') && motionAllowed()
      for (const lamp of feet) {
        const { el, projection, location, glass, pool, channel } = lamp
        const lit = el.hasAttribute('data-lit')
        const ready = location && el.querySelector('img[data-snow-ready]')
        if (ready) contacts.push(lamp.contact)
        projection.hidden = !ready || hidden
        const pulse = animate && lit && !projection.hidden
        if (lamp.pulse !== pulse) {
          lamp.pulse = pulse
          lamp.source?.cancel()
          lamp.bounce?.cancel()
          if (pulse) {
            lamp.source = pulseLight(glass, channel, 0.26, 0.42)
            lamp.bounce = pulseLight(pool, channel, 0.48, 0.76)
          } else {
            glass.style.removeProperty('opacity')
            pool.style.removeProperty('opacity')
          }
        }
        projection.toggleAttribute('data-lit', lit && !projection.hidden)
        if (projection.hidden) continue
        projection.style.setProperty('--brass', el.style.getPropertyValue('--brass'))
        if (lit) active.push(location)
      }
      // The unlit lamps weigh just as much. Reuse their impressions during
      // pans, zoom and changes to daylight, weather or the flicker setting.
      if (contacts.length !== seated.length || contacts.some((p, i) => p !== seated[i])) {
        seated = contacts
        snow.update(contacts)
      }
      const old = game.clearingLights
      if (old?.length === active.length && active.every((p, i) => p === old[i])) return
      game.clearingLights = active
      game.dispatchEvent(new CustomEvent('clearing-lights', { detail: active }))
    }
    // On slow connections wait for each actual glass pane to decode.
    // Switching owners or finishing a lantern can replace just one pane.
    const watch = new MutationObserver(lights)
    watch.observe(spot, { subtree: true, attributeFilter: ['data-lit', 'data-snow-ready'] })
    if (view) watch.observe(view, { attributeFilter: ['data-placing'] })
    watch.observe(game, { attributeFilter: ['class'] })
    watch.observe(document.documentElement, { attributeFilter: ['data-motion'] })
    document.addEventListener('visibilitychange', lights)
    let cx, cy, width, height, size
    function position(w, h) {
      width = w
      height = h
      const portrait = w * 3 <= h * 2
      const unit = Math.max(w / (portrait ? 628 : 1672), h / 941)
      const minSize = 42
      size = Math.max(minSize, Math.min(126, h * 0.126, w * 0.154))
      // Leave room for a visitor to stop between the canopy and the lights.
      // Do not move the feet out to the fence or under an open chat.
      if (portrait) size = Math.max(36, Math.min(size, w * 0.124))
      const centre = portrait
        ? w * 0.862
        : w < h * 1.15
          ? w * 0.81
          : dock
            ? w * 0.766
            : Math.min(w * 0.837, w * 0.754 + size)
      // The last fence post on the wide map crosses the right-hand
      // light on large displays. Keep the whole brass base in the snow.
      const fence = w / 2 + (1418 - 836) * unit
      cx = Math.min(centre, w - size * 1.07, portrait ? w : fence - size * 0.95)
      const edge = dock ? dock.offsetLeft - 12 : w
      const canopyEdge = w / 2 + h / 4
      const room = (edge - canopyEdge) / 2
      if (dock && room < minSize) {
        size = Math.min(size, dock.offsetWidth / 4)
        cx = dock.offsetLeft + dock.offsetWidth / 2
        cy = h - 32 - size / 2
        game.style.setProperty('--lamp-clearance', h - cy + size * 0.7 + 12 + 'px')
      } else {
        if (dock) size = Math.min(size, room)
        cx = Math.min(cx, edge - size)
        cy = Math.min(h - 72, h / 2 + unit * (portrait ? 66 : 148)) - size * 0.33
        game.style.removeProperty('--lamp-clearance')
      }
      spot.style.setProperty('--map-cx', cx + 'px')
      spot.style.setProperty('--map-cy', cy + 'px')
      Object.assign(spot.style, {
        left: cx - size + 'px',
        top: cy - size / 2 + 'px',
        width: size * 2 + 'px',
        height: size + 'px',
      })
      feet.forEach((lamp, i) => {
        const { el, seat, projection, key } = lamp
        const side = i === 1 ? size : size * 0.81
        const base = cy + (i === 1 ? 0.26 : i === 0 ? 0.46 : 0.41) * size
        const x = cx + (i - 1) * size * 0.6
        const foot = plinths[key]
        const sole = side * (foot.y / 224)
        const axle = side * (foot.x / 224)
        const span = side * (foot.width / 224)
        const depth = Math.max(1.8, side * 0.055)
        lamp.contact = { id: key, x, y: base, width: span, depth, across: 0.45 }
        el.style.setProperty('--foot-y', sole + 'px')
        el.style.setProperty('--brass-side', side + 'px')
        const distance = airPath(base, h)
        el.style.setProperty('--air-path', distance)
        projection.style.setProperty('--air-path', distance)
        Object.assign(el.style, {
          left: x - cx + size - axle + 'px',
          top: base - sole - cy + size / 2 + 'px',
          width: side + 'px',
        })
        lamp.location = { x, y: base, size: side, key }
        projection.style.setProperty('--foot-x', axle + 'px')
        projection.style.setProperty('--foot-y', sole + 'px')
        Object.assign(projection.style, {
          left: x - axle + 'px',
          top: base - sole + 'px',
          width: side + 'px',
        })
        seat.update({
          x: axle,
          y: sole,
          width: span,
          depth,
          packed: true,
          profile: { edge: 0.4 },
          order: 2,
          mapX: x,
          mapY: base,
          mapWidth: w,
          mapHeight: h,
        })
      })
      lights()
    }
    function project(camera) {
      if (!camera) return
      const { x, y, scale, mapWidth: w, mapHeight: h, plant } = camera
      if (w !== width || h !== height) position(w, h)
      const left = x + (cx - size) * scale
      const top = y + (cy - size * 0.5) * scale
      // An invisible target must never take a pan or a drag over the tree.
      const row = (top + size * scale - plant.top) / plant.height
      const overlaps = row > 0 && top < plant.top + plant.height
      const bough = plant.left + plant.width * (0.5 + reach(Math.min(0.9, row)) + 0.07)
      const cut = overlaps ? Math.max(0, bough - left) : 0
      const right = Math.min(w, left + size * 2 * scale)
      const inert = !!(right - Math.max(0, left + cut) < 40 || top >= h || top + size * scale <= 0)
      // Only trim the hit area. The art retains its exact world position,
      // and the unobstructed lamp still opens all three choices.
      spot.style.setProperty('--lamp-cut', cut / scale + 'px')
      if (spot.inert !== inert) spot.inert = inert
    }
    const move = (e) => project(e.detail)
    game.addEventListener('field-camera', move)
    project(game.fieldCamera)
    return () => {
      watch.disconnect()
      stopCover()
      snow.dispose()
      document.removeEventListener('visibilitychange', lights)
      reflections.remove()
      delete game.clearingLights
      game.dispatchEvent(new CustomEvent('clearing-lights', { detail: [] }))
      game.removeEventListener('field-camera', move)
      game.style.removeProperty('--lamp-clearance')
      for (const { seat, source, bounce } of feet) {
        seat.remove()
        source?.cancel()
        bounce?.cancel()
      }
    }
  }, [ref, pinned])
}

export function Clearing({ tree, guest, t, blocked, open, pinned }) {
  const root = useRef(null)
  const pending = useRef(null)
  useLayoutEffect(() => () => pending.current?.(), [blocked, guest, tree?.id])
  useLanternGround(root, pinned)
  const status = clearingStatus(tree)
  const { levels, available } = status
  const label =
    t('Огни поляны', 'Clearing lights') + (available ? t(' · Искр ', ' · Sparks ') + available : '')

  function choose(event) {
    pending.current?.()
    const counter = root.current.querySelector('.lamp-counter')?.getBoundingClientRect()
    const { clientX, clientY, detail } = event
    if (
      detail &&
      counter &&
      clientY >= counter.top &&
      clientY <= counter.bottom &&
      clientX >= counter.left &&
      clientX <= counter.right
    )
      return open('lantern')
    const rect = event.currentTarget.getBoundingClientRect()
    // The transparent margins between the three cutouts straddle the
    // thirds of the button, even when the camera moves or zooms.
    const x = (clientX - rect.left) / rect.width
    const i = detail ? (x < 1 / 3 ? 0 : x > 2 / 3 ? 2 : 1) : startingLamp(status, tree?.lights)
    const key = lanterns[i].key
    const post = root.current.querySelector('[data-lantern="' + key + '"]')
    if (!shedSnow(post, 'lamp:' + key)) return open('lantern', key)

    // On phones the panel covers the entire lamp. Leave a beat for
    // the snow to fall. A newer gesture always takes priority.
    const controller = new AbortController()
    const cancel = () => {
      clearTimeout(timer)
      controller.abort()
      pending.current = null
    }
    const timer = setTimeout(() => {
      cancel()
      if (post.isConnected && !document.hidden && !post.closest('[inert], .game[data-modal]')) {
        open('lantern', key)
      }
    }, 205)
    pending.current = cancel
    for (const type of ['pointerdown', 'keydown', 'popstate', 'pagehide']) {
      window.addEventListener(type, cancel, { capture: true, signal: controller.signal })
    }
  }

  return (
    <div ref={root} className="clearing-lamps">
      <div className="clearing-art" aria-hidden="true">
        {lanterns.map(({ key, goal }, i) => {
          const lit = levels[i] === goal
          return (
            <span
              key={key}
              className="clearing-post"
              data-lantern={key}
              data-lit={lit || undefined}
              style={{ '--brass': 'url(' + image(key, lit) + ')' }}
            >
              <span className="lamp-snow" />
              <img
                key={image(key, lit)}
                alt=""
                src={image(key, lit)}
                onLoad={revealSnowArt}
                draggable={false}
                width="224"
                height="224"
              />
              <span className="lamp-lens" />
              <span className="brass-frost" />
            </span>
          )
        })}
        {!guest && !blocked && available > 0 && (
          <span className="lamp-counter">
            <img src={spark} alt="" />
            {available}
          </span>
        )}
      </div>
      {!guest && (
        <button
          className="clearing-open"
          data-clearing-open=""
          type="button"
          disabled={blocked}
          aria-label={label}
          title={label}
          onClick={choose}
        />
      )}
    </div>
  )
}

export function LanternPanel({ ctx: { t, lang, me, open, act, status, notify }, initial }) {
  const clearing = clearingStatus(me)
  const { levels, available, earned } = clearing
  const [picked, pick] = useState(() => startingLamp(clearing, me.lights, initial))
  const { key, goal, [lang]: name } = lanterns[picked]
  const level = levels[picked]
  const left = goal - level
  const current = key === me.lights
  const [busy, wait] = useState(false)
  const pending = useRef(false)
  const panel = useRef(null)
  const [failed, fail] = useState(false)
  const [added, setAdded] = useState(null)
  const find = !!left && !available
  async function apply() {
    if (pending.current || status !== 'online' || find || (!left && current)) return
    pending.current = true
    wait(true)
    fail(false)
    try {
      await act(left ? { type: 'kindle', key, before: level } : { type: 'lights', key })
      if (!panel.current?.isConnected) return
      if (left > 1) {
        setAdded(picked)
        playFx('sparkle', { scope: 'tree' })
      } else {
        open(null)
        playFx(left ? 'growth' : 'hang', { scope: 'tree' })
        notify(
          left
            ? t('Горит фонарь «' + name + '»! +1 подкормка', name + ' is lit! +1 plant food')
            : t('На ёлке новые огни', 'Your tree lights have changed'),
        )
      }
    } catch {
      fail(true)
    } finally {
      pending.current = false
      wait(false)
    }
  }
  return (
    <section className="lamplight" ref={panel}>
      <div className="lamplight-row" role="group" aria-label={t('Выбери фонарь', 'Choose a lantern')}>
        {lanterns.map(({ key: k, goal: g, [lang]: label }, i) => {
          const lit = levels[i] === g
          return (
            <button
              type="button"
              key={k}
              data-lantern-choice={k}
              aria-pressed={i === picked}
              disabled={busy}
              onClick={() => {
                pick(i)
                fail(false)
                setAdded(null)
              }}
            >
              <span className="lamp-glass" data-lit={lit || undefined}>
                <img src={image(k, lit)} alt="" width="224" height="224" />
              </span>
              <span className="lamp-caption">
                <span>{label}</span>
                <b>
                  {lit ? (
                    <>
                      <Check size={14} strokeWidth={3.5} aria-hidden="true" />
                      {k === me.lights ? t('На ёлке', 'On tree') : t('Горит', 'Lit')}
                    </>
                  ) : (
                    levels[i] + ' / ' + g
                  )}
                </b>
              </span>
            </button>
          )
        })}
      </div>
      <div className="lamp-controls">
        <div className="lamplight-trail">
          <b>
            <img alt="" src={spark} />
            {t('Искры', 'Sparks left')} <strong data-sparks={available}>{available}</strong>
          </b>
          <button type="button" className="textbtn" onClick={() => open('discoveries')}>
            {t('Находки Ути', 'Ducky’s finds')}
            <ChevronRight size={16} />
          </button>
        </div>
        <div className="lamp-detail" aria-live="polite" aria-atomic="true">
          <div className="lamp-slots">
            <span aria-hidden="true">
              {Array.from({ length: goal }, (_, i) => (
                <img
                  key={i}
                  alt=""
                  src={spark}
                  data-full={i < level || undefined}
                  data-arrived={(added === picked && i === level - 1) || undefined}
                />
              ))}
            </span>
            <b
              data-lantern-progress={level + '/' + goal}
              aria-label={t('Вложено искр', 'Sparks added') + ' ' + level + '/' + goal}
            >
              {level}/{goal}
            </b>
          </div>
          <div className="lamp-outcome">
            <strong>
              {left
                ? left === 1
                  ? t('Осталась 1 искра', '1 more spark')
                  : t('Осталось 2 искры', '2 more sparks')
                : current
                  ? t('Огни на ёлке', 'On your tree')
                  : name}
            </strong>
            <p>
              {left ? (
                <>
                  {added === picked && (
                    <span className="sr-only">{t('Искра на месте! ', 'Spark saved! ')}</span>
                  )}
                  {t('Новые огни и 1 подкормка', 'New lights and 1 plant food')}
                  <img alt="" src="/art/food.webp" />
                </>
              ) : (
                t('Меняй огни в любое время.', 'Switch lights any time.')
              )}
            </p>
          </div>
          {failed && (
            <p role="alert">
              {t(
                'Не получилось. Проверь связь и попробуй ещё раз.',
                'Check your connection and try again.',
              )}
            </p>
          )}
        </div>
        <div className="lamp-actions">
          <button
            type="button"
            data-lantern-try=""
            className="textbtn"
            disabled={busy}
            onClick={() => open('tree', key)}
          >
            <Eye size={18} />
            {t('Примерить', 'Preview')}
          </button>
          {find ? (
            <button
              type="button"
              className="btn"
              data-find-sparks=""
              onClick={() => open('discoveries')}
            >
              {t('Найти искры', 'Find sparks')}
            </button>
          ) : (
            <button
              type="button"
              className="btn"
              data-kindle=""
              disabled={busy || status !== 'online'}
              onClick={(e) => {
                if (e.detail > 1) return
                if (!left && current) open(null)
                else apply()
              }}
              onKeyDown={(e) => {
                if (e.repeat && (e.key === ' ' || e.key === 'Enter')) e.preventDefault()
              }}
            >
              {busy
                ? '…'
                : !left
                  ? current
                    ? t('К ёлке', 'Back to tree')
                    : t('Включить на ёлке', 'Use on tree')
                  : left === 1
                    ? t('Зажечь за 1 искру', 'Light for 1 spark')
                    : t('Вложить 1 искру', 'Add 1 spark')}
            </button>
          )}
        </div>
        {earned < sparkLimit && (
          <small>
            {t(
              'Первые пять находок Ути дают по искре.',
              'Your first five finds in Ducky’s album each earn a spark.',
            )}
          </small>
        )}
      </div>
    </section>
  )
}
