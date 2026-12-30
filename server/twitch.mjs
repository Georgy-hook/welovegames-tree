import { randomBytes } from 'node:crypto'

const oauth = 'https://id.twitch.tv/oauth2'
const helix = 'https://api.twitch.tv/helix'
const callback = '/auth/twitch/callback'
const cdn = 'https://static-cdn.jtvnw.net'
const stateLifetime = 10 * 60_000
const nonce = () => randomBytes(32).toString('hex')

function credentials() {
  const { TWITCH_CLIENT_ID: client_id, TWITCH_CLIENT_SECRET: client_secret } = process.env
  if (client_id?.trim() && client_secret?.trim())
    return { client_id: client_id.trim(), client_secret: client_secret.trim() }
}

export function missingTwitchSettings() {
  const missing = ['TWITCH_CLIENT_ID', 'TWITCH_CLIENT_SECRET'].filter((key) => !process.env[key]?.trim())
  if (!redirectUri()) missing.push('TWITCH_REDIRECT_URI')
  return missing
}

function redirectUri() {
  try {
    const uri = new URL(process.env.TWITCH_REDIRECT_URI)
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(uri.hostname)
    if (uri.protocol !== 'https:' && !(local && uri.protocol === 'http:')) return
    if (uri.href === uri.origin + callback) return uri.href
  } catch {
    // Missing or malformed callback disables OAuth without disabling guest play.
  }
}

// Carry only the in-game view across OAuth. Never redirect to a caller-supplied URL.
function gameView({ stream, tree }) {
  if (typeof tree === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(tree))
    return '?tree=' + tree.toLowerCase()
  return stream === '1' ? '?stream=1' : ''
}

async function request(url, options, signal = AbortSignal.timeout(6000)) {
  const response = await fetch(url, { ...options, signal, redirect: 'error' })
  if (!response.ok) throw new Error('Twitch request failed')
  return response.json()
}

async function token(body, signal) {
  const result = await request(
    oauth + '/token',
    { method: 'POST', body: new URLSearchParams(body) },
    signal,
  )
  if (!result.access_token) throw new Error('No access token')
  return result.access_token
}

function api(path, clientId, access, signal) {
  return request(
    helix + path,
    { headers: { 'Client-Id': clientId, Authorization: 'Bearer ' + access } },
    signal,
  )
}

async function identity(clientId, access) {
  const result = await request(oauth + '/validate', { headers: { Authorization: 'OAuth ' + access } })
  if (result.client_id !== clientId || !/^[0-9]+$/.test(result.user_id) || result.scopes?.length)
    throw new Error('Unexpected Twitch identity')
  return result.user_id
}

async function profile(clientId, access) {
  const id = await identity(clientId, access)
  const {
    data: [user],
  } = await api('/users', clientId, access)
  if (user?.id !== id || !user.display_name?.trim()) throw new Error('Invalid Twitch profile')
  const avatar = user.profile_image_url?.startsWith(cdn + '/') ? user.profile_image_url : ''
  return { id, name: user.display_name, avatar }
}

// The server drops Twitch sessions on restart. A fresh login supersedes the
// previous proof for this account, including for its other active devices.
function sessionChecks(clientId, logoutTwitch, hasTwitchSession, signal) {
  const tokens = new Map()
  signal?.addEventListener(
    'abort',
    () => {
      for (const timer of tokens.values()) clearTimeout(timer)
      tokens.clear()
    },
    { once: true },
  )
  function schedule(id, access) {
    if (signal?.aborted) return
    const timer = setTimeout(async () => {
      if (signal?.aborted || tokens.get(id) !== timer) return
      if (!hasTwitchSession(id)) {
        tokens.delete(id)
        return
      }
      let valid = false
      try {
        valid = (await identity(clientId, access)) === id
      } catch {
        // Fail closed on expiry, revocation or inability to verify the token.
      }
      if (tokens.get(id) !== timer) return
      if (valid) schedule(id, access)
      else {
        tokens.delete(id)
        logoutTwitch(id)
      }
    }, 55 * 60_000)
    timer.unref()
    clearTimeout(tokens.get(id))
    tokens.set(id, timer)
  }
  return schedule
}

export function setupTwitch(
  app,
  { login, logoutTwitch, hasTwitchSession = () => true, sessionId = () => null, signal },
) {
  const client = credentials()
  const redirect_uri = redirectUri()
  if (!client || !redirect_uri) return false
  const verifyLater =
    logoutTwitch && sessionChecks(client.client_id, logoutTwitch, hasTwitchSession, signal)
  const pending = new Map()
  const secure = redirect_uri.startsWith('https:')
  const cookie = secure ? '__Host-twitch_nonce' : 'twitch_nonce'
  const options = { httpOnly: true, secure, sameSite: 'lax', path: '/' }
  const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }

  app.get('/auth/twitch', (req, res) => {
    res.set(headers)
    const now = Date.now()
    for (const [key, flow] of pending) {
      if (flow.expires <= now) pending.delete(key)
      else break
    }
    if (pending.size >= 4096) return res.sendStatus(429)
    const state = nonce()
    const browser = nonce()
    pending.set(state, {
      browser,
      player: sessionId(req),
      expires: now + stateLifetime,
      view: gameView(req.query),
    })
    res.cookie(cookie, browser, { ...options, maxAge: stateLifetime })
    const params = new URLSearchParams({
      client_id: client.client_id,
      response_type: 'code',
      redirect_uri,
      scope: '',
      state,
    })
    res.redirect(oauth + '/authorize?' + params)
  })

  app.get(callback, async (req, res) => {
    res.set(headers)
    const { state, code, error } = req.query
    const flow = pending.get(state)
    const cookies = req.headers.cookie?.split(/;\s*/) ?? []
    if (!flow || flow.expires <= Date.now() || !cookies.includes(cookie + '=' + flow.browser))
      return res.redirect('/?twitch=error')
    pending.delete(state)
    res.clearCookie(cookie, options)
    const home = '/' + flow.view
    const feedback = home + (flow.view ? '&' : '?') + 'twitch='
    if (error === 'access_denied') return res.redirect(feedback + 'cancelled')
    if (
      flow.player !== sessionId(req) ||
      error ||
      typeof code !== 'string' ||
      !code ||
      code.length > 1024
    )
      return res.redirect(feedback + 'error')
    try {
      const access = await token({ ...client, grant_type: 'authorization_code', redirect_uri, code })
      const user = await profile(client.client_id, access)
      // A logout or switch in another tab must not bind Twitch to a different guest.
      if (flow.player !== sessionId(req) || flow.expires <= Date.now() || signal?.aborted)
        return res.redirect(feedback + 'error')
      login(req, res, user)
      verifyLater?.(user.id, access)
    } catch {
      return res.redirect(feedback + 'error')
    }
    res.redirect(home)
  })
  return true
}

// Public identifiers only. No emote files are bundled. See docs/TWITCH.md.
const winter = [
  ['wlgNygift', 'emotesv2_5d22bcc027da4da683503792a415fa00', 'epic'],
  ['wlgNyball', 'emotesv2_99916eb486d5449bb2520d1cf4755bc2', 'rare'],
  ['wlgNydeer', 'emotesv2_ef0aa5b7ca1840e49a3167c0e49df0bd', 'legendary'],
  ['wlgNycup', 'emotesv2_66a551dad3244a088838278255ca6269', 'common'],
  ['wlgNylove', 'emotesv2_be96eb2f48694232b1791d98d6832f91', 'rare'],
  ['wlgNyduck', 'emotesv2_6c3ac98f055a450bb223dc975d868f7e', 'epic'],
  ['wlgNycap', 'emotesv2_e77c417e899f4764a3113bbd17344a9c', 'common'],
  ['wlgNyking', 'emotesv2_91c1354c181948d487ee794d5f0cee75', 'legendary'],
  ['wlgNydonut', 'emotesv2_fc4b78ee227a4134a0d20ef4888308c4', 'common'],
  ['wlgNyfire', 'emotesv2_9e94ea92de1745ca84e6d1e371034055', 'epic'],
  ['Kappa', '25', 'rare'],
  ['4Head', '354', 'common'],
  ['HeyGuys', '30259', 'common'],
  ['LUL', '425618', 'rare'],
  // These have both a static PNG and an animated GIF on the Twitch CDN.
  ['wlgParty', 'emotesv2_2993145c0b234580a44f7b12598abac5', 'rare', 'legendary'],
  ['wlgRage', 'emotesv2_1c32cf80fb1e4d699f2c26b71b105830', 'rare', 'epic'],
  ['wlgRolling', 'emotesv2_1a7559010ae64ffa82f90e5833d27b88', 'rare', 'epic'],
  ['wlgPetwlg', 'emotesv2_6f43324705ea4b16a7e034e05f0c4043', 'rare', 'epic'],
  ['wlgSuprise', 'emotesv2_808baf6fb2564058954273ab7363147c', 'rare', 'epic'],
  ['wlgLuv', 'emotesv2_52357a7cc5ab4037808bf4ecb392ce2a', 'rare', 'legendary'],
  ['wlgChe', 'emotesv2_4d04a01ac6144832adf4027975369f6f', 'rare', 'epic'],
  ['DinoDance', 'emotesv2_dcd06b30a5c24f6eb871e8f5edbd44f7', 'common', 'epic'],
  ['TwitchConHYPE', 'emotesv2_13b6dd7f3a3146ef8dc10f66d8b42a96', 'common', 'legendary'],
]
const prices = { common: 36, rare: 70, epic: 120, legendary: 180 }

function ornament(name, id, rarity, animated = false, variant = 'light/3.0') {
  const base = cdn + '/emoticons/v2/' + id
  const staticImage = base + '/static/' + variant
  return {
    key: (animated ? 'twitch_anim_' : 'twitch_') + id,
    name,
    rarity,
    price: prices[rarity],
    image: animated ? base + '/animated/' + variant : staticImage,
    ...(animated && { animated, staticImage }),
  }
}

export async function twitchCatalog({ offline = false } = {}) {
  if (process.env.TWITCH_EMOTES === '0') return []
  const items = new Map()
  function add(name, id, rarity, animated, variant) {
    const item = ornament(name, id, rarity, animated, variant)
    items.set(item.key, item)
  }
  for (const [name, id, rarity, animatedRarity] of winter) {
    add(name, id, rarity)
    if (animatedRarity) add(name, id, animatedRarity, true)
  }
  const client = credentials()
  if (client && !offline) {
    // Limit startup delay even if Twitch or DNS is unavailable.
    const signal = AbortSignal.timeout(2500)
    try {
      const access = await token({ ...client, grant_type: 'client_credentials' }, signal)
      const get = (path) => api('/chat/emotes' + path, client.client_id, access, signal)
      const results = await Promise.allSettled([get('?broadcaster_id=30814134'), get('/global')])
      results.forEach(({ value }, index) => {
        if (!Array.isArray(value?.data)) {
          console.warn(`Twitch ${index === 0 ? 'channel' : 'global'} emotes unavailable at startup.`)
          return
        }
        let remaining = index === 0 ? 32 : 12
        let animations = index === 0 ? 8 : 4
        // Prefer emotes that support both formats within the catalog limit.
        const hasGif = (e) => Array.isArray(e?.format) && e.format.includes('animated')
        const sorted = value.data.toSorted((a, b) => Number(hasGif(b)) - Number(hasGif(a)))
        for (const emote of sorted) {
          const { id, name } = emote ?? {}
          if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(id) || id.startsWith('anim_'))
            continue
          if (typeof name !== 'string' || !/^[a-zA-Z0-9_]{1,32}$/.test(name)) continue
          if (!Array.isArray(emote.format) || !emote.format.includes('static')) continue
          const { theme_mode: themes = ['light'], scale: scales = ['3.0'] } = emote
          if (!Array.isArray(themes) || !Array.isArray(scales)) continue
          const theme = ['light', 'dark'].find((v) => themes.includes(v))
          const scale = ['3.0', '2.0', '1.0'].find((v) => scales.includes(v))
          if (!theme || !scale) continue
          const variant = theme + '/' + scale

          // Refresh bundled URLs without spending a slot or changing names and rarity.
          const still = items.get('twitch_' + id)
          if (!still && !remaining) continue
          const rarity = still?.rarity ?? (index === 0 ? 'rare' : 'common')
          add(still?.name ?? name, id, rarity, false, variant)
          if (!still) remaining--

          if (!hasGif(emote) || rarity === 'legendary') continue
          const gif = items.get('twitch_anim_' + id)
          if (!gif && !animations) continue
          const gifRarity = gif?.rarity ?? (rarity === 'epic' ? 'legendary' : 'epic')
          add(still?.name ?? name, id, gifRarity, true, variant)
          if (!gif) animations--
        }
      })
    } catch {
      console.warn('Twitch catalog unavailable. Using built-in emote IDs.')
    }
  }
  return [...items.values()]
}
