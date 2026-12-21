import { byId, slots } from '../shared/cosmetics.mjs'
import { toppers } from '../src/toppers.js'
import { findRoom } from './placement.mjs'
import { DatabaseSync } from 'node:sqlite'
import { randomInt, randomUUID, randomBytes, createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

const HOUR = 3600000
const colors = ['green', 'blue', 'orange', 'violet']
const species = ['fir', 'spruce', 'pine']
const pick = (arr) => arr[randomInt(arr.length)]
const different = (arr, prev) => pick(arr.filter((v) => v !== prev))
const hash = (token) => createHash('sha256').update(token).digest('hex')
const uuid = randomUUID
const topperPrices = new Map(toppers.map(({ key, price }) => [key, price]))
const rarityIndex = new Map(['common', 'rare', 'epic', 'legendary'].map((key, i) => [key, i]))
const weights = [60, 28, 10, 2]

// Pick rarity before the ornament so catalog growth never inflates GIF odds.
function drawPool(entries) {
  const pools = weights.map(() => [])
  for (const entry of entries) pools[rarityIndex.get(entry.rarity)].push(entry)
  return pools
}

function drawAvailable(entries) {
  const pools = drawPool(entries)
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
  function roll() {
    const n = percent()
    const tier = n < 60 ? 0 : n < 88 ? 1 : n < 98 ? 2 : 3
    return pick(twitch[tier].length && percent() < 95 ? twitch[tier] : local[tier]).key
  }
  const item = (key = roll()) => ({ id: uuid(), key, x: null, y: null, shared: false })
  function starter() {
    const items = []
    let available = emotes
    let fallback = basic
    while (items.length < 3) {
      // Static and animated versions of the same emote count as one design.
      const source = !items.length && channel.length ? channel : available.length ? available : fallback
      const chosen = drawAvailable(source)
      items.push(item(chosen.key))
      if (available.length) available = available.filter((c) => c.name !== chosen.name)
      else fallback = fallback.filter((c) => c.key !== chosen.key)
    }
    return items
  }
  return { item, starter }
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

function clean(value, min, max) {
  check(typeof value === 'string')
  const s = value.normalize('NFKC').trim().replace(/\s+/gu, ' ')
  check(!/[\p{Cc}\p{Cs}\p{Cf}]/u.test(s) && [...s].length >= min && [...s].length <= max)
  return s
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

function publicData(p, online) {
  const { id, name, avatar, twitch, height, votes, contribution, color, secondary, species, seed } = p
  return {
    id,
    name,
    avatar: p.style.portrait ? '' : avatar,
    style: { ...p.style },
    twitch,
    twitchName: p.twitchName,
    topper: p.topper,
    height,
    votes,
    contribution,
    color,
    secondary,
    species,
    seed,
    online,
  }
}

export function createStore(
  path,
  extras = [],
  online = () => false,
  now = Date.now,
  percent = () => randomInt(100),
) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=3000;')
  db.exec(
    'CREATE TABLE IF NOT EXISTS players(id TEXT PRIMARY KEY, nickname TEXT UNIQUE, twitchId TEXT UNIQUE, data TEXT NOT NULL);' +
      'CREATE TABLE IF NOT EXISTS avatars(id TEXT PRIMARY KEY, image BLOB);' +
      'CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, player TEXT, expires INTEGER);' +
      'CREATE TABLE IF NOT EXISTS offers(id TEXT PRIMARY KEY, seller TEXT, buyer TEXT, expires INTEGER, data TEXT);' +
      'CREATE INDEX IF NOT EXISTS incoming ON offers(buyer); CREATE INDEX IF NOT EXISTS outgoing ON offers(seller);' +
      'CREATE TABLE IF NOT EXISTS kv(key TEXT PRIMARY KEY, data TEXT);' +
      'CREATE TABLE IF NOT EXISTS requests(player TEXT, id TEXT, expires INTEGER, result TEXT, PRIMARY KEY(player,id));',
  )
  // Backfill the collection in place, preserving inventory, active sessions and progress.
  db.exec(`
    UPDATE players
       SET data=json_set(data,'$.topper','gold','$.toppers',json_array('gold'))
     WHERE json_type(data,'$.toppers') IS NULL;
    CREATE INDEX IF NOT EXISTS session_player ON sessions(player);
    CREATE INDEX IF NOT EXISTS request_expiry ON requests(expires);
    CREATE INDEX IF NOT EXISTS offer_expiry ON offers(expires);
  `)
  db.prepare(
    `
    UPDATE players
       SET data=json_insert(data, '$.style', json(?), '$.unlocked', json_array())
     WHERE json_type(data,'$.style') IS NULL OR json_type(data,'$.unlocked') IS NULL
  `,
  ).run(JSON.stringify(defaultStyle))
  const statements = new Map()
  function sql(query) {
    if (!statements.has(query)) statements.set(query, db.prepare(query))
    return statements.get(query)
  }
  function get(key, fallback) {
    const row = sql('SELECT data FROM kv WHERE key=?').get(key)
    return row ? JSON.parse(row.data) : fallback
  }
  function set(key, value) {
    sql('INSERT OR REPLACE INTO kv VALUES(?,?)').run(key, JSON.stringify(value))
  }
  const catalog = new Map(basic.map((c) => [c.key, c]))
  for (const entry of [...get('catalog', []), ...extras]) {
    if (entry.key.startsWith('twitch_')) catalog.set(entry.key, { ...entry })
  }
  set('catalog', [...catalog.values()])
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
  const { item, starter } = createRewards(catalog, percent)
  function unplace(i) {
    i.x = i.y = null
    delete i.placedHeight
    return i
  }
  const read = (row) => row && JSON.parse(row.data)
  const load = (id) => read(sql('SELECT data FROM players WHERE id=?').get(id))
  const players = new Map()
  for (const row of sql('SELECT data FROM players').iterate()) {
    const p = read(row)
    players.set(p.id, publicData(p, false))
  }
  function player(id) {
    const p = players.get(id)
    return p && { ...p, style: { ...p.style }, online: online(id) }
  }
  function tree(id) {
    const p = load(id)
    return p && { ...player(id), items: p.items.filter((i) => i.x !== null) }
  }
  function offers(id) {
    return sql('SELECT data FROM offers WHERE seller=? OR buyer=?').all(id, id).map(read)
  }
  function me(id, events) {
    // Reuse post-commit values for immediate delivery instead of reparsing every inventory.
    const p = events?.changed.get(id) ?? load(id)
    if (!p) return
    const view = { ...p, online: online(id), offers: offers(id) }
    if (p.giftsReset <= now()) {
      view.giftsLeft = 3
      view.giftsReset = 0
    }
    return view
  }
  const world = () => get('world', { height: 110, contribution: 0, items: [] })
  let history = get('chat', [])
  const chat = () => history.map((message) => ({ ...message }))
  // A single synchronous transaction owns every affected inventory and balance.
  function transact(fn) {
    const changed = new Map()
    const save = (p) => {
      sql('UPDATE players SET data=?, nickname=? WHERE id=?').run(
        JSON.stringify(p),
        p.name.toLowerCase(),
        p.id,
      )
      changed.set(p.id, p)
    }
    const events = { ids: new Set(), public: false, publicIds: new Set(), changed, world: false }
    db.exec('BEGIN IMMEDIATE')
    try {
      events.result = fn(save, events)
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
    if (events.history) history = events.history
    for (const [id, p] of changed) {
      events.ids.add(id)
      const next = publicData(p, false)
      const prev = players.get(id)
      // Profiles are decoded from SQLite on each action. Compare style values, not object identity.
      if (prev && slots.every((slot) => prev.style[slot] === next.style[slot])) next.style = prev.style
      if (!prev || Object.keys(next).some((key) => next[key] !== prev[key])) {
        players.set(id, next)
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
      let p = twitch && read(sql('SELECT data FROM players WHERE twitchId=?').get(String(twitch.id)))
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
          twitch: false,
          registered: false,
          height: 110,
          votes: 0,
          contribution: 0,
          color: randomInt(10) < 7 ? 'green' : pick(colors.slice(1)),
          secondary: null,
          species: pick(species),
          seed: randomInt(1, 2147483647),
          coins: 150,
          food: 3,
          syringes: 0,
          topper: 'gold',
          toppers: ['gold'],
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
        if (!p.twitch && !p.registered) {
          if (!sql('SELECT id FROM players WHERE nickname=?').get(twitch.name.toLowerCase()))
            p.name = twitch.name
          if (!p.avatar) p.avatar = twitch.avatar || ''
        }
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
  const reward = (id, coins) =>
    transact((save) => {
      check(Number.isSafeInteger(coins) && coins > 0)
      const p = load(id)
      p.coins += coins
      save(p)
    })
  function cleanup() {
    return transact((save) => {
      const time = now()
      sql('DELETE FROM sessions WHERE expires<=?').run(time)
      sql('DELETE FROM requests WHERE expires<=?').run(time)
      const expired = sql('DELETE FROM offers WHERE expires<=? RETURNING seller,buyer').all(time)
      for (const { seller } of expired) {
        const p = load(seller)
        p.syringes++
        save(p)
      }
      return expired.map((o) => o.buyer)
    })
  }
  function act(id, a, avatar) {
    return transact((save, events) => {
      const time = now()
      if (a.requestId !== undefined) {
        check(typeof a.requestId === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(a.requestId))
        const cached = sql('SELECT result FROM requests WHERE player=? AND id=? AND expires>?').get(
          id,
          a.requestId,
          time,
        )
        if (cached) return JSON.parse(cached.result)
      }
      const p = a.type === 'chat' ? players.get(id) : load(id)
      check(p, 'SESSION')
      const target = () => {
        check(a.target !== id && players.has(a.target), 'TARGET')
        return load(a.target)
      }
      const owned = () => {
        const i = p.items.find((i) => i.id === a.id)
        check(i, 'ITEM')
        return i
      }
      function add(to, i) {
        check(to.items.length < 500, 'LIMIT')
        to.items.push(i)
        return i
      }
      function pay(cost) {
        check(p.coins >= cost, 'COINS')
        p.coins -= cost
      }
      function contribute(i) {
        const w = world()
        if (i) {
          w.items.push({ ...i, id: uuid(), placedHeight: w.height, ...findRoom(i, w) })
          w.items = w.items.slice(-150)
        } else w.height += 10
        w.contribution++
        p.contribution++
        set('world', w)
        events.world = true
      }
      let result
      switch (a.type) {
        case 'profile': {
          check(a.name !== undefined || a.avatar !== undefined || a.style !== undefined)
          if (a.name !== undefined) {
            const name = clean(a.name, 2, 24)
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
              check(Buffer.isBuffer(avatar), 'AVATAR')
              sql('INSERT OR REPLACE INTO avatars VALUES(?,?)').run(id, avatar)
              p.avatar = '/api/avatar/' + id + '?v=' + uuid()
            }
          }
          break
        }
        case 'chat': {
          const message = {
            id: uuid(),
            playerId: id,
            name: p.name,
            text: clean(a.text, 1, 200),
            at: time,
          }
          events.history = [...history.slice(-49), message]
          set('chat', events.history)
          events.message = message
          break
        }
        case 'feed':
          check(p.food > 0, 'FOOD')
          p.food--
          p.height += 10
          if (randomInt(100) < 12) p.color = different(colors, p.color)
          if (p.color === p.secondary) p.secondary = null
          if (randomInt(100) < 4) p.species = different(species, p.species)
          contribute()
          break
        case 'hourly':
          check(p.giftAt <= time, 'COOLDOWN')
          p.giftAt = time + HOUR
          result = add(p, item())
          break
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
          p.coins += Math.floor(catalog.get(i.key).price / 2)
          p.items.splice(p.items.indexOf(i), 1)
          break
        }
        case 'place':
          check([a.x, a.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1))
          check(a.y >= 0.14 && a.y <= 0.9 && Math.abs(a.x - 0.5) <= 0.075 + 0.44 * a.y + 1e-10)
          Object.assign(owned(), { x: a.x, y: a.y, placedHeight: p.height })
          break
        case 'remove':
          unplace(owned())
          break
        case 'share': {
          const i = owned()
          check(!i.shared, 'SHARED')
          i.shared = true
          contribute(i)
          break
        }
        case 'vote': {
          const t = target()
          check(!p.voted.includes(t.id), 'VOTED')
          p.voted.push(t.id)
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
          add(t, unplace(i))
          save(t)
          break
        }
        case 'steal': {
          const t = target()
          check(p.stealAt <= time, 'COOLDOWN')
          check(t.items.length, 'EMPTY')
          p.stealAt = time + 3 * HOUR
          const [i] = t.items.splice(randomInt(t.items.length), 1)
          result = add(p, unplace(i))
          save(t)
          break
        }
        case 'offer': {
          const t = target()
          check(Number.isInteger(a.price) && a.price >= 0 && a.price <= 9999)
          check(p.syringes > 0, 'SYRINGE')
          check(!sql('SELECT id FROM offers WHERE seller=? AND buyer=?').get(id, t.id), 'OFFER')
          const count = sql('SELECT count(*) AS n FROM offers WHERE seller=? OR buyer=?')
          check(count.get(id, id).n < 30 && count.get(t.id, t.id).n < 30, 'LIMIT')
          p.syringes--
          const o = {
            id: uuid(),
            from: id,
            to: t.id,
            price: a.price,
            color: p.color,
            species: p.species,
            expires: time + HOUR,
          }
          sql('INSERT INTO offers VALUES(?,?,?,?,?)').run(o.id, id, t.id, o.expires, JSON.stringify(o))
          events.ids.add(t.id)
          break
        }
        case 'accept':
        case 'decline': {
          check(typeof a.id === 'string')
          const o = read(sql('SELECT data FROM offers WHERE id=?').get(a.id))
          check(o && (o.to === id || o.from === id), 'OFFER')
          const seller = o.from === id ? p : load(o.from)
          if (a.type === 'accept') {
            check(o.to === id && o.expires > time, 'OFFER')
            pay(o.price)
            seller.coins += o.price
            p.secondary = o.color === p.color ? null : o.color
            p.species = o.species
          } else seller.syringes++
          sql('DELETE FROM offers WHERE id=?').run(o.id)
          if (seller !== p) save(seller)
          events.ids.add(o.to)
          break
        }
        default:
          throw new GameError('INVALID')
      }
      if (a.type !== 'chat') save(p)
      if (a.requestId !== undefined)
        sql('INSERT OR REPLACE INTO requests VALUES(?,?,?,?)').run(
          id,
          a.requestId,
          time + 60000,
          JSON.stringify(result ?? null),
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
  cleanup()
  return {
    login,
    logout,
    logoutTwitch,
    hasTwitchSession,
    session,
    player,
    tree,
    me,
    world,
    chat,
    act,
    reward,
    cleanup,
    players: () => Array.from(players.keys(), player),
    avatar: (id) => sql('SELECT image FROM avatars WHERE id=?').get(id)?.image,
    catalog: [...catalog.values()],
    close: () => db.close(),
  }
}
