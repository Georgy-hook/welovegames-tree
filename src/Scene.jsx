import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, RotateCcw } from 'lucide-react'
import Tree from './tree/Tree'
import { GeneticsButton, hasGenealogy } from './tree/Genealogy'
import { LabShortcut } from './tree/LabShortcut'
import { Presents } from './tree/Presents'
import { useNightField } from './tree/nightField.js'
import FigureField from './tree/FigureField'
import { communityFigures, outerPresents } from './tree/figureSeats.js'
import { reach } from './tree/attachments'
import { arrange, arrangeView, visiblePosition } from './tree/layout'
import { distance2, MAX_OVERLAP } from './tree/perches'
import { paintUrl } from '../shared/paint.mjs'
import { treeSpace } from '../shared/ornaments.mjs'
import { hud, meter } from './session'
import TopperPicker from './tree/TopperPicker'
import { Topper, useCanopy, useSurface } from './tree/Canopy'
import { growth } from './tree/growth'
import { stageFor, stages } from './tree/stages'
import { useCamera, limit } from './tree/camera'
import { useTreeMotion, catchOrnament, tapOrnament, tapBough } from './tree/ornament-motion'
import { nudge } from './tree/sway'
import { spinFromSwipe } from './tree/spin'
import { carryGlass } from './tree/glassContacts.js'
import { defaultLook } from '../shared/baubles.mjs'
import { Bauble, lookLabel, toyTitle } from './tree/Bauble'
import { motif } from './tree/mounts'
import GrowthMark from './tree/GrowthMark'
import { useGrowthFrame } from './tree/growthFrame'
import { useSharedGrowth } from './tree/sharedGrowth'
import MutationReveal from './tree/MutationReveal'
import { hitPosition, hitsNeedles, nearbyOrnament } from './tree/hitPose'
import { onStrand } from './tree/tinselPath.js'
import Shapes from './tree/Shapes'
import DuckTip from './guide/DuckTip'
import { carriedTarget, gripOffset, holdDrag } from './tree/dragOrnament'
import { useTinselDrag, TinselEditor } from './tree/Tinsel'
import './tree/dragOrnament.css'
import './tree/visit-glow.css'

function styleFor(p, diameter) {
  return {
    left: p.x * 100 + '%',
    top: p.y * 100 + '%',
    width: diameter * (p.scale ?? 1) + '%',
  }
}

// A secondary action makes the growth meter a group of two buttons.
// Both the scene and the compact HUD use the same choice.
export function meterActionFor({ guest, shared, me }, visit) {
  if (guest) return visit?.id === guest.id ? 'visit' : null
  if (shared) return 'lab'
  return hasGenealogy(me) ? 'genetics' : null
}

function Scene({ ctx }) {
  const {
    me,
    world,
    turns,
    open,
    day,
    act,
    treeLookup: lookup,
    shared,
    guest,
    selected,
    choose,
    t,
    notify,
    tree,
    snow,
    lang,
  } = ctx
  const { height, seed, species, color, secondary, crown, tips, tinsel, tinselKey, tinselHidden } = tree
  const threading = ctx.threading && !shared && !guest
  const key = guest?.id || (shared ? 'world' : 'my')
  const sharedHeight = useSharedGrowth(key, height, tree.items, world.online >= 60)
  const model = useMemo(
    () => ({
      ...growth({
        height: sharedHeight,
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
      treeKey: key,
    }),
    [
      key,
      sharedHeight,
      seed,
      species,
      color,
      secondary,
      crown,
      tips,
      tinselHidden,
      tinselKey,
      tinsel?.phase,
      tinsel?.turns,
      tinsel?.sag,
      JSON.stringify(tinsel?.pins),
    ],
  )
  const view = useRef(null)
  const ref = useRef()
  const [cursor, setCursor] = useState({ x: 0.5, y: 0.55 })
  const [offered, offer] = useState(false)
  function aim(point) {
    offer(false)
    setCursor(point)
  }
  function aimAtBranch(e) {
    if (busy || e.defaultPrevented || !e.isPrimary) return
    const p = point(e)
    // A second tap confirms the offered hook even when the wire snapped to a real needle.
    if (offered && distance2(p, ghost.point) < (diameter * 0.004) ** 2) return
    aim({ ...p, pointer: true })
  }
  const [shape, reshape] = useState('classic')
  const [finish, recolor] = useState('original')
  const [busy, wait] = useState(false)
  const {
    detail,
    frameHeight,
    frameScale,
    page,
    move,
    size,
    edge,
    reveal,
    side,
    half,
    claim,
    autoPan,
    onPage,
    zoomKeys,
    overview,
    panTo,
    style,
    clipTop,
  } = useCamera(view, sharedHeight, key, threading ? 'tinsel' : ctx.screening, {
    selected: !!selected,
    disabled: busy || !!ctx.topperChoice,
  })
  useGrowthFrame(ref, key, sharedHeight, size, detail)
  const showSpot = useRef(reveal)
  showSpot.current = reveal
  const openPanel = useRef(open)
  openPanel.current = open
  const placing = useRef(null)
  const pending = useRef(false)
  const activeSelection = useRef({ selected })
  if (activeSelection.current.selected?.id !== selected?.id) activeSelection.current = { selected }

  function focusPicker() {
    placing.current?.focus({ preventScroll: true })
  }
  function changePage(next) {
    move(next)
    panTo(0.5)
    if (selected) {
      const y = next ? Math.min(cursor.y, edge) : Math.max(cursor.y, 1 - edge)
      aim({ x: limit(cursor.x, 0.5 - reach(y), 0.5 + reach(y)), y })
      focusPicker()
    }
  }
  const full = useMemo(
    () => !!selected && selected.x == null && treeSpace(tree).full,
    [tree.items, height, selected],
  )
  const { surface, capture } = useSurface(model)
  const layout = surface?.layout
  const own = !guest && !shared
  const [moving, setMoving] = useState(null)
  const drag = own && !selected && moving?.model === model ? moving : null
  const gesture = useRef(null)
  const turningId = useRef(null)
  const landed = useRef(null)
  const { positions, diameter, nearest, start, blocked, suggest, alternative } = useMemo(
    () =>
      drag?.placement ??
      (selected && !full
        ? arrange(tree.items, sharedHeight, selected, model)
        : (layout ?? arrangeView(tree.items, model))),
    [tree.items, sharedHeight, selected, full, model, layout, drag?.placement],
  )
  const requested = visiblePosition(cursor, size, page, detail)
  const preview = selected && !full ? nearest(requested, onPage) : null
  const community = !guest && shared
  const figures = community ? communityFigures : (tree.figurines ?? [])
  const visit = ctx.meterAction === 'visit' ? ctx.visitChanges : null
  const newIds = visit?.newIds
  const [replay, repeat] = useState(0)
  const [visitPulse, pulse] = useState(false)
  const splitMeter = !!ctx.meterAction
  const MeterContainer = splitMeter ? 'div' : 'button'
  const Readout = splitMeter ? 'button' : React.Fragment
  const [lastCopy, rememberCopy] = useState(null)
  const star = useRef(null)
  const { topperChoice, previewTopper } = ctx
  const choosing = own && !selected && !!topperChoice
  const topper = (choosing ? topperChoice : tree.topper) || 'gold'
  const { mounted, locate } = useCanopy(surface, positions, diameter)
  // Hook hints live in camera space. Keep the centre of every face free,
  // even when a loaded print shifts a little to follow its real twig.
  const occupied = useMemo(
    () =>
      own && (threading || tree.tinsel?.turns)
        ? mounted.map(({ point }) => ({
            x: point.x * 100,
            y: point.y * 100 + 0.06 * diameter * (point.scale ?? 1),
            radius: 0.4 * diameter * (point.scale ?? 1),
          }))
        : undefined,
    [own, threading, tree.tinsel?.turns, mounted, diameter],
  )
  const { start: pullTinsel, hints: tinselHints } = useTinselDrag({
    ctx,
    model,
    surface,
    occupied,
    tree,
    ref,
    own,
    selected,
    choosing,
    busy,
    autoPan,
  })
  // A threaded tree supplies absolute WebGL poses each frame. Keep the
  // native button's layout box as its local coordinate space, even across
  // consecutive refits. It only needs a compositor transform to follow.
  const boxes = useMemo(() => (layout ? new WeakMap() : null), [!!layout, surface?.hasGlass])
  const fitted = useMemo(
    () =>
      mounted.map(({ item, point }) => {
        let home = boxes?.get(item)
        if (boxes && !home) {
          home = { point, diameter, style: styleFor(point, diameter) }
          boxes.set(item, home)
        }
        return { id: item.id, ...defaultLook(item), entry: lookup(item), point, home }
      }),
    [mounted, lookup, boxes, diameter],
  )
  // A refit changes branch positions, not the identity or native layout of
  // the buttons. Keep their React nodes until the next gift. Hover and focus
  // follow the last frame actually drawn, even in the middle of a move.
  const hanging = !selected && !drag && layout?.hanging
  const handles = useMemo(
    () =>
      hanging &&
      hanging.map((item) => {
        const home = boxes.get(item)
        return {
          id: item.id,
          ...defaultLook(item),
          entry: lookup(item),
          home,
          point: home.point,
        }
      }),
    [hanging, boxes, lookup],
  )
  const targets = handles || fitted
  // A transparent corner of the rectangular tree can still show a full
  // visitor. Test the actual fir only on a plausible visitor press. Ornament
  // hit slop, tinsel and the visible branches keep their usual priority.
  useLayoutEffect(() => {
    const plant = ref.current
    plant.coversScene = (x, y) => {
      const box = plant.getBoundingClientRect()
      if (!box.width || !box.height || plant.querySelector('.winter-fir[data-waiting]')) return true
      const u = (x - box.left) / box.width,
        v = (y - box.top) / box.height
      if (hitsNeedles(surface, model, u, v)) return true
      if (onStrand(plant.querySelector('.winter-fir canvas')?.tinselPath, box, x, y)) return true
      const radius = guest ? Math.max(17, box.width * diameter * 0.005) : 17
      return (
        nearbyOrnament(plant.querySelectorAll('.hanging[data-ornament]'), targets, box, x, y, radius) !=
        null
      )
    }
    return () => {
      delete plant.coversScene
    }
  }, [model, surface, targets, guest, diameter])
  const buttonSize = handles ? null : diameter
  const ghostPoint = drag?.hook ?? preview
  const ghostItem = drag?.item ?? selected
  const { shape: ghostShape, finish: ghostFinish } = drag ? defaultLook(drag.item) : { shape, finish }
  const seat = useMemo(
    () => ghostPoint && locate(ghostPoint),
    [ghostPoint?.x, ghostPoint?.y, ghostPoint?.scale, locate],
  )
  const showSeat =
    drag?.valid && drag.point && seat && distance2(drag.point, seat) > (diameter * 0.002) ** 2
  const ghost = useMemo(
    () =>
      ghostPoint && {
        id: 'preview',
        point: drag?.point ?? seat,
        carried: !!drag?.point,
        source: ghostItem.id,
        bagYaw: ghostItem.bagYaw,
        shape: ghostShape,
        finish: ghostFinish,
        entry: lookup(ghostItem),
      },
    [seat, drag?.point, drag?.item.id, ghostShape, ghostFinish, lookup, ghostItem],
  )
  const crowded = community && (world.online >= 60 || tree.items.length >= 60)
  const sceneGhost = drag?.floating ? null : ghost
  const carriedYaw = drag?.frame ? Math.round(turns.target(drag.item.id)) % 360 : 0
  const decorations = useMemo(
    () => ({
      treeKey: key,
      turns,
      crowded,
      topper: shared && !guest ? 'community' : topper,
      items: sceneGhost ? [...fitted, sceneGhost] : fitted,
      diameter,
      surface,
    }),
    [key, shared, guest, topper, fitted, sceneGhost, diameter, surface, crowded, turns],
  )
  // Do not wait for a placement round trip to start downloading local
  // artwork. Hover previews, remote emotes and the warm-up queue stay separate.
  const upcoming = useMemo(
    () => (crowded ? new Set(tree.items.map((item) => motif(lookup(item)))) : null),
    [crowded, tree.items, lookup],
  )
  // Don't append preload links to the document head during a growth
  // commit. Native images share the exact same request mode as CSS and
  // the worker's bridge. Keep one warm reference per visible local URL.
  const [backup, setBackup] = useState(null)
  const warming = useRef(new Map())
  useEffect(() => () => warming.current.clear(), [])
  useEffect(() => {
    const images = warming.current
    for (const url of images.keys()) if (!upcoming?.has(url)) images.delete(url)
    if (!upcoming) return
    for (const url of upcoming) {
      if (images.has(url) || !/^\/(?:art|tree)\//.test(url)) continue
      const image = new Image()
      image.decoding = 'async'
      image.fetchPriority = 'high'
      images.set(url, image)
      image.onerror = () => {
        if (images.get(url) !== image) return
        React.startTransition(() => setBackup((old) => new Set([...(old ?? []), url])))
      }
      image.src = url
    }
  }, [upcoming])
  const dense = community || fitted.length >= 60
  // Glass can arrive before the first gift. A local print can then share
  // the exact image being decoded for the curved mesh. On a stalled or
  // failed print, restore the independent 2D copy with its own retry path.
  const glass = crowded && surface?.hasGlass
  const recovery = useRef(0)
  useEffect(() => {
    if (!glass) {
      recovery.current = 0
      return
    }
    const root = ref.current
    // A continuous stream of gifts must not keep restarting this deadline.
    recovery.current ||= performance.now() + 4000
    let timer
    function check() {
      recovery.current = 0
      // An unprojected catalog print already has the full native face.
      // Keep the retry path for missing meshes, broken downloads and
      // custom drawings. Healthy CSS images need no duplicate <img>.
      const pending = new Set()
      for (const el of root.querySelectorAll('.hanging:not([data-projected]) > .bauble-live')) {
        const { src } = el.dataset
        const image = warming.current.get(src)
        if (!image?.naturalWidth || !el.parentElement.hasAttribute('data-solid')) pending.add(src)
      }
      if (pending.size)
        React.startTransition(() => setBackup((old) => new Set([...(old ?? []), ...pending])))
    }
    timer = setTimeout(check, Math.max(0, recovery.current - performance.now()))
    return () => clearTimeout(timer)
  }, [glass, fitted])
  // Reuse immutable artwork across copies. Twitch faces retain individual
  // playback clocks, the remote queue and their CORS recovery.
  const artFor = useMemo(() => {
    const byEntry = new WeakMap()
    return (entry, shape, finish) => {
      const variant = shape + ':' + finish
      let variants = byEntry.get(entry)
      if (!variants) {
        variants = new Map()
        byEntry.set(entry, variants)
      }
      if (!variants.has(variant)) {
        const src = motif(entry)
        const live =
          glass &&
          (/^\/(art|tree)\/[\w/-]+\.webp$/.test(src) ||
            (entry.painted && src === paintUrl(entry.key))) &&
          !entry.key.startsWith('twitch_') &&
          !backup?.has(src) &&
          glass(shape)
        variants.set(
          variant,
          live ? (
            <span
              className="bauble bauble-live"
              aria-hidden="true"
              data-src={src}
              style={{ '--art': 'url(' + src + ')' }}
            />
          ) : (
            <Bauble entry={entry} shape={shape} finish={finish} dense={dense} />
          ),
        )
      }
      return variants.get(variant)
    }
  }, [dense, glass, backup])
  const edit = useRef()
  edit.current = (id) => {
    const item = tree.items.find((item) => item.id === id)
    if (item && own && !moving && !busy && !choosing) choose(item)
  }
  // During a refit the renderer is still showing the previous immutable
  // copies. Resolve authors and actions against that same list exactly once.
  const visibleCopies = community && (hanging || tree.items)
  const ornaments = useMemo(() => {
    // Keep the entire community collection at one Tab stop. Copy order stays
    // stable when the tree grows or other players send more ornaments.
    const current = targets.findIndex(({ id }) => id === lastCopy)
    const authors = visibleCopies && new Map(visibleCopies.map((item) => [item.id, item.authorId]))
    function turnKey(event, id) {
      if (!event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false
      if (!['Home', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return false
      event.preventDefault()
      const angle = turns.target(id)
      const next = event.key === 'Home' ? 0 : angle + (event.key === 'ArrowLeft' ? -15 : 15)
      turns.release(id, next, own || authors?.get(id) === me.id)
      return true
    }
    function browse(event, index) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      const count = targets.length
      const next = {
        ArrowLeft: (index + count - 1) % count,
        ArrowRight: (index + 1) % count,
        Home: 0,
        End: count - 1,
      }[event.key]
      if (!Number.isInteger(next)) return
      event.preventDefault()
      ref.current.querySelectorAll('button.hanging')[next]?.focus({ preventScroll: true })
    }
    const hint = community
      ? t(
          'Стрелки выбирают игрушку, с Shift поворачивают. Enter покажет автора.',
          'Use arrow keys to select, Shift and arrows to turn, Enter to see the author.',
        )
      : own
        ? t(
            'Проведите вбок или нажмите Shift со стрелками для поворота. Удерживайте или нажмите F2, чтобы перевесить. Enter откроет рюкзак.',
            'Swipe sideways or use Shift and arrows to turn. Hold or press F2 to move. Enter opens your bag.',
          )
        : undefined
    const author = community ? ' · ' + t('Кто повесил?', 'Who hung it?') : ''
    return targets.map(({ id, shape, finish, point, entry, home }, index) => {
      const fresh = newIds?.has(id)
      const look = { key: entry.key, shape, finish }
      const name = [toyTitle(look, entry, t), lookLabel(look, t)].filter(Boolean).join(' · ')
      const attrs = {
        className: 'hanging',
        'data-new-ornament': fresh || undefined,
        style: home?.style ?? styleFor(point, buttonSize),
        'data-shape': shape,
        'data-finish': finish,
        'data-ornament': id,
        title: fresh
          ? t('Новая игрушка · ', 'New ornament · ') + name
          : own
            ? name +
              ' · ' +
              t('Вбок — повернуть, зажать — перевесить', 'Swipe sideways to turn, hold to move')
            : name + ' · ' + t('Проведите вбок, чтобы повернуть', 'Swipe sideways to turn'),
        onPointerEnter: (event) => {
          if (event.pointerType !== 'mouse' || event.buttons || turns.animating(id)) return
          const p = home ? hitPosition(event.currentTarget, point) : point
          nudge(event.currentTarget, p.x < 0.5 ? -1.35 : 1.35)
        },
      }
      const bauble = artFor(entry, shape, finish)
      if (home && bauble.type === 'span') attrs.className += ' fitted-glass'
      return (own || community) && !selected && !threading ? (
        <button
          {...attrs}
          key={id}
          type="button"
          tabIndex={community && index !== Math.max(current, 0) ? -1 : 0}
          onKeyDown={(event) => {
            if (turnKey(event, id)) return
            if (community) return browse(event, index)
            if (event.key !== 'F2' || event.repeat) return
            event.preventDefault()
            edit.current(id)
          }}
          aria-keyshortcuts={
            (community ? 'ArrowLeft ArrowRight Home End' : 'F2') +
            ' Shift+ArrowLeft Shift+ArrowRight Shift+Home'
          }
          aria-description={hint}
          onFocus={(event) => {
            if (community) rememberCopy(id)
            if (event.currentTarget.matches(':focus-visible')) {
              const p = home ? hitPosition(event.currentTarget, point) : point
              showSpot.current(p.y, p.x)
            }
          }}
          onClick={(event) => {
            tapOrnament(event.currentTarget, point)
            openPanel.current(community ? 'ornament' : 'bag', id)
          }}
          aria-haspopup="dialog"
          aria-label={name + author}
        >
          {bauble}
        </button>
      ) : !own && !community ? (
        <button
          {...attrs}
          key={id}
          type="button"
          aria-haspopup="dialog"
          aria-label={attrs.title}
          aria-keyshortcuts="Shift+ArrowLeft Shift+ArrowRight Shift+Home"
          onKeyDown={(event) => turnKey(event, id)}
          onClick={(event) => {
            tapOrnament(event.currentTarget, point)
            openPanel.current('ornament', id)
          }}
        >
          {bauble}
        </button>
      ) : (
        <button {...attrs} key={id} type="button" inert>
          {bauble}
        </button>
      )
    })
  }, [
    targets,
    artFor,
    buttonSize,
    own,
    community,
    !!selected,
    threading,
    t,
    lastCopy,
    newIds,
    turns,
    me.id,
    visibleCopies,
  ])
  useNightField(ref, model, day, tree.lights, decorations.topper)
  useTreeMotion(ref, key, model, tree.topper)
  const previous = useRef(me)
  useEffect(() => {
    const earlier = previous.current
    if (
      earlier.id === me.id &&
      !(me.mutagen && !earlier.mutagen) &&
      (earlier.color !== me.color ||
        earlier.species !== me.species ||
        earlier.secondary !== me.secondary)
    ) {
      const colors = {
        green: t('зелёная', 'green'),
        blue: t('голубая', 'blue'),
        orange: t('оранжевая', 'orange'),
        violet: t('фиолетовая', 'violet'),
      }
      const species = { spruce: t('Ель', 'Spruce'), fir: t('Пихта', 'Fir'), pine: t('Сосна', 'Pine') }
      const timer = setTimeout(
        () =>
          notify(
            species[me.species] +
              ' · ' +
              colors[me.color] +
              (me.secondary ? ' + ' + colors[me.secondary] : '') +
              (me.height > earlier.height ? t(' · +10 см', ' · +10 cm') : ''),
          ),
        100,
      )
      previous.current = me
      return () => clearTimeout(timer)
    }
    previous.current = me
  }, [me.id, me.color, me.species, me.secondary, me.height, me.mutagen, ctx.modalOpen])
  const returning = useRef(null)
  // A second tab may take the last place while this picker is open.
  // Reopen the same item with its updated capacity and no competing hint.
  useLayoutEffect(() => {
    if (full) open('bag', selected.id)
  }, [full, selected?.id])
  useLayoutEffect(() => {
    if (!selected) {
      const last = returning.current
      returning.current = null
      if (!last || last.key !== key || !own || ref.current.closest('[inert]')) return
      const spot = positions.find((p) => p.item.id === last.id)
      const node = Array.from(ref.current.querySelectorAll('button.hanging')).find(
        (el) => el.dataset.ornament === last.id,
      )
      if (node && spot) {
        reveal(spot.point.y, spot.point.x)
        node.focus({ preventScroll: true })
        nudge(node, spot.point.x < 0.5 ? -1.35 : 1.35)
        if (last.confirmed) catchOrnament(node, spot.point)
      } else if (!document.querySelector('.shade')) {
        document.querySelector('.game .actions .azure')?.focus({ preventScroll: true })
      }
      return
    }
    if (full) return
    returning.current = { id: selected.id, key }
    const look = defaultLook(selected)
    reshape(look.shape)
    recolor(look.finish)
    const initial = start ?? suggest(onPage)
    aim(initial)
    reveal(initial.y, initial.x)
    focusPicker()
  }, [selected?.id, key])
  useLayoutEffect(() => {
    if (!preview || !detail) return
    // The upper part can fill up long before the wider base. Don't let
    // keyboard confirmation place a hidden ornament on the opposite page.
    if (!onPage(preview)) {
      highlight()
      return
    }
    // Never move the branch away between a mouse hover and pointerdown.
    // Keyboard navigation still reveals hooks beyond the current edge.
    if (!cursor.pointer && Math.abs(preview.x - 0.5 - side) > half - 0.06) panTo(preview.x)
  }, [preview?.x, preview?.y, cursor.pointer, half, edge, detail, page, side])
  const { index, from, next } = stageFor(height)
  const stage = stages[index][lang]
  const progress = next ? Math.round((100 * (height - from)) / (next - from)) : 100
  function point(e) {
    const r = ref.current.getBoundingClientRect()
    const y = limit((e.clientY - r.top) / r.height, 0.17, 0.87)
    return { x: limit((e.clientX - r.left) / r.width, 0.5 - reach(y), 0.5 + reach(y)), y }
  }
  // A turn follows the finger even if growth or resizing changes the
  // camera. Rehanging needs both the original branches and camera.
  useLayoutEffect(() => {
    if (!gesture.current) return
    if (turningId.current && tree.items.some((item) => item.id === turningId.current)) return
    gesture.current()
    gesture.current = null
  }, [model, tree.items, size, detail])
  useLayoutEffect(() => {
    return () => {
      gesture.current?.()
      gesture.current = null
    }
  }, [turns, own, selected, choosing, threading])
  useLayoutEffect(() => {
    if (!landed.current || moving) return
    const { id, owner } = landed.current
    landed.current = null
    if (!own || owner !== me.id || selected || ref.current.closest('[inert],[data-modal]')) return
    const target = mounted.find((p) => p.item.id === id)
    const button = Array.from(ref.current.querySelectorAll('button.hanging')).find(
      (node) => node.dataset.ornament === id,
    )
    if (target && button) {
      catchOrnament(button, target.point)
      nudge(button, target.point.x < 0.5 ? -1.3 : 1.3)
    }
  }, [moving, mounted, own, me.id, selected])
  async function drop(held, target) {
    if (
      !target.valid ||
      pending.current ||
      !ref.current ||
      ref.current.closest('[inert],[data-modal]')
    ) {
      setMoving(null)
      return
    }
    const { item } = held
    const { x, y } = target.hook
    pending.current = true
    wait(true)
    setMoving({ ...held, hook: target.hook, valid: true })
    try {
      // Omitting shape preserves the original, even if another tab changed it.
      await act({ type: 'place', id: item.id, x, y })
      if (ref.current) landed.current = { id: item.id, owner: me.id }
    } catch (error) {
      if (error.message === 'BRANCH_BUSY') {
        notify(
          t('Эта ветка уже занята. Попробуйте соседнюю.', 'That branch is taken. Try a nearby one.'),
        )
      } else if (error.message === 'TREE_FULL') {
        notify(
          t('На ёлке нет свободных мест. Подкормите её.', 'The tree is full. Feed it to make room.'),
        )
      }
    } finally {
      pending.current = false
      wait(false)
      setMoving(null)
    }
  }
  function grab(e) {
    // Reset any stale click guard from an interrupted pan. Ownership then
    // transfers to a drag only when a decoration actually claims the pointer.
    if (
      threading ||
      selected ||
      choosing ||
      busy ||
      pending.current ||
      moving ||
      !e.isPrimary ||
      e.button !== 0
    )
      return
    const root = e.currentTarget
    const button = e.target.closest('button.hanging')
    if (!button && e.target !== root) return
    const box = root.getBoundingClientRect()
    if (!box.width || !box.height || root.querySelector('.winter-fir[data-waiting]')) return
    // Mobile hit testing can retarget an exposed loop to a nearby button.
    // Glass under the pointer wins, then visible foil, then the extra tap area.
    const toys = root.querySelectorAll('button.hanging')
    const id = button?.dataset.ornament ?? nearbyOrnament(toys, targets, box, e.clientX, e.clientY, 17)
    const index = targets.findIndex((target) => target.id === id)
    const toy = toys[index]
    const rect = toy?.getBoundingClientRect()
    const grip = rect && gripOffset(e, rect)
    const onGlass = grip && Math.hypot(grip.x, grip.y) <= rect.width / 2
    if (own && !onGlass && tree.tinsel?.turns && pullTinsel(e, button)) {
      claim(e)
      return
    }
    const item = tree.items.find((item) => item.id === id)
    if (!item || !toy || !rect.width || !rect.height) return
    claim(e)
    let held
    let brush
    const targetAt = (event) => {
      const target = carriedTarget(root, held, event, view.current.getBoundingClientRect())
      // The final pointerup can include the entire swipe on a slow phone.
      if (target.point) brush?.(target.point, performance.now())
      return target
    }
    const scale = 180 / Math.max(92, rect.width * 1.6)
    // A previous throw can keep moving between pointerdown and the first
    // horizontal movement. Take over the pose the player is seeing now.
    let original
    const degrees = (dx) => (original ??= turns.angle(id)) + dx * scale
    turningId.current = own ? null : id
    gesture.current = holdDrag(e, {
      autoPan,
      turnOnly: !own,
      onTurn(dx) {
        turningId.current = id
        if (e.pointerType !== 'touch' && !('turning' in root.dataset)) root.dataset.turning = ''
        turns.preview(id, degrees(dx))
      },
      onTurnEnd(dx, _down, velocity) {
        gesture.current = null
        turningId.current = null
        delete root.dataset.turning
        const owned = own || (community && item.authorId === me.id)
        const swing = turns.release(id, degrees(dx), owned, spinFromSwipe(velocity, scale))
        if (swing) nudge(toy, swing, { kind: 'turn' })
      },
      onPick(down) {
        const placement = arrange(tree.items, height, item, model)
        if (!placement.start) return false
        // A hook can move a few pixels when it seats on real needles.
        // Test a drop against the neighbours the player actually sees.
        const neighbours = targets.flatMap((other, i) =>
          other.id === id ? [] : [{ point: hitPosition(toys[i], other.point) }],
        )
        held = { model, item, placement, neighbours, grip, down, startBox: box, size, page, detail }
        brush = carryGlass(root, toy, toys, down.timeStamp)
        tapOrnament(toy, targets[index].point)
      },
      onMove(event, camera) {
        if (camera) held.page = camera.page
        setMoving({ ...held, ...targetAt(event) })
      },
      onRelease(event) {
        gesture.current = null
        drop(held, targetAt(event))
      },
      onCancel() {
        gesture.current = null
        if (turningId.current === id) {
          turningId.current = null
          delete root.dataset.turning
          turns.cancel(id)
        }
        setMoving(null)
      },
    })
  }
  // Expand small targets into empty space, never over a neighbouring toy.
  function pickNearby(e) {
    const root = e.currentTarget
    if (
      threading ||
      selected ||
      moving ||
      !e.detail ||
      e.target !== root ||
      root.hasAttribute('data-panning')
    )
      return
    if (root.querySelector('.winter-fir[data-waiting]')) return
    const box = root.getBoundingClientRect()
    if (!box.width || !box.height) return
    const toys = root.querySelectorAll('.hanging[data-ornament]')
    // A close tap is also an inspection on a guest's branch.
    const radius = guest ? Math.max(17, box.width * diameter * 0.005) : 17
    const id = nearbyOrnament(toys, targets, box, e.clientX, e.clientY, radius)
    if (id != null) {
      const index = targets.findIndex((target) => target.id === id)
      tapOrnament(toys[index], targets[index].point)
      open(own ? 'bag' : 'ornament', id)
      return
    }
    const x = (e.clientX - box.left) / box.width
    const y = (e.clientY - box.top) / box.height
    tapBough(root, surface, model, x, y)
  }
  function highlight() {
    const spot = alternative(requested, onPage)
    offer(true)
    setCursor(spot)
    reveal(spot.y, spot.x)
    focusPicker()
  }
  async function place() {
    if (pending.current || !preview) return
    const gap = diameter * 0.008 * (1 - MAX_OVERLAP)
    const onToy = mounted.some(({ point }) => distance2(point, requested) < gap ** 2)
    if (!onPage(preview) || (!offered && (onToy || blocked(requested)))) {
      highlight()
      return
    }
    const request = activeSelection.current
    pending.current = true
    wait(true)
    try {
      await act({ type: 'place', id: selected.id, x: preview.x, y: preview.y, shape, finish })
      if (selected.bagYaw) turns.placed(selected)
      if (activeSelection.current !== request) return
      if (returning.current) returning.current.confirmed = true
      const cheered = ctx.decorateGuide?.placed(selected.id)
      choose(null)
      if (!cheered) notify(t('Игрушка на ветке!', 'Ornament placed!'), 'placed')
    } catch (error) {
      if (activeSelection.current !== request) return
      if (error.message === 'BRANCH_BUSY') highlight()
      if (error.message === 'TREE_FULL') open('bag', selected.id)
    } finally {
      pending.current = false
      wait(false)
    }
  }
  function steer(e) {
    if (pending.current) return
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault()
      if (!e.repeat) place()
      return
    }
    if (detail && (e.key === 'PageUp' || e.key === 'PageDown')) {
      e.preventDefault()
      changePage(e.key === 'PageUp' ? 1 : 0)
      return
    }
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      const y = e.key === 'Home' ? 0.17 : 0.87
      aim({ x: 0.5, y })
      reveal(y)
      return
    }
    const d = {
      ArrowLeft: [-0.05, 0],
      ArrowRight: [0.05, 0],
      ArrowUp: [0, -0.055],
      ArrowDown: [0, 0.055],
    }[e.key]
    if (!d) return
    e.preventDefault()
    const y = limit(cursor.y + d[1], 0.17, 0.87)
    const x = limit(cursor.x + d[0], 0.5 - reach(y), 0.5 + reach(y))
    reveal(y, x)
    aim({ x, y })
  }
  return (
    <>
      <div
        className="view"
        ref={view}
        role="group"
        tabIndex={threading ? -1 : 0}
        aria-label={t('Поляна', 'Clearing')}
        aria-description={t(
          'Колесо мыши или два пальца меняют масштаб. С клавиатуры используйте плюс и минус, стрелки для перемещения и 0 для сброса. Enter — поприветствовать гостя в сценке.',
          'Zoom with the mouse wheel, pinch or use plus and minus. Move with the arrow keys and press 0 to reset. Press Enter to greet a visitor during a scene.',
        )}
        aria-keyshortcuts="+ - 0 PageUp PageDown ArrowLeft ArrowRight ArrowUp ArrowDown Enter Space"
        onKeyDown={zoomKeys}
        data-view={key}
        data-figurines={figures.join(',') || undefined}
        data-visit-pulse={visit && visitPulse ? '' : undefined}
        data-many-new={newIds?.size > 14 || undefined}
        data-tree-seed={seed}
        data-tree-species={species}
        data-tree-color={color}
        data-tree-crown={crown}
        data-detail={detail || undefined}
        data-page={detail ? page : undefined}
        data-clip-top={clipTop || undefined}
        data-placing={!!selected || undefined}
        data-dragging={drag && (drag.valid ? 'ready' : drag.outside ? 'cancel' : 'held')}
      >
        <div
          className="plant"
          data-threading={threading || undefined}
          onPointerDown={grab}
          ref={ref}
          onClick={pickNearby}
          style={style}
        >
          <div className="ground" />
          <Tree
            tree={tree}
            day={day}
            model={model}
            snow={snow}
            upcoming={upcoming}
            onSurface={capture}
            decorations={decorations}
          />
          <React.Fragment key={key}>
            <Topper
              surface={surface}
              shared={shared && !guest}
              value={topper}
              anchor={star}
              interactive={!selected && !threading}
              t={t}
              expanded={choosing}
              reveal={() => reveal(0)}
              toggle={
                own && !selected && !threading
                  ? () => previewTopper(choosing ? null : topper)
                  : undefined
              }
            />
            <Presents
              model={model}
              lights={tree.lights}
              topper={decorations.topper}
              day={day}
              t={t}
              locked={!!selected || choosing || threading}
              reveal={reveal}
              reduced={ctx.reduced}
            />
            {ornaments}
          </React.Fragment>
          {tinselHints}
          {showSeat && (
            <span
              className="drag-seat"
              aria-hidden="true"
              style={{ left: seat.x * 100 + '%', top: seat.y * 100 + '%' }}
            />
          )}
          {drag && (
            <div
              className="hanging preview"
              aria-hidden="true"
              data-ornament="preview"
              data-shape={ghostShape}
              data-finish={ghostFinish}
              data-floating={drag.floating || undefined}
              data-snap={showSeat || undefined}
              data-offered={drag.valid || undefined}
              style={styleFor(ghost.point, diameter)}
            >
              <Bauble entry={ghost.entry} shape={ghostShape} finish={ghostFinish} />
            </div>
          )}
          {preview && (
            <>
              <button
                ref={placing}
                aria-busy={busy}
                aria-description={t(
                  'Стрелки для перемещения, Enter для подтверждения, Esc для отмены.',
                  'Move with arrow keys, press Enter to place or Escape to cancel.',
                )}
                aria-label={t('Выберите ветку', 'Pick a branch')}
                aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Home End PageUp PageDown Enter Escape"
                className="place"
                onKeyDown={steer}
                onPointerDown={(e) => {
                  // Wait for a tap or actual drag. The first finger of a pinch
                  // must not pull the preview away from the selected branch.
                  if (e.pointerType !== 'touch') aimAtBranch(e)
                }}
                onPointerUp={(e) => {
                  if (e.pointerType === 'touch') aimAtBranch(e)
                }}
                onPointerMove={(e) => {
                  if (
                    !busy &&
                    (!offered || e.buttons) &&
                    (e.pointerType === 'touch' || e.buttons || e.movementX || e.movementY)
                  )
                    aim({ ...point(e), pointer: true })
                }}
                onClick={() => place()}
              />
              <div
                className="hanging preview"
                data-ornament="preview"
                data-offered={offered || undefined}
                data-shape={shape}
                data-finish={finish}
                style={styleFor(ghost.point, diameter)}
              >
                <Bauble key={shape} entry={lookup(selected)} shape={shape} finish={finish} />
                {ctx.decorateGuide && (
                  <img
                    src="/guide/pointer.webp"
                    className="duck-perch-arrow"
                    data-right={ghost.point.x < 0.5 || undefined}
                    alt=""
                    draggable={false}
                  />
                )}
              </div>
            </>
          )}
          {community && ctx.mutationReveal && (
            <MutationReveal
              key={ctx.mutationReveal.round}
              reveal={ctx.mutationReveal}
              reduced={ctx.reduced}
            />
          )}
        </div>
        <GrowthMark
          visit={visit}
          replay={replay}
          onVisitPulse={pulse}
          ownHeight={me.height}
          plant={ref}
          treeKey={key}
          height={height}
          lang={lang}
          reduced={ctx.reduced}
          blocked={
            !!(
              ctx.previewChoice ||
              ctx.mutationActive ||
              selected ||
              threading ||
              ctx.topperChoice ||
              ctx.visiting ||
              ctx.modalOpen ||
              ctx.status !== 'online'
            )
          }
        />
      </div>
      <FigureField
        day={day}
        scope={key}
        visiting={!own && !ctx.screening}
        ids={figures}
        overview={overview}
        outerGifts={community || outerPresents(frameHeight, sharedHeight)}
        poses={community ? undefined : tree.figurePoses}
        gnomeColors={community ? undefined : tree.gnomeColors}
        editable={own && !ctx.modalOpen && !ctx.screening && ctx.status === 'online'}
        act={act}
        claim={claim}
        scale={figures.length ? frameScale : 1}
        t={t}
        open={open}
        locked={!!(threading || selected || choosing || drag || ctx.visiting || ctx.previewChoice)}
      />
      {drag?.frame && (
        <div
          aria-hidden="true"
          className="drag-float fir-sample"
          data-visible={drag.floating || undefined}
          data-cancel={drag.outside || undefined}
          data-turn={carriedYaw || undefined}
          style={carriedYaw ? { ...drag.frame, '--glass-yaw': carriedYaw + 'deg' } : drag.frame}
        >
          <Bauble entry={ghost.entry} shape={ghostShape} finish={ghostFinish} />
        </div>
      )}
      {threading && (
        <TinselEditor
          {...{ autoPan, claim, reveal, zoomKeys }}
          ctx={ctx}
          model={model}
          plant={ref}
          surface={surface}
          occupied={occupied}
        />
      )}
      {choosing && (
        <TopperPicker
          ctx={ctx}
          value={topper}
          preview={previewTopper}
          close={() => previewTopper(null)}
          anchor={star}
        />
      )}
      {threading || ctx.previewChoice ? null : !selected ? (
        <MeterContainer
          {...(splitMeter ? { role: 'group' } : { type: 'button', onClick: () => open('tree') })}
          className={'growth glass' + (splitMeter ? ' has-' + ctx.meterAction : '')}
          title={t('Стадии роста и снег', 'Growth stages and snow')}
          aria-label={
            (guest?.name || (shared ? t('Общая ёлка', 'Shared tree') : t('Моя ёлка', 'My tree'))) +
            ' · ' +
            stage +
            ' · ' +
            meter(height, t) +
            (!guest && !community && next
              ? ' · ' +
                t(
                  'до следующей стадии ещё ' + (next - height) + ' см',
                  next - height + ' cm until the next stage',
                )
              : '') +
            ' · ' +
            (shared
              ? t('Очки помощи общей ёлке', 'Shared tree help points') + ' ' + world.contribution
              : t('Голоса', 'Votes') + ' ' + tree.votes) +
            ' · ' +
            t('Подробнее', 'Details')
          }
        >
          <Readout
            {...(splitMeter
              ? {
                  type: 'button',
                  className: 'growth-read',
                  onClick: () => open('tree'),
                  'aria-label': t('Стадии роста и снег', 'Growth stages and snow'),
                }
              : {})}
          >
            {shared ? (
              <>
                <span className="world-full">WELOVEGAMES</span>
                <span className="world-short">{t('Общая', 'Shared')}</span>
              </>
            ) : (
              <span title={guest?.name}>{guest ? guest.name : stage}</span>
            )}
            <i />
            <img src={hud('ruler')} alt={t('Высота', 'Height')} />
            {meter(height, t)}
            {!guest && !community && !!next && (
              <small className="growth-until" title={t('До следующей стадии', 'Until the next stage')}>
                {t('ещё ' + (next - height) + ' см', next - height + ' cm left')}
              </small>
            )}
            <i className="vote-separator" />
            <span className="tree-votes">
              {ctx.feedback && !guest ? (
                <strong key={height} className="tree-credit" aria-hidden="true">
                  {ctx.feedback === 'feed' ? '+10' : <img alt="" src={hud('heart-toy')} />}
                </strong>
              ) : shared ? (
                <>
                  <img
                    src={hud('friend')}
                    alt={t('Очки помощи общей ёлке', 'Shared tree help points')}
                  />
                  {world.contribution}
                </>
              ) : (
                <>
                  <img src={hud('love')} alt={t('Голоса', 'Votes')} />
                  {tree.votes}
                </>
              )}
            </span>
            <ChevronRight className="stage-more" size={15} />
            {next && (
              <progress
                aria-hidden="true"
                tabIndex={-1}
                className="growth-progress"
                value={progress}
                max="100"
              />
            )}
          </Readout>
          {ctx.meterAction === 'genetics' && <GeneticsButton ctx={ctx} />}
          {community && <LabShortcut ctx={ctx} />}
          {visit && (
            <VisitReplay
              visit={visit}
              t={t}
              onReplay={() => {
                if (detail) overview()
                repeat((n) => n + 1)
              }}
            />
          )}
        </MeterContainer>
      ) : (
        <Shapes
          {...{ shape, finish, t, busy, offered }}
          guided={!!ctx.decorateGuide && !!preview}
          entry={lookup(selected)}
          setShape={reshape}
          setFinish={recolor}
          back={focusPicker}
          cancel={() => choose(null)}
          confirm={place}
        />
      )}
      {preview && ctx.decorateGuide && (
        <DuckTip
          t={t}
          step="branch"
          target=".place"
          reduced={ctx.reduced}
          skip={ctx.decorateGuide.skip}
          text={
            offered
              ? t(
                  'Там тесно. Нашла свободную ветку! Нажми «Сюда».',
                  'It’s crowded there. Tap Here to use this free branch.',
                )
              : t(
                  'Нажми на ветку или на ✓, чтобы повесить здесь.',
                  'Tap a branch, or press ✓ to hang it here.',
                )
          }
        />
      )}
    </>
  )
}

function VisitReplay({ visit, t, onReplay }) {
  const count = visit.newIds.size
  const gain = visit.to > visit.from ? '+' + meter(visit.to - visit.from, t) : ''
  const label = [
    t('Показать изменения ещё раз', 'Show changes again'),
    gain,
    count > 0 && t('Новых игрушек — ', 'New ornaments — ') + count,
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <button type="button" data-visit-replay="" onClick={onReplay} title={label} aria-label={label}>
      <RotateCcw size={15} strokeWidth={2.6} aria-hidden="true" />
      {gain && <b>{gain}</b>}
      {count > 0 && (
        <b>
          <img alt="" src={hud('heart-toy')} />+{count}
        </b>
      )}
    </button>
  )
}

// Socket.IO also carries chat and leaderboard updates. They don't move any ornaments.
export default React.memo(
  Scene,
  ({ ctx: a }, { ctx: b }) =>
    a.modalOpen === b.modalOpen &&
    a.meterAction === b.meterAction &&
    a.visitChanges === b.visitChanges &&
    a.visiting === b.visiting &&
    a.status === b.status &&
    a.previewChoice === b.previewChoice &&
    a.mutationActive === b.mutationActive &&
    a.mutationReveal === b.mutationReveal &&
    a.mutationWinner === b.mutationWinner &&
    a.threading === b.threading &&
    a.threadKey === b.threadKey &&
    a.topperChoice === b.topperChoice &&
    a.screening === b.screening &&
    a.me === b.me &&
    a.turns === b.turns &&
    a.shared === b.shared &&
    (!a.shared ||
      (a.world.items === b.world.items &&
        a.world.height === b.world.height &&
        a.tree.genome === b.tree.genome &&
        a.lab.round === b.lab.round &&
        a.lab.phase === b.lab.phase &&
        a.lab.goal === b.lab.goal &&
        a.lab.donated === b.lab.donated &&
        a.world.contribution === b.world.contribution &&
        a.world.topper === b.world.topper &&
        a.world.online >= 60 === b.world.online >= 60)) &&
    a.guest === b.guest &&
    a.selected === b.selected &&
    a.decorateGuide === b.decorateGuide &&
    a.reduced === b.reduced &&
    a.day === b.day &&
    a.snow === b.snow &&
    a.feedback === b.feedback &&
    a.showArt === b.showArt &&
    a.catalog === b.catalog &&
    a.lang === b.lang,
)
