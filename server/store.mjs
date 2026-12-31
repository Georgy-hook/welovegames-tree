import { kinds, medalCount, coinWindow } from '../shared/arcade.mjs'
import { createArcadeRanks } from './arcade-ranks.mjs'
import { createGeneAuction, readAuctionAlert } from './geneAuction.mjs'
import { AUCTION_LIMIT, AUCTION_MAX_PRICE } from '../shared/geneAuction.mjs'
import { indexSeed } from '../shared/live-tree.mjs'
import {
  MUTAGEN_CHANCE,
  COLLECT_MS,
  POLL_MS,
  labView,
  mutationFor,
  settleLab,
} from '../shared/world-lab.mjs'
import { defaultLook, finishes, shapes } from '../shared/baubles.mjs'
import { isPaint, PAINT_PRICE, PAINT_MAX, paintShapes } from '../shared/paint.mjs'
import { renderPaint } from './paint.mjs'
import { discoveryBit, discoveryCount } from '../shared/discoveries.mjs'
import { defaultLights, lightClearing } from '../shared/clearing.mjs'
import {
  CROWN_IDS,
  GENE_VIAL_LIMIT,
  GENE_SEND_LIMIT,
  FRIEND_LIMIT,
  TRAITS,
  donorTraits,
  graftCount,
  graftChanges,
  graftPreview,
  graftStatus,
  hybrid,
} from '../shared/genes.mjs'
import { BAG_CAPACITY } from '../shared/limits.mjs'
import { AVATAR_LIMIT, AVATAR_WINDOW, AVATAR_MAX_BYTES } from '../shared/avatar.mjs'
import { treeSpace } from '../shared/ornaments.mjs'
import { DRAW, HOUR, HOURLY_COINS } from '../shared/draw.mjs'
import { byId, slots } from '../shared/cosmetics.mjs'
import { toppers } from '../src/toppers.js'
import { DEFAULT_TINSEL, tinsels } from '../shared/tinsels.mjs'
import { figureIds, gnomeColors, gnomeIds, isGnome } from '../shared/figurines.mjs'
import { nicknameInfo, playerText } from '../shared/nickname.mjs'
import { branchPoint, findRoom } from './placement.mjs'
import { DatabaseSync } from 'node:sqlite'
import { randomInt, randomUUID, randomBytes, hash as digest } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

const colors = ['green', 'blue', 'orange', 'violet']
const species = ['fir', 'spruce', 'pine']
const pick = (arr) => arr[randomInt(arr.length)]
const different = (arr, prev, reserved) => pick(arr.filter((v) => v !== prev && v !== reserved))
const hash = (token) => digest('sha256', token, 'hex')
const uuid = randomUUID
const topperPrices = new Map(toppers.map(({ key, price }) => [key, price]))
const tinselPrices = new Map(tinsels.map(({ key, price }) => [key, price]))
const rarityIndex = new Map(['common', 'rare', 'epic', 'legendary'].map((key, i) => [key, i]))
const weights = [60, 28, 10, 2]

// Pick rarity before the ornament so catalog growth never inflates GIF odds.
function drawPool(entries) {
  const pools = weights.map(() => [])
  for (const entry of entries) pools[rarityIndex.get(entry.rarity)].push(entry)
  return pools
}

function drawAvailable(pools) {
  const total = pools.reduce((sum, pool, i) => sum + (pool.length ? weights[i] : 0), 0)
  let n = randomInt(total)
  for (const [i, pool] of pools.entries()) {
    if (!pool.length) continue
    n -= weights[i]
    if (n < 0) return pick(pool)
  }
}

function createRewards(catalog, percent) {
  const emotes = [...catalog.values()].filter((c) => !c.hidden && c.key.startsWith('twitch_'))
  const channel = emotes.filter((c) => /^wlg/i.test(c.name))
  const twitch = drawPool(emotes)
  const local = drawPool(basic)
  // Keep the original rarity weights, falling back to classic designs only for an empty pool.
  const eligible = (entry) => entry.rarity !== 'common'
  const rareEmotes = emotes.filter(eligible)
  const prizes = drawPool(rareEmotes.length ? rareEmotes : basic.filter(eligible))
  function roll() {
    const n = percent()
    const tier = n < 60 ? 0 : n < 88 ? 1 : n < 98 ? 2 : 3
    return pick(twitch[tier].length && percent() < 95 ? twitch[tier] : local[tier]).key
  }
  const item = (key = roll()) => ({ id: uuid(), key, x: null, y: null, shared: false })
  const lotteryGift = () => item(drawAvailable(prizes).key)
  function starter() {
    const items = []
    let available = emotes
    let fallback = basic
    while (items.length < 3) {
      // Static and animated versions of the same emote count as one design.
      const source = !items.length && channel.length ? channel : available.length ? available : fallback
      const chosen = drawAvailable(drawPool(source))
      items.push(item(chosen.key))
      if (available.length) available = available.filter((c) => c.name !== chosen.name)
      else fallback = fallback.filter((c) => c.key !== chosen.key)
    }
    return items
  }
  return { item, starter, lotteryGift }
}
const basic = [
  'Алый шар',
  'Синий шар',
  'Колокольчик',
  'Пряник',
  'Котёнок',
  'Леденец',
  'Пингвин',
  'Полумесяц',
].map((name, i) => ({
  key: 'toy' + (i + 1),
  name,
  image: '/art/toy' + (i + 1) + '.webp',
  price: [32, 36, 40, 64, 70, 100, 120, 180][i],
  rarity: ['common', 'common', 'common', 'rare', 'rare', 'epic', 'epic', 'legendary'][i],
}))

export class GameError extends Error {}
export function check(condition, code = 'INVALID') {
  if (!condition) throw new GameError(code)
}

function drawKind(n) {
  check(Number.isInteger(n) && n >= 0 && n < 100)
  if (n < 8) return 'coins'
  if (n < 11) return 'gift'
  if (n === 11) return 'jackpot'
  return 'miss'
}

// Canonical route order gives equivalent edits the same receipt and tree revision.
function readTinsel({ turns, phase, sag, pins }) {
  check(Number.isInteger(turns) && turns >= 0 && turns <= 5)
  check(Number.isInteger(phase) && phase >= 0 && phase <= 359)
  check(Number.isInteger(sag) && sag >= 0 && sag <= 100)
  const trim = { turns, phase, sag }
  if (pins === undefined) return trim
  check(Array.isArray(pins) && pins.length <= 15)
  const hooks = []
  const slots = new Set()
  for (const pin of pins) {
    check(pin && typeof pin === 'object' && !Array.isArray(pin) && Object.keys(pin).length === 3)
    const { slot, x, y } = pin
    // Turning the garland off may submit its last positions. Forget them.
    check(Number.isInteger(slot) && slot >= 1 && slot < (turns || 5) * 72 && !slots.has(slot))
    check(Number.isInteger(x) && x >= 5 && x <= 95)
    check(Number.isInteger(y) && y >= 15 && y <= 88)
    slots.add(slot)
    hooks.push({ slot, x, y })
  }
  if (turns && hooks.length) trim.pins = hooks.sort((a, b) => a.slot - b.slot)
  return trim
}

function equipTinsel(player, key) {
  check(tinselPrices.has(key), 'TINSEL_MISSING')
  check(player.tinsels.includes(key), 'TINSEL_LOCKED')
  player.tinselKey = key
  if (player.tinsel?.turns) player.tinselHidden = false
}

function copyTinsel(trim) {
  return { ...trim, ...(trim.pins && { pins: trim.pins.map((pin) => ({ ...pin })) }) }
}

function sameTinsel(a, b) {
  if (!a || !b || a.turns !== b.turns || a.phase !== b.phase || a.sag !== b.sag) return false
  if (a.pins?.length !== b.pins?.length) return false
  return (
    !a.pins ||
    a.pins.every(({ slot, x, y }, i) => {
      const pin = b.pins[i]
      return slot === pin.slot && x === pin.x && y === pin.y
    })
  )
}

function checkRequestId(id) {
  check(typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id))
}

function makeVial(sender, createdAt) {
  return { id: uuid(), from: sender.id, name: sender.name, ...donorTraits(sender), createdAt }
}

const auctionFields = new Map([
  ['auctionList', ['price', 'preview']],
  ['auctionCancel', ['id']],
  ['auctionBid', ['id', 'price', 'previous', 'preview']],
  ['auctionBuy', ['id', 'price', 'previous', 'preview']],
])
const geneFields = new Map([
  ...auctionFields,
  ['readAuction', ['id', 'through']],
  ['sendGene', ['to']],
  ['friend', ['to', 'added']],
  ['discardGene', ['id']],
  ['graft', ['id', 'trait', 'preview']],
])

function checkFigureAction(a) {
  check(figureIds.includes(a.id))
  const keys = ['type', 'id', 'requestId', 'includeMe']
  if (a.type === 'figurine') {
    check(typeof a.visible === 'boolean')
    keys.push('visible')
    if (a.visible && isGnome(a.id) && Object.hasOwn(a, 'color')) {
      check(gnomeColors.includes(a.color))
      keys.push('color')
    }
  } else if (a.reset === true) {
    keys.push('reset')
  } else {
    if (Object.hasOwn(a, 'x') || Object.hasOwn(a, 'y')) {
      check(Number.isFinite(a.x) && a.x >= 0 && a.x <= 1)
      check(Number.isFinite(a.y) && a.y >= 0 && a.y <= 1)
      keys.push('x', 'y')
    }
    check(Number.isFinite(a.angle) && a.angle >= 0 && a.angle < 360)
    keys.push('angle')
  }
  check(Object.keys(a).every((key) => keys.includes(key)))
}

function clearFigurePose(player, id) {
  if (!player.figurePoses?.[id]) return
  delete player.figurePoses[id]
  if (!Object.keys(player.figurePoses).length) delete player.figurePoses
}

function setGnomeColor(player, id, color) {
  if (color === 'red') {
    if (!player.gnomeColors) return
    delete player.gnomeColors[id]
    if (!Object.keys(player.gnomeColors).length) delete player.gnomeColors
  } else {
    player.gnomeColors ??= {}
    player.gnomeColors[id] = color
  }
}

const stylesOrnament = (type) => type === 'style' || type === 'place' || type === 'share'
const styleKeys = ['type', 'id', 'shape', 'finish', 'requestId', 'includeMe']
function checkOrnamentStyle(a) {
  if (a.type === 'style') check(Object.keys(a).every((key) => styleKeys.includes(key)))
  check(a.shape === undefined || shapes.includes(a.shape))
  check(a.finish === undefined || finishes.includes(a.finish))
}

// Bind a retry to the original action, even when JSON fields arrive in a different order.
function fingerprint(action, tinsel) {
  if (action.type === 'paint') {
    checkRequestId(action.requestId)
    check(action.price === PAINT_PRICE, 'PAINT_PRICE')
    check(paintShapes.includes(action.shape))
    check(typeof action.image === 'string' && action.image.length <= PAINT_MAX, 'PAINT')
    check(action.surface === undefined || typeof action.surface === 'boolean')
    // Old receipts stay valid for their full 24 hours, including upgrades
    // mid-checkout. Bind the new format to the prepared image and receipt.
    const fields = [action.type, action.requestId, action.image, action.shape, action.price]
    if (action.surface) fields.push(true)
    if (action.yaw !== undefined) {
      check(Number.isInteger(action.yaw) && action.yaw >= 0 && action.yaw < 360)
      if (action.yaw) fields.push(action.yaw)
    }
    return hash(JSON.stringify(fields))
  }
  const { type, id, target, key, x, y, name, text, avatar, style, purchase } = action
  const auction = auctionFields.has(type)
  const ornament = stylesOrnament(type)
  // Keep the original alphabetical order for receipts persisted across upgrades.
  const payload = {
    added: type === 'friend' ? action.added : undefined,
    angle: type === 'figurePose' ? action.angle : undefined,
    avatar,
    before: type === 'kindle' ? action.before : undefined,
    color: type === 'figurine' ? action.color : undefined,
    finish: ornament ? action.finish : undefined,
    id,
    key,
    name,
    phase: type === 'tinsel' ? action.phase : undefined,
    pins: tinsel?.pins,
    preview: type === 'graft' || auction ? action.preview : undefined,
    previous: auction ? action.previous : undefined,
    price: type === 'buyTinsel' || auction ? action.price : undefined,
    purchase,
    reset: type === 'figurePose' ? action.reset : undefined,
    round: type === 'labDonate' || type === 'labVote' ? action.round : undefined,
    sag: type === 'tinsel' ? action.sag : undefined,
    shape: ornament ? action.shape : undefined,
    style,
    target,
    text,
    through: type === 'readAuction' ? action.through : undefined,
    to: type === 'sendGene' || type === 'friend' ? action.to : undefined,
    trait: type === 'graft' ? action.trait : undefined,
    turns: type === 'tinsel' ? action.turns : undefined,
    type,
    visible: type === 'figurine' ? action.visible : undefined,
    x,
    y,
  }
  const sorted = (value) =>
    Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, value[key]]),
    )
  if (payload.style && typeof payload.style === 'object' && !Array.isArray(payload.style))
    payload.style = sorted(payload.style)
  return hash(JSON.stringify(payload))
}

const hasCustomShape = ({ shape }) => shape !== 'classic' && shapes.includes(shape)

// Recover only evidence that belongs to this player. A donated or stolen
// toy can arrive already reshaped and shared, but it always arrives unplaced.
// Each feed added 10 cm and, like a share, one contribution point.
function legacyDiscoveries(p) {
  let bits = 0
  const feeds = Math.max(0, ((p.height ?? 110) - 110) / 10)
  if (feeds > 0) bits |= discoveryBit('feed')
  for (const item of p.items ?? []) {
    if (item.x == null || item.y == null) continue
    bits |= discoveryBit('place')
    if (hasCustomShape(item)) {
      bits |= discoveryBit('shape')
      break
    }
  }
  // Hiding tinsel preserves its previously confirmed wrap.
  if (p.tinsel?.turns > 0) bits |= discoveryBit('tinsel')
  if (p.giftAt > 0) bits |= discoveryBit('gift')
  if (kinds.some((kind) => p.arcade?.[kind]?.normal > 0 || p.arcade?.[kind]?.medal > 0))
    bits |= discoveryBit('arcade')
  if (p.contribution > feeds || p.voted?.length || p.donatedRound || p.ballot?.round)
    bits |= discoveryBit('together')
  return bits
}

const defaultStyle = Object.freeze(Object.fromEntries(slots.map((slot) => [slot, ''])))

function customize(p, style, purchase = []) {
  check(style && typeof style === 'object' && !Array.isArray(style))
  check(Array.isArray(purchase) && purchase.length <= slots.length)
  const confirmed = new Set(purchase)
  check(confirmed.size === purchase.length)
  const next = { ...p.style }
  const purchased = []
  let spent = 0
  for (const [slot, id] of Object.entries(style)) {
    check(slots.includes(slot) && typeof id === 'string')
    next[slot] = id
    if (!id) continue
    const option = byId.get(id)
    check(option?.slot === slot, 'ITEM')
    if (option.discoveries != null) {
      check(discoveryCount(p) >= option.discoveries, 'ITEM')
      continue
    }
    if (option.medals != null) {
      // Only server records grant these. A purchase confirmation must remain invalid.
      check(medalCount(p.arcade) >= option.medals, 'ITEM')
      continue
    }
    if (option.price === 0) continue
    const approved = confirmed.delete(id)
    if (p.unlocked.includes(id)) continue
    check(approved, 'ITEM')
    check(Number.isSafeInteger(option.price) && option.price > 0)
    purchased.push(id)
    spent += option.price
  }
  // Reject confirmations for unequipped or free items. Replaying a paid selection is free.
  check(!confirmed.size)
  check(p.coins >= spent, 'COINS')
  p.coins -= spent
  p.unlocked.push(...purchased)
  p.style = next
  return { spent, purchased }
}

function publicList(values, previous) {
  return previous?.length === values.length && values.every((value, i) => value === previous[i])
    ? previous
    : [...values]
}

function publicPoses(poses, previous) {
  if (
    previous &&
    figureIds.every((id) => {
      const a = poses[id]
      const b = previous[id]
      return a === b || (a && b && a.x === b.x && a.y === b.y && a.angle === b.angle)
    })
  )
    return previous
  return structuredClone(poses)
}

function publicData(p, online, previous) {
  const { id, name, avatar, twitch, height, votes, contribution, color, secondary, species, seed } = p
  return {
    id,
    name,
    avatar: p.style.portrait ? '' : avatar,
    style: { ...p.style },
    twitch,
    twitchName: p.twitchName,
    topper: p.topper,
    treeRevision: p.treeRevision ?? 1,
    ...(p.decorRevision && { decorRevision: p.decorRevision }),
    ...(p.figurines && { figurines: publicList(p.figurines, previous?.figurines) }),
    ...(p.figurePoses && { figurePoses: publicPoses(p.figurePoses, previous?.figurePoses) }),
    ...(p.gnomeColors && {
      gnomeColors:
        previous?.gnomeColors &&
        gnomeIds.every((key) => previous.gnomeColors[key] === p.gnomeColors[key])
          ? previous.gnomeColors
          : { ...p.gnomeColors },
    }),
    ...(p.clearing && {
      clearing: publicList(p.clearing, previous?.clearing),
      ...(p.lights && { lights: p.lights }),
    }),
    height,
    votes,
    contribution,
    color,
    secondary,
    species,
    seed,
    grafts: graftCount(p),
    ...(p.crown && { crown: p.crown }),
    ...(p.tips && { tips: p.tips }),
    // Hidden patterns, pins and the collection stay with the owner.
    // Older clients explicitly clear their layout with a zero-turn pattern.
    ...(p.tinsel &&
      !p.tinselHidden && {
        tinsel: sameTinsel(p.tinsel, previous?.tinsel) ? previous.tinsel : copyTinsel(p.tinsel),
        ...(p.tinsel.turns && { tinselKey: p.tinselKey }),
      }),
    online,
  }
}

export function createStore(
  path,
  extras = [],
  online = () => false,
  now = Date.now,
  percent = () => randomInt(100),
  {
    population = () => 0,
    mutagenRoll = () => randomInt(100),
    labTwitchOnly = false,
    geneAuction = true,
  } = {},
) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=3000;')
  db.exec(
    'CREATE TABLE IF NOT EXISTS players(id TEXT PRIMARY KEY, nickname TEXT UNIQUE, twitchId TEXT UNIQUE, data TEXT NOT NULL);' +
      'CREATE TABLE IF NOT EXISTS avatars(id TEXT PRIMARY KEY, image BLOB);' +
      'CREATE TABLE IF NOT EXISTS paintings(id TEXT PRIMARY KEY, image BLOB NOT NULL);' +
      'CREATE TABLE IF NOT EXISTS ornament_turns(item TEXT PRIMARY KEY,tree TEXT NOT NULL,degree INTEGER NOT NULL CHECK(degree BETWEEN 1 AND 359)) WITHOUT ROWID;' +
      'CREATE INDEX IF NOT EXISTS turns_tree ON ornament_turns(tree,degree);' +
      'CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, player TEXT, expires INTEGER);' +
      'CREATE TABLE IF NOT EXISTS kv(key TEXT PRIMARY KEY, data TEXT);' +
      'CREATE TABLE IF NOT EXISTS requests(player TEXT, id TEXT, expires INTEGER, result TEXT, PRIMARY KEY(player,id));',
  )
  // Backfill the collection in place, preserving inventory, active sessions and progress.
  db.exec(`
    UPDATE players
       SET data=json_set(data,'$.topper','gold','$.toppers',json_array('gold'))
     WHERE json_type(data,'$.toppers') IS NULL;
    CREATE INDEX IF NOT EXISTS session_player ON sessions(player);
    CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
    CREATE INDEX IF NOT EXISTS request_expiry ON requests(expires);
  `)
  db.prepare(
    `
    UPDATE players
       SET data=json_insert(data, '$.style', json(?), '$.unlocked', json_array(), '$.treeRevision',1)
     WHERE json_type(data,'$.style') IS NULL OR json_type(data,'$.unlocked') IS NULL OR json_type(data,'$.treeRevision') IS NULL
  `,
  ).run(JSON.stringify(defaultStyle))
  const statements = new Map()
  function sql(query) {
    if (!statements.has(query)) statements.set(query, db.prepare(query))
    return statements.get(query)
  }
  const auction = createGeneAuction({ db, sql, check, now, makeVial, enabled: geneAuction })
  function get(key, fallback) {
    const row = sql('SELECT data FROM kv WHERE key=?').get(key)
    return row ? JSON.parse(row.data) : fallback
  }
  function setJSON(key, json) {
    // REPLACE deletes the row and allocates another one. Preserve the rowid
    // so SQLite can skip unchanged overflow pages when only counters change.
    sql('INSERT INTO kv(key,data) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data').run(
      key,
      json,
    )
  }
  const catalog = new Map(basic.map((c) => [c.key, c]))
  for (const entry of [...get('catalog', []), ...extras]) {
    if (entry.key.startsWith('twitch_')) catalog.set(entry.key, { ...entry })
  }
  setJSON('catalog', JSON.stringify([...catalog.values()]))
  if (process.env.TWITCH_EMOTES === '0') {
    for (const c of catalog.values())
      if (c.key.startsWith('twitch_')) {
        c.image = '/art/toy1.webp'
        c.name = 'Twitch'
        delete c.staticImage
        delete c.animated
        c.hidden = true
      }
  }
  const { item, starter, lotteryGift } = createRewards(catalog, percent)
  function unplace(i) {
    i.x = i.y = null
    delete i.placedHeight
    return i
  }
  const read = (row) => row && JSON.parse(row.data)
  function readPlayer(row) {
    const p = read(row)
    if (p) {
      // Read-only visits never write a migration. Capture the old evidence
      // before a sale or a removal erases it on the next real transaction.
      if (!Number.isSafeInteger(p.discoveries) || p.discoveries < 0) p.discoveries = legacyDiscoveries(p)
      // Record grafts on the next write, before a feed can erase the second colour.
      p.grafts = graftCount(p)
      if (!Array.isArray(p.tinsels)) p.tinsels = [DEFAULT_TINSEL]
      else if (!p.tinsels.includes(DEFAULT_TINSEL)) p.tinsels.unshift(DEFAULT_TINSEL)
      if (!tinselPrices.has(p.tinselKey) || !p.tinsels.includes(p.tinselKey))
        p.tinselKey = DEFAULT_TINSEL
      p.tinselHidden = p.tinselHidden === true
    }
    return p
  }
  const load = (id) => readPlayer(sql('SELECT data FROM players WHERE id=?').get(id))
  const players = new Map()
  const seeds = new Map()
  const giftDeadlines = new Map()
  // Reuse the startup scan. No extra reads on socket connections or turns.
  const openingPayments = new Map()
  const arcadeRanks = createArcadeRanks()
  let nextDeadline = Infinity
  function trackPlayer(p) {
    if (p.giftsReset) {
      giftDeadlines.set(p.id, p.giftsReset)
      nextDeadline = Math.min(nextDeadline, p.giftsReset)
    } else giftDeadlines.delete(p.id)
  }
  for (const row of sql('SELECT data FROM players').iterate()) {
    const p = readPlayer(row)
    arcadeRanks.seed(p.id, p.arcade)
    if (p.arcadePayments?.length) {
      const cutoff = now() - coinWindow
      const entries = p.arcadePayments.filter(({ time }) => time > cutoff)
      if (entries.length) openingPayments.set(p.id, entries)
    }
    players.set(p.id, publicData(p, false))
    indexSeed(seeds, p)
    trackPlayer(p)
  }
  function player(id) {
    const p = players.get(id)
    return (
      p && {
        ...p,
        style: { ...p.style },
        ...(p.clearing && { clearing: [...p.clearing] }),
        ...(p.figurines && { figurines: [...p.figurines] }),
        ...(p.figurePoses && { figurePoses: structuredClone(p.figurePoses) }),
        ...(p.gnomeColors && { gnomeColors: { ...p.gnomeColors } }),
        ...(p.tinsel && { tinsel: copyTinsel(p.tinsel) }),
        online: online(id),
      }
    )
  }
  // Only cache public, flat ornaments. Invalidate local writes after commit and
  // detect independent SQLite writes before reading either cache.
  const trees = new Map()
  let version, sharedTree
  function refreshCaches() {
    const current = sql('PRAGMA data_version').get().data_version
    if (version === current) return
    version = current
    trees.clear()
    sharedTree = undefined
  }
  const copyItems = (items) => items.map((item) => ({ ...item }))
  function hanging(id) {
    refreshCaches()
    let items = trees.get(id)
    if (!items) {
      const p = load(id)
      if (!p) return
      items = p.items.filter((i) => i.x != null)
      if (trees.size >= 512) trees.delete(trees.keys().next().value)
      trees.set(id, items)
    }
    return items
  }
  // Only HTTP visitors opt in. A new list is installed after decor changes
  // or an external SQLite write. Sending [] costs less than its validator.
  const treeTags = new WeakMap()
  function tree(id, ifItems) {
    const items = hanging(id)
    if (!items) return
    const snapshot = player(id)
    if (!snapshot) return
    if (items.length && typeof ifItems === 'string') {
      if (!treeTags.has(items))
        treeTags.set(items, digest('sha256', JSON.stringify([id, items]), 'base64url'))
      snapshot.itemsTag = treeTags.get(items)
      if (ifItems === snapshot.itemsTag) return snapshot
    }
    snapshot.items = copyItems(items)
    return snapshot
  }

  // Only hanging items live in this index. A loose toy keeps its orientation
  // in the private bag. Public snapshots and item tags never include angles.
  const readAngles = sql('SELECT item,degree FROM ornament_turns WHERE tree=?')
  readAngles.setReturnArrays(true)
  function turnAngles(treeId) {
    check(typeof treeId === 'string' && treeId.length > 0 && treeId.length <= 64)
    check(treeId === 'world' || players.has(treeId), 'TARGET')
    return readAngles.all(treeId)
  }
  function setTurn(id, treeId, itemId, degree) {
    check(typeof itemId === 'string' && itemId.length > 0 && itemId.length <= 64)
    check(Number.isInteger(degree) && degree >= 0 && degree <= 359)
    check(players.has(id), 'SESSION')
    const world = treeId === 'world'
    check(treeId === id || world, 'TARGET')
    // Authorize while holding the same short lock as a sale, gift or theft.
    // Reuse the cached item arrays, without cloning 150 decorations per turn.
    return transact(() => {
      const items = world ? currentWorld().items : hanging(id)
      check(
        items?.some((item) => item.id === itemId && (!world || item.authorId === id)),
        'ITEM',
      )
      const result = degree
        ? sql(`INSERT INTO ornament_turns(item,tree,degree) VALUES(?,?,?)
                ON CONFLICT(item) DO UPDATE SET degree=excluded.degree,tree=excluded.tree
                WHERE degree<>excluded.degree OR tree IS NOT excluded.tree`).run(itemId, treeId, degree)
        : sql('DELETE FROM ornament_turns WHERE item=?').run(itemId)
      return result.changes !== 0
    }).result
  }
  function me(id, events) {
    // Reuse post-commit values for immediate delivery instead of reparsing every inventory.
    const p = events?.changed.get(id) ?? load(id)
    if (!p) return
    const time = now()
    // Missing deadlines are ready immediately, including for accounts created before the shop update.
    const view = {
      coinsAt: 0,
      lotteryAt: 0,
      mutagen: false,
      lastDraw: null,
      friends: [],
      geneVials: [],
      geneHistory: [],
      ...p,
      labTwitchOnly,
      ...(geneAuction && { geneAuction: true }),
      online: online(id),
      offers: [], // Already-open older clients still read this list.
    }
    // The arcade sends its own compact countdown only to interested tabs.
    delete view.arcadePayments
    delete view.geneSends
    // Only the owner sees when each of the five upload slots becomes free.
    if (p.avatarResets) {
      const active = p.avatarResets.filter((until) => until > time)
      if (active.length) view.avatarResets = active
      else delete view.avatarResets
    }
    if (p.giftsReset <= time) {
      view.giftsLeft = 3
      view.giftsReset = 0
    }
    return view
  }
  // Public views reuse these objects for every spectator. A caller may
  // retain a previous revision but must never edit the next one in place.
  function freezeStats(stats) {
    if (stats.lab && !Object.isFrozen(stats.lab)) {
      Object.freeze(stats.lab.options)
      Object.freeze(stats.lab.votes)
      Object.freeze(stats.lab)
    }
    if (stats.genome) Object.freeze(stats.genome)
    return Object.freeze(stats)
  }
  function currentWorld() {
    refreshCaches()
    if (!sharedTree) {
      const { items, ...stats } = get('world', { height: 110, contribution: 0, items: [] })
      // Cache the contents between the array brackets so feeds never rejoin the list.
      for (const item of items) Object.freeze(item)
      Object.freeze(items)
      sharedTree = { stats: freezeStats(stats), items, encoded: JSON.stringify(items).slice(1, -1) }
    }
    return sharedTree
  }
  function copyStats(stats) {
    return stats.lab || stats.genome ? structuredClone(stats) : { ...stats }
  }
  const snapshot = ({ stats, items }) => ({ ...copyStats(stats), items: copyItems(items) })
  // Use one transaction for the tree, reservations, vote and private
  // receipts. Never publish donor identities or the individual ballots.
  function commitWorld(events, stats, items, encoded) {
    const prefix = JSON.stringify(stats).slice(0, -1)
    setJSON('world', prefix + ',"items":[' + encoded + ']}')
    events.world = true
    events.nextWorld = { stats: freezeStats(stats), items, encoded }
    // Network delivery shares the frozen append-only list. Store callers
    // can still edit their private snapshot without touching that list.
    const committed = events.nextWorld
    events.worldView = { ...stats, items }
    Object.defineProperty(events, 'worldSnapshot', {
      enumerable: true,
      get: () => snapshot(committed),
    })
    const lab = stats.lab
    if (lab && lab.phase !== 'done') events.deadline = Math.min(events.deadline ?? Infinity, lab.endsAt)
  }
  function changeLab(events, current, lab) {
    const stats = { ...current.stats, lab }
    if (lab.outcome === 'won') stats.genome = mutationFor(lab.winner).genome
    commitWorld(events, stats, current.items, current.encoded)
  }
  // Feeding only replaces the stats. Reuse the digest until another share
  // or an independent database write replaces the immutable item array.
  const worldTags = new WeakMap()
  function worldView(tagged = false) {
    const current = currentWorld()
    const result = { ...current.stats, items: current.items }
    if (tagged === true && current.items.length) {
      if (!worldTags.has(current.items))
        worldTags.set(current.items, digest('sha256', '[' + current.encoded + ']', 'base64url'))
      result.itemsTag = worldTags.get(current.items)
    }
    return result
  }
  function world(tagged = false) {
    const view = worldView(tagged)
    const { items, ...stats } = view
    return { ...copyStats(stats), items: copyItems(items) }
  }
  let history = get('chat', [])
  let encodedHistory = history.map((message) => JSON.stringify(message))
  const chat = () => history.map((message) => ({ ...message }))
  // A single synchronous transaction owns every affected inventory and balance.
  function transact(fn) {
    const changed = new Map()
    const publicChanges = new Map()
    const save = (p) => {
      check(Number.isSafeInteger(p.coins) && p.coins >= 0)
      // Escrow refunds and sale proceeds must still fit after unrelated rewards.
      if (p.coins > Number.MAX_SAFE_INTEGER - AUCTION_LIMIT * AUCTION_MAX_PRICE)
        check(Number.isSafeInteger(p.coins + auction.exposure(p.id)))
      if (p.arcadePayments?.length && p.arcadePayments.at(-1).time <= now() - coinWindow)
        delete p.arcadePayments
      const prev = players.get(p.id)
      const next = publicData(p, false, prev)
      if (prev && slots.every((slot) => prev.style[slot] === next.style[slot])) next.style = prev.style
      // Hiding a decoration or resetting the last pose can remove a field.
      if (
        !prev ||
        events.decor.has(p.id) ||
        prev.tinsel !== next.tinsel ||
        prev.figurines !== next.figurines ||
        prev.figurePoses !== next.figurePoses ||
        prev.gnomeColors !== next.gnomeColors ||
        Object.keys(next).some((key) => next[key] !== prev[key])
      ) {
        // A second SQLite connection may have committed between our cached
        // roster and this transaction. Never reuse its public revision.
        p.treeRevision = next.treeRevision = Math.max(prev?.treeRevision ?? 0, p.treeRevision ?? 0) + 1
        publicChanges.set(p.id, next)
      }
      sql('UPDATE players SET data=?, nickname=? WHERE id=?').run(
        JSON.stringify(p),
        p.name.toLowerCase(),
        p.id,
      )
      changed.set(p.id, p)
    }
    const events = {
      ids: new Set(),
      public: false,
      publicIds: new Set(),
      decor: new Set(),
      changed,
      world: false,
    }
    db.exec('BEGIN IMMEDIATE')
    try {
      events.result = fn(save, events)
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
    if (events.history) {
      history = events.history.map((message) => ({ ...message }))
      encodedHistory = events.encodedHistory
      delete events.encodedHistory
    }
    if (events.world) {
      sharedTree = events.nextWorld
      delete events.nextWorld
    }
    if (events.deadline) nextDeadline = Math.min(nextDeadline, events.deadline)
    for (const [id, p] of changed) {
      // The tree cache stores only the hanging items. Keep it warm through
      // growth, grafts and tinsel edits. The header always comes from player().
      if (events.decor.has(id)) trees.delete(id)
      trackPlayer(p)
      events.ids.add(id)
      if (publicChanges.has(id)) {
        players.set(id, publicChanges.get(id))
        indexSeed(seeds, p)
        events.public = true
        events.publicIds.add(id)
      }
    }
    return events
  }
  const session = (token) =>
    token &&
    sql('SELECT player FROM sessions WHERE token=? AND expires>?').get(hash(token), now())?.player
  const logout = (token) => token && sql('DELETE FROM sessions WHERE token=?').run(hash(token))
  function login(oldToken, twitch) {
    return transact((save, events) => {
      const guestId = session(oldToken)
      let p =
        twitch && readPlayer(sql('SELECT data FROM players WHERE twitchId=?').get(String(twitch.id)))
      if (!p && guestId && !players.get(guestId)?.twitch) p = load(guestId)
      if (!p) {
        const id = uuid()
        let name
        do {
          name =
            pick(['Мандарин', 'Снежок', 'Огонёк', 'Орех', 'Сугроб', 'Иней']) +
            ' ' +
            randomInt(10000, 1000000)
        } while (sql('SELECT id FROM players WHERE nickname=?').get(name.toLowerCase()))
        p = {
          id,
          name,
          avatar: '',
          style: { ...defaultStyle },
          unlocked: [],
          discoveries: 0,
          twitch: false,
          registered: false,
          height: 110,
          votes: 0,
          contribution: 0,
          color: randomInt(10) < 7 ? 'green' : pick(colors.slice(1)),
          secondary: null,
          species: pick(species),
          grafts: 0,
          crown: pick(CROWN_IDS),
          seed: randomInt(1, 2147483647),
          coins: 150,
          food: 3,
          syringes: 0,
          topper: 'gold',
          toppers: ['gold'],
          tinsels: [DEFAULT_TINSEL],
          tinselKey: DEFAULT_TINSEL,
          tinselHidden: false,
          items: starter(),
          giftAt: 0,
          stealAt: 0,
          giftsLeft: 3,
          giftsReset: 0,
          voted: [],
        }
        sql("INSERT INTO players(id,data) VALUES(?,'{}')").run(id)
      }
      if (twitch) {
        check(twitch.id && twitch.name)
        if (
          !p.twitch &&
          !p.registered &&
          !sql('SELECT id FROM players WHERE nickname=?').get(twitch.name.toLowerCase())
        )
          p.name = twitch.name
        // Keep uploaded portraits and remember an explicit removal on later logins.
        if ((!p.twitch && !p.avatar) || p.avatar?.startsWith('https://static-cdn.jtvnw.net/'))
          p.avatar = twitch.avatar || ''
        p.twitch = p.registered = true
        p.twitchName = twitch.name
        sql('UPDATE players SET twitchId=? WHERE id=?').run(String(twitch.id), p.id)
      }
      save(p)
      logout(oldToken)
      const token = randomBytes(32).toString('hex')
      sql('INSERT INTO sessions VALUES(?,?,?)').run(hash(token), p.id, now() + 30 * 24 * HOUR)
      return { id: p.id, token }
    })
  }
  // Best scores belong to the same private account as the wallet. A capped
  // win can still earn a medal. Publish neither change until both commit.
  function settleGame(id, coins, mark, payments) {
    const events = transact((save) => {
      check(Number.isSafeInteger(coins) && (coins > 0 || (coins === 0 && mark)))
      const p = load(id)
      check(p, 'TARGET')
      let personal
      if (mark) {
        const { kind, medal, value } = mark
        check(
          kinds.includes(kind) && typeof medal === 'boolean' && Number.isSafeInteger(value) && value > 0,
        )
        const mode = medal ? 'medal' : 'normal'
        const records = (p.arcade ??= {})
        const scores = (records[kind] ??= {})
        const best = scores[mode]
        const higher = kind === 'catch' || kind === 'snow'
        const better = best == null || (higher ? value > best : value < best)
        if (better) {
          scores[mode] = value
          p.discoveries |= discoveryBit('arcade')
        }
        personal = { better, first: best == null, value, best: scores[mode] }
        // Pin the milestone to this award. A later win in another tab must
        // not add or remove a prize on the still-open results screen.
        if (medal && personal.first) personal.medals = medalCount(records)
      }
      p.coins += coins
      if (coins && payments?.length) p.arcadePayments = payments
      if (coins || personal?.better) save(p)
      return personal
    })
    if (events.result?.better) arcadeRanks.update(id, events.changed.get(id).arcade)
    return events
  }
  const reward = (id, coins) => settleGame(id, coins, null)
  // A single account can be seller, bidder and recipient of other timed
  // refunds in the same transaction. Use one mutable copy for all its edits.
  function edits(time, events, actor) {
    const updates = new Map()
    function edit(id) {
      if (actor && id === actor.id) return actor
      if (!updates.has(id)) updates.set(id, load(id))
      return updates.get(id)
    }
    return { time, events, edit, updates }
  }
  function cleanup(recovering = false) {
    const time = now()
    const result = transact((save, events) => {
      sql('DELETE FROM sessions WHERE expires<=?').run(time)
      sql('DELETE FROM requests WHERE expires<=?').run(time)
      const tx = edits(time, events)
      const { edit, updates } = tx
      auction.settle(tx)
      // Upgrade once, refunding expired and active reservations atomically.
      if (recovering && sql("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='offers'").get()) {
        for (const { seller } of sql('DELETE FROM offers RETURNING seller').all()) {
          if (players.has(seller)) edit(seller).syringes++
        }
      }
      for (const [id, deadline] of giftDeadlines)
        if (deadline <= time) {
          const p = edit(id)
          p.giftsLeft = 3
          p.giftsReset = 0
        }
      const current = currentWorld()
      const lab = current.stats.lab
      if (lab && lab.phase !== 'done' && lab.endsAt <= time) {
        // A missed vote during downtime still counts. Keep its original
        // timeline instead of scheduling a fresh premiere on every boot.
        const done = settleLab(lab, recovering ? lab.endsAt : now(), current.stats.genome)
        events.labClosed = true
        const donors = get('labDonors', [])
        if (done.outcome !== 'won') {
          events.labRefunds = donors
          for (const who of donors) edit(who).mutagen = true
        }
        setJSON('labDonors', '[]')
        changeLab(events, current, done)
      }
      for (const p of updates.values()) save(p)
    })
    nextDeadline = auction.deadline()
    for (const deadline of giftDeadlines.values()) nextDeadline = Math.min(nextDeadline, deadline)
    const lab = currentWorld().stats.lab
    if (lab && lab.phase !== 'done') nextDeadline = Math.min(nextDeadline, lab.endsAt)
    return result
  }
  function settle() {
    if (now() >= nextDeadline) return cleanup()
  }
  // Session and receipt expiry are indexed. Avoid taking a SQLite write lock
  // for an empty sweep, including on a server with no connected players.
  function cleanupDue() {
    const time = now()
    return (
      time >= nextDeadline ||
      !!sql(
        'SELECT 1 FROM sessions WHERE expires<=? UNION ALL SELECT 1 FROM requests WHERE expires<=? LIMIT 1',
      ).get(time, time)
    )
  }
  function receipt(id, requestId, time) {
    checkRequestId(requestId)
    const row = sql('SELECT result FROM requests WHERE player=? AND id=? AND expires>?').get(
      id,
      requestId,
      time,
    )
    return row && JSON.parse(row.result)
  }
  function paintReceipt(id, requestId) {
    const record = receipt(id, requestId, now())
    return record?.type === 'paint' ? record.result : null
  }
  // Sharp runs outside the SQLite write lock. Pass an opaque handle, never
  // user-supplied bytes, and re-check the purchase inside BEGIN IMMEDIATE.
  const paintings = new WeakMap()
  async function preparePaint(id, a) {
    check(a.type === 'paint')
    const signature = fingerprint(a)
    const cached = receipt(id, a.requestId, now())
    if (cached) {
      check(cached.type === 'paint' && cached.fingerprint === signature)
      return
    }
    const p = load(id)
    check(p, 'SESSION')
    check(p.coins >= PAINT_PRICE, 'COINS')
    check(p.items.length < BAG_CAPACITY, 'LIMIT')
    const bytes = await renderPaint(a.image, a.surface)
    check(bytes, 'PAINT')
    const handle = {}
    paintings.set(handle, { id, signature, bytes })
    return handle
  }
  function act(id, a, upload, onDeadline) {
    const due = settle()
    if (due) onDeadline?.(due)
    return transact((save, events) => {
      const time = now()
      const tinsel = a.type === 'tinsel' ? readTinsel(a) : undefined
      if (a.type === 'figurine' || a.type === 'figurePose') checkFigureAction(a)
      if (stylesOrnament(a.type)) checkOrnamentStyle(a)
      const fields = geneFields.get(a.type)
      if (fields) {
        const keys = ['type', 'requestId', 'includeMe', ...fields]
        check(Object.keys(a).every((key) => keys.includes(key)))
      }
      check(!['offer', 'accept', 'decline'].includes(a.type))
      const paintSignature = a.type === 'paint' ? fingerprint(a) : undefined
      if (a.requestId !== undefined) {
        const record = receipt(id, a.requestId, time)
        if (record !== undefined) {
          // Receipts written by the previous version have no fingerprint.
          const newStyle =
            a.type === 'style' ||
            (a.type === 'place' && a.finish !== undefined) ||
            (a.type === 'share' && (a.shape !== undefined || a.finish !== undefined))
          if (!record?.fingerprint && !paintSignature && !fields && !newStyle) return record
          check(record?.fingerprint === (paintSignature ?? fingerprint(a, tinsel)))
          return record.result
        }
      }
      const p = a.type === 'chat' ? players.get(id) : load(id)
      check(p, 'SESSION')
      const target = (to = a.target) => {
        check(to !== id && players.has(to), 'TARGET')
        return load(to)
      }
      const owned = () => {
        const i = p.items.find((i) => i.id === a.id)
        check(i, 'ITEM')
        return i
      }
      function add(to, i) {
        check(to.items.length < BAG_CAPACITY, 'LIMIT')
        to.items.push(i)
        return i
      }
      function pay(cost) {
        check(p.coins >= cost, 'COINS')
        p.coins -= cost
      }
      // A shared copy also invalidates the cached item list, but doesn't
      // change the original tree's appearance. Keep its visit marker quiet.
      function changeDecor(owner, visible = true) {
        events.decor.add(owner.id)
        if (!visible) return
        owner.decorRevision = (owner.decorRevision ?? 0) + 1
        events.ornamentChanged = owner.id
      }
      function styleOrnament(i) {
        if (a.shape === undefined && a.finish === undefined) return { changed: false, visible: false }
        // A first edit opts an emote out of its automatic look. Keep the
        // other half exactly as shown, including an explicit classic shape.
        const before = defaultLook(i)
        const shape = a.shape ?? (i.key.startsWith('twitch_') ? before.shape : i.shape)
        const finish = a.finish ?? before.finish
        const changed = i.shape !== shape || (i.finish ?? 'original') !== finish
        if (changed) {
          if (shape !== undefined) i.shape = shape
          if (finish === 'original') delete i.finish
          else i.finish = finish
          if (a.shape !== undefined && hasCustomShape(i)) p.discoveries |= discoveryBit('shape')
        }
        return { changed, visible: before.shape !== (shape ?? 'classic') || before.finish !== finish }
      }
      // Keep removals, transfers and copies atomic with the inventory edit.
      // The socket layer receives one optional change only after commit.
      function detachTurn(owner, i, sold = false) {
        if (i.x == null) return
        const row = sql('DELETE FROM ornament_turns WHERE item=? RETURNING degree').get(i.id)
        if (!row) return
        if (!sold) i.bagYaw = row.degree
        events.turn = [owner.id, i.id, 0]
      }
      function contribute(i) {
        // Copy on write. Feed changes only the counters, share appends one
        // JSON object. Still persist the entire snapshot inside BEGIN IMMEDIATE.
        const current = currentWorld()
        const stats = { ...current.stats }
        let { items, encoded } = current
        if (i) {
          const world = { ...stats, items }
          check(!treeSpace(world).full, 'WORLD_FULL')
          const { bagYaw, ...original } = i
          const copy = {
            ...original,
            id: uuid(),
            authorId: p.id,
            authorName: p.name,
            placedHeight: stats.height,
            ...findRoom(world),
          }
          const degree =
            bagYaw ?? sql('SELECT degree FROM ornament_turns WHERE item=?').get(i.id)?.degree
          if (degree) {
            sql('INSERT INTO ornament_turns(item,tree,degree) VALUES(?,?,?)').run(
              copy.id,
              'world',
              degree,
            )
            events.turn = ['world', copy.id, degree]
          }
          events.worldItems = true
          items = Object.freeze([...items, Object.freeze(copy)])
          encoded += (encoded ? ',' : '') + JSON.stringify(copy)
        } else stats.height += 10
        stats.contribution++
        p.contribution++
        commitWorld(events, stats, items, encoded)
      }
      let result
      let saveActor = a.type !== 'chat'
      switch (a.type) {
        case 'profile': {
          check(a.name !== undefined || a.avatar !== undefined || a.style !== undefined)
          if (a.name !== undefined) {
            check(typeof a.name === 'string')
            const { normalized: name, valid } = nicknameInfo(a.name, p.registered ? p.name : '')
            check(valid)
            check(
              !sql('SELECT id FROM players WHERE nickname=? AND id<>?').get(name.toLowerCase(), id),
              'NAME_TAKEN',
            )
            p.name = name
            p.registered = true
          }
          if (a.style !== undefined) result = customize(p, a.style, a.purchase)
          else check(a.purchase === undefined || (Array.isArray(a.purchase) && !a.purchase.length))
          if (a.avatar !== undefined) {
            if (a.avatar === '') {
              p.avatar = ''
              sql('DELETE FROM avatars WHERE id=?').run(id)
            } else {
              check(
                Buffer.isBuffer(upload) && upload.length > 0 && upload.length <= AVATAR_MAX_BYTES,
                'AVATAR',
              )
              // Compare the normalized image inside the transaction. Re-applying
              // the same crop must neither spend a slot nor invalidate its URL.
              const current = sql('SELECT image FROM avatars WHERE id=?').get(id)?.image
              if (!current || !upload.equals(current)) {
                const active = (p.avatarResets ?? []).filter((until) => until > time)
                check(active.length < AVATAR_LIMIT, 'AVATAR_LIMIT')
                p.avatarResets = [...active, time + AVATAR_WINDOW]
                sql('INSERT OR REPLACE INTO avatars VALUES(?,?)').run(id, upload)
                p.avatar = '/api/avatar/' + id + '?v=' + uuid()
              }
            }
          }
          break
        }
        case 'chat': {
          check(typeof a.text === 'string')
          const text = playerText(a.text)
          check(text.valid && text.length <= 200)
          const message = {
            id: uuid(),
            playerId: id,
            name: p.name,
            text: text.normalized,
            at: time,
          }
          events.history = [...history.slice(-49), message]
          events.encodedHistory = [...encodedHistory.slice(-49), JSON.stringify(message)]
          setJSON('chat', '[' + events.encodedHistory.join(',') + ']')
          events.message = message
          break
        }
        case 'figurePose': {
          check(p.figurines?.includes(a.id))
          // A turn keeps the latest position, even after a move in another tab.
          // An automatic seat facing forward needs no override.
          const position = Object.hasOwn(a, 'x') ? { x: a.x, y: a.y } : p.figurePoses?.[a.id]
          if (a.reset || (position?.x === undefined && a.angle === 0)) clearFigurePose(p, a.id)
          else {
            p.figurePoses ??= {}
            p.figurePoses[a.id] = { ...position, angle: a.angle }
          }
          break
        }
        case 'figurine': {
          if (!a.visible) clearFigurePose(p, a.id)
          if (isGnome(a.id) && (!a.visible || Object.hasOwn(a, 'color')))
            setGnomeColor(p, a.id, a.visible ? a.color : 'red')
          const figures = figureIds.filter((key) =>
            key === a.id ? a.visible : p.figurines?.includes(key),
          )
          if (figures.length) p.figurines = figures
          else delete p.figurines
          break
        }
        case 'kindle':
        case 'lights': {
          const change = lightClearing(p, a)
          check(change)
          // The default is already visible even before the first lantern opens.
          if (change.clearing || change.lights !== (p.lights ?? defaultLights)) Object.assign(p, change)
          break
        }
        case 'buyTinsel': {
          const price = tinselPrices.get(a.key)
          check(Number.isSafeInteger(price) && price >= 0, 'TINSEL_MISSING')
          check(!p.tinsels.includes(a.key), 'TINSEL_OWNED')
          check(a.price === undefined || a.price === price, 'TINSEL_PRICE')
          pay(price)
          p.tinsels.push(a.key)
          result = { key: a.key, spent: price }
          break
        }
        case 'equipTinsel':
          equipTinsel(p, a.key)
          break
        case 'hideTinsel':
          p.tinselHidden = true
          break
        case 'tinsel':
          if (a.key !== undefined) equipTinsel(p, a.key)
          p.tinsel = tinsel
          p.tinselHidden = false
          if (tinsel.turns > 0) p.discoveries |= discoveryBit('tinsel')
          break
        case 'labDonate':
        case 'labVote': {
          const current = currentWorld()
          const { stats } = current
          const lab = labView({ ...stats, online: population() }, time)
          check(a.round === lab.round, 'LAB_ROUND')
          check(!labTwitchOnly || p.twitch, 'LAB_TWITCH')
          check(p.registered && p.height >= 120, 'LAB_ENTRY')
          check(lab.phase !== 'done', 'LAB_REST')
          check(!lab.endsAt || time < lab.endsAt, 'LAB_ROUND')
          const next = { ...lab, revision: lab.revision + 1 }
          if (a.type === 'labDonate') {
            check(p.donatedRound !== lab.round, 'LAB_DONATED')
            check(lab.phase === 'collect', 'LAB_FULL')
            check(p.mutagen === true, 'LAB_DOSE')
            const donors = get('labDonors', [])
            check(!donors.includes(id), 'LAB_DONATED')
            check(donors.length === lab.donated && lab.donated < lab.goal)
            setJSON('labDonors', JSON.stringify([...donors, id]))
            p.donatedRound = lab.round
            p.mutagen = false
            next.donated++
            if (!next.endsAt) next.endsAt = time + COLLECT_MS
            if (next.donated === lab.goal) {
              next.phase = 'vote'
              next.endsAt = time + POLL_MS
            }
          } else {
            check(lab.phase === 'vote', 'LAB_PHASE')
            check(p.ballot?.round !== lab.round, 'LAB_VOTED')
            check(a.key === 'keep' || lab.options.includes(a.key), 'LAB_OPTION')
            p.ballot = { round: lab.round, key: a.key }
            next.votes = { ...lab.votes, [a.key]: lab.votes[a.key] + 1 }
          }
          changeLab(events, current, next)
          p.discoveries |= discoveryBit('together')
          result = { round: lab.round }
          break
        }
        case 'feed': {
          check(p.food > 0, 'FOOD')
          p.food--
          p.height += 10
          p.discoveries |= discoveryBit('feed')
          // A graft is permanent until the owner applies a replacement.
          // Keep the original two rolls, including on an already grafted tree.
          if (percent() < 12) p.color = different(colors, p.color, p.secondary)
          if (percent() < 4 && !p.grafts) p.species = different(species, p.species)
          contribute()
          // Exactly one personal slot, including a dose held in escrow.
          const lab = events.nextWorld.stats.lab
          const reserved = lab && lab.phase !== 'done' && p.donatedRound === lab.round
          if (
            (!labTwitchOnly || p.twitch) &&
            !reserved &&
            !p.mutagen &&
            mutagenRoll() < MUTAGEN_CHANCE
          ) {
            p.mutagen = true
            result = { mutagen: true }
          }
          break
        }
        case 'hourly':
          check(p.giftAt <= time, 'COOLDOWN')
          p.giftAt = time + HOUR
          result = add(p, item())
          p.discoveries |= discoveryBit('gift')
          break
        case 'hourlyCoins':
          check((p.coinsAt ?? 0) <= time, 'COOLDOWN')
          p.coinsAt = time + HOUR
          p.coins += HOURLY_COINS
          result = { coins: HOURLY_COINS }
          break
        case 'lottery': {
          check((p.lotteryAt ?? 0) <= time, 'COOLDOWN')
          const kind = drawKind(percent())
          result = { kind, coins: DRAW[kind].coins, at: time }
          if (kind === 'gift' && p.items.length < BAG_CAPACITY) {
            const { id, key } = add(p, lotteryGift())
            result.coins = 0
            // Record the win independently of later sales, placement or transfers.
            result.item = { id, key }
          }
          p.coins += result.coins
          p.lotteryAt = time + HOUR
          p.lastDraw = result
          break
        }
        case 'buyTopper':
          check(topperPrices.has(a.key) && !p.toppers.includes(a.key), 'ITEM')
          pay(topperPrices.get(a.key))
          p.toppers.push(a.key)
          p.topper = a.key
          break
        case 'equipTopper':
          check(topperPrices.has(a.key) && p.toppers.includes(a.key), 'ITEM')
          p.topper = a.key
          break
        case 'paint': {
          const picture = paintings.get(upload)
          check(picture?.id === id && picture.signature === paintSignature, 'PAINT')
          pay(PAINT_PRICE)
          const art = (a.surface ? 's' : '') + uuid()
          result = add(p, { ...item('paint_' + art), shape: a.shape, ...(a.yaw && { bagYaw: a.yaw }) })
          sql('INSERT INTO paintings(id,image) VALUES(?,?)').run(art, picture.bytes)
          break
        }
        case 'buy':
          if (a.key === 'food') {
            pay(25)
            p.food++
          } else if (a.key === 'syringe') {
            pay(75)
            p.syringes++
          } else if (a.key === 'box') {
            pay(60)
            result = add(p, item())
          } else {
            check(catalog.has(a.key) && !catalog.get(a.key).hidden, 'ITEM')
            pay(catalog.get(a.key).price)
            result = add(p, item(a.key))
          }
          break
        case 'sell': {
          const i = owned()
          if (i.x != null) changeDecor(p)
          detachTurn(p, i, true)
          const custom = isPaint(i.key)
          p.coins += Math.floor((custom ? PAINT_PRICE : catalog.get(i.key).price) / 2)
          // Only the original can travel between players. A shared copy
          // remains on the community tree even when its original is sold.
          if (custom && !i.shared) sql('DELETE FROM paintings WHERE id=?').run(i.key.slice(6))
          p.items.splice(p.items.indexOf(i), 1)
          break
        }
        case 'style': {
          const i = owned()
          const { changed, visible } = styleOrnament(i)
          if (!changed) saveActor = false
          else if (i.x != null) changeDecor(p, visible)
          break
        }
        case 'place': {
          const i = owned()
          // Block an extra ornament before checking the requested branch.
          // A move, a reshape or a removal consumes no additional slot.
          check(i.x != null || !treeSpace(p).full, 'TREE_FULL')
          check([a.x, a.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1))
          check(a.y >= 0.14 && a.y <= 0.9 && Math.abs(a.x - 0.5) <= 0.075 + 0.44 * a.y + 1e-10)
          const point = branchPoint(p, i, a)
          check(point, 'BRANCH_BUSY')
          if (i.x == null && i.bagYaw) {
            sql('INSERT INTO ornament_turns(item,tree,degree) VALUES(?,?,?)').run(i.id, id, i.bagYaw)
            events.turn = [id, i.id, i.bagYaw]
            delete i.bagYaw
          }
          const { changed, visible } = styleOrnament(i)
          if (!point.sameHook || changed) changeDecor(p, !point.sameHook || visible)
          if (!point.sameHook) {
            for (const { item, point: hook } of point.repairs) {
              Object.assign(item, { x: hook.x, y: hook.y, placedHeight: p.height })
            }
            Object.assign(i, { x: point.x, y: point.y, placedHeight: p.height })
          }
          p.discoveries |= discoveryBit('place')
          if (hasCustomShape(i)) p.discoveries |= discoveryBit('shape')
          break
        }
        case 'remove': {
          const i = owned()
          if (i.x != null) changeDecor(p)
          detachTurn(p, i)
          unplace(i)
          break
        }
        case 'share': {
          const i = owned()
          check(!i.shared, 'SHARED')
          const { visible } = styleOrnament(i)
          i.shared = true
          if (i.x != null) changeDecor(p, visible)
          contribute(i)
          p.discoveries |= discoveryBit('together')
          break
        }
        case 'vote': {
          const t = target()
          check(!p.voted.includes(t.id), 'VOTED')
          p.voted.push(t.id)
          p.discoveries |= discoveryBit('together')
          t.votes++
          save(t)
          break
        }
        case 'give': {
          const t = target()
          const i = owned()
          if (p.giftsReset <= time) {
            p.giftsLeft = 3
            p.giftsReset = time + 3 * HOUR
          }
          check(p.giftsLeft > 0, 'COOLDOWN')
          p.giftsLeft--
          p.items.splice(p.items.indexOf(i), 1)
          if (i.x != null) changeDecor(p)
          detachTurn(p, i)
          add(t, unplace(i))
          save(t)
          break
        }
        case 'steal': {
          const t = target()
          check(p.stealAt <= time, 'COOLDOWN')
          const eligible = t.items.filter((i) => !isPaint(i.key))
          check(eligible.length, 'EMPTY')
          p.stealAt = time + 3 * HOUR
          const i = pick(eligible)
          t.items.splice(t.items.indexOf(i), 1)
          if (i.x != null) changeDecor(t)
          detachTurn(t, i)
          result = add(p, unplace(i))
          save(t)
          break
        }
        case 'readAuction':
          checkRequestId(a.id)
          check(a.through === undefined || typeof a.through === 'boolean')
          saveActor = readAuctionAlert(p, a.id, a.through)
          break
        case 'auctionList':
        case 'auctionBid':
        case 'auctionBuy':
        case 'auctionCancel': {
          const tx = edits(time, events, p)
          auction.settle(tx)
          result = auction.act(p, a, tx)
          for (const other of tx.updates.values()) save(other)
          break
        }
        case 'friend': {
          check(a.to !== id && players.has(a.to), 'TARGET')
          check(typeof a.added === 'boolean')
          const friends = (p.friends ??= [])
          const index = friends.indexOf(a.to)
          if (a.added && index < 0) {
            check(friends.length < FRIEND_LIMIT, 'FRIEND_FULL')
            friends.push(a.to)
          } else if (!a.added && index >= 0) friends.splice(index, 1)
          break
        }
        case 'sendGene': {
          const recipient = target(a.to)
          check(p.syringes > 0, 'SYRINGE')
          const vials = (recipient.geneVials ??= [])
          check(!vials.some((v) => v.from === id) && !auction.reserved(a.to, id), 'GENE_DUPLICATE')
          check(vials.length + auction.reserved(a.to) < GENE_VIAL_LIMIT, 'GENE_FULL')
          const blocked = graftStatus(recipient, p)
          check(!blocked, blocked)
          // Discarding a gift must not let the same sender immediately refill the slot.
          const sent = (p.geneSends ?? []).filter((entry) => entry.time > time - HOUR)
          check(sent.length < GENE_SEND_LIMIT && !sent.some((entry) => entry.to === a.to), 'GENE_RATE')
          sent.push({ to: a.to, time })
          p.geneSends = sent
          p.syringes--
          vials.push(makeVial(p, time))
          save(recipient)
          events.geneSentTo = a.to
          break
        }
        case 'graft':
        case 'discardGene': {
          check(typeof a.id === 'string')
          const index = p.geneVials?.findIndex((v) => v.id === a.id) ?? -1
          check(index >= 0, 'GENE_MISSING')
          const vial = p.geneVials[index]
          if (a.type === 'graft') {
            check(TRAITS.includes(a.trait))
            const blocked = graftStatus(p, vial, a.trait)
            check(!blocked, blocked)
            check(a.preview === graftPreview(p, vial, a.trait), 'GRAFT_CHANGED')
            const record = { ...vial, trait: a.trait, appliedAt: time }
            if (a.trait === 'all') record.changed = graftChanges(p, vial).join(',')
            Object.assign(p, hybrid(p, vial, a.trait))
            p.geneHistory ??= []
            p.geneHistory.push(record)
          }
          p.geneVials.splice(index, 1)
          break
        }
        default:
          throw new GameError('INVALID')
      }
      if (saveActor) save(p)
      if (a.requestId !== undefined)
        sql('INSERT OR REPLACE INTO requests VALUES(?,?,?,?)').run(
          id,
          a.requestId,
          time +
            (paintSignature || auctionFields.has(a.type) || a.type === 'sendGene' ? 24 * HOUR : 60000),
          JSON.stringify({
            type: paintSignature ? 'paint' : undefined,
            fingerprint: paintSignature ?? fingerprint(a, tinsel),
            result,
          }),
        )
      return result
    })
  }
  function logoutTwitch(id) {
    const row = sql('SELECT id FROM players WHERE twitchId=?').get(String(id))
    if (row) sql('DELETE FROM sessions WHERE player=?').run(row.id)
    return row?.id
  }
  function hasTwitchSession(id) {
    return !!sql('SELECT 1 FROM sessions JOIN players ON player=id WHERE twitchId=? AND expires>?').get(
      String(id),
      now(),
    )
  }
  db.exec('DELETE FROM sessions WHERE player IN (SELECT id FROM players WHERE twitchId IS NOT NULL)')
  cleanup(true)
  return {
    login,
    logout,
    logoutTwitch,
    hasTwitchSession,
    session,
    player,
    uniqueSeed: ({ id, seed }) => seeds.get(seed) === id,
    tree,
    turnAngles,
    setTurn,
    me,
    auction: () => auction.view(),
    world,
    worldView,
    chat,
    act,
    reward,
    settleGame,
    arcadePage: arcadeRanks.page,
    restorePayments(remember) {
      for (const [id, entries] of openingPayments) remember(id, entries)
      openingPayments.clear()
    },
    cleanup,
    cleanupDue,
    nextDeadline: () => nextDeadline,
    settle,
    players() {
      const roster = []
      for (const id of players.keys()) roster.push(player(id))
      return roster
    },
    preparePaint,
    paintReceipt,
    hasPainting: (id) => !!sql('SELECT 1 FROM paintings WHERE id=?').get(id),
    painting: (id) => sql('SELECT image FROM paintings WHERE id=?').get(id)?.image,
    avatar: (id) => sql('SELECT image FROM avatars WHERE id=?').get(id)?.image,
    catalog: [...catalog.values()],
    close: () => db.close(),
  }
}
