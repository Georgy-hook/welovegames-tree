// Smoke-test the deployed service without a Twitch account or a game session.
// Never print Location, cookies, state, or an exception containing a request URL.

function check(ok, message) {
  if (!ok) {
    console.error('Twitch: ' + message)
    process.exit(1)
  }
}

async function probe() {
  const base = new URL(process.argv[2] ?? 'http://localhost:4321')
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)
  check(
    !base.username &&
      !base.password &&
      base.pathname === '/' &&
      !base.search &&
      !base.hash &&
      (base.protocol === 'https:' || (base.protocol === 'http:' && loopback)),
    'Expected the HTTPS site origin or HTTP localhost.',
  )
  const get = (url, headers) =>
    fetch(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(9000) })
  const start = await get(new URL('/auth/twitch', base))
  check(
    start.status === 302,
    '/auth/twitch returned HTTP ' + start.status + '. Check the running service environment and proxy.',
  )
  const auth = new URL(start.headers.get('location'), base)
  const params = auth.searchParams
  check(
    auth.origin === 'https://id.twitch.tv' &&
      auth.pathname === '/oauth2/authorize' &&
      params.get('response_type') === 'code' &&
      params.get('client_id') &&
      !params.get('scope') &&
      params.get('state'),
    'Unexpected authorization target, scopes or parameters.',
  )
  const callback = new URL('/auth/twitch/callback', base)
  check(params.get('redirect_uri') === callback.href, 'The callback does not match this site.')
  const cookie = start.headers.getSetCookie().find((c) => /^(?:__Host-)?twitch_nonce=/.test(c))
  check(
    cookie?.includes('HttpOnly') && (base.protocol !== 'https:' || cookie.includes('Secure')),
    'Missing sign-in cookie or cookie flags.',
  )
  // Exercise the return route and remove the single-use state immediately.
  callback.searchParams.set('state', params.get('state'))
  callback.searchParams.set('error', 'access_denied')
  const back = await get(callback, { cookie: cookie.split(';', 1)[0] })
  check(
    back.status === 302 &&
      new URL(back.headers.get('location'), base).href === base.origin + '/?twitch=cancelled',
    'The callback did not return to the game after simulated cancellation.',
  )
  console.log(
    'Twitch: ' + base.origin + ' — authorization redirect and callback OK (simulated cancellation).',
  )
}
probe().catch(() => check(false, 'Could not reach the site or parse the response.'))
