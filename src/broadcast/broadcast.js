const $ = (q) => document.querySelector(q)
const frame = $('main button')
const panel = $('aside')
const bank = $('#bank')
const choice = $('#mode')
const reduced = matchMedia('(prefers-reduced-motion:reduce)')
const layers = [...frame.querySelectorAll('img')]
// Source and downloaded copies use the same local-only player. The game
// passes its language in the URL. Save it on <html> for use inside OBS.
const { documentElement: html } = document
const language = new URLSearchParams(location.search).get('lang')
const online = ['http:', 'https:'].includes(location.protocol)
const en = (online && language ? language : html.lang) === 'en'
const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
const share = $('#share')
const address = $('#address')
const statusText = $('#status')
share.hidden = !online
if (en) {
  html.lang = 'en'
  for (const el of document.querySelectorAll('[data-en]')) el.textContent = el.dataset.en
  for (const el of document.querySelectorAll('[data-label]'))
    el.setAttribute('aria-label', el.dataset.label)
  for (const el of document.querySelectorAll('[data-alt]')) el.alt = el.dataset.alt
  $('#close').title = 'Close · Esc'
}
const names = en
  ? [
      'Village',
      'Twilight',
      'Community tree',
      'Sleigh shadow',
      'Runner shadow',
      'Sleigh',
      'Reindeer',
      'Duck',
      'Front panel',
      'Snow trail',
      'Snow on the left',
      'Snow on the right',
      'Purple stripe',
      'Game title',
      'WELOVEGAMES name',
      'WELOVEGAMES logo',
    ]
  : [
      'Поляна',
      'Сумерки',
      'Общая ёлка',
      'Тень саней',
      'Тень под полозьями',
      'Сани',
      'Олень',
      'Утка',
      'Передний борт',
      'Снежный шлейф',
      'Снег слева',
      'Снег справа',
      'Фиолетовая полоса',
      'Название игры',
      'Подпись WELOVEGAMES',
      'Знак WELOVEGAMES',
    ]
const sets = {
  all: () => true,
  clean: (i) => i < 12,
  tree: (i) => i === 2,
  sled: (i) => i >= 3 && i <= 9,
}
let preset = frame.dataset.motion || 'full'
// A versioned fragment contains just the visibility of the 16 layers and
// their motion preset. Never include a game session, the current query or a nickname.
const requested = /^#v1-([0-9a-f]{4})-(full|ambient|still)$/.exec(location.hash)
if (requested) {
  const mask = parseInt(requested[1], 16)
  if (mask) {
    preset = requested[2]
    layers.forEach((layer, i) => {
      layer.hidden = !(mask & (1 << i))
    })
  }
}
function broadcastURL() {
  const url = new URL('/broadcast.html', location.origin)
  url.searchParams.set('lang', html.lang)
  const mask = layers.reduce((v, layer, i) => (layer.hidden ? v : v | (1 << i)), 0)
  url.hash = 'v1-' + mask.toString(16).padStart(4, '0') + '-' + preset
  return url.href
}
let attempt = 0
function clearLink() {
  attempt++
  statusText.textContent = ''
  address.hidden = true
  address.value = ''
}
$('#copy').onclick = async () => {
  if (!online) return
  clearLink()
  const mine = attempt
  const url = broadcastURL()
  let copied = false
  try {
    await navigator.clipboard.writeText(url)
    copied = true
  } catch {
    // Browsers can deny the clipboard even under HTTPS.
  }
  if (mine !== attempt || panel.hidden) return
  const action = copied
    ? en
      ? 'Link copied.'
      : 'Ссылка скопирована.'
    : en
      ? 'Copy the selected link.'
      : 'Скопируйте выделенную ссылку.'
  const local = loopback
    ? en
      ? ' This address works only on this computer.'
      : ' Адрес работает только на этом компьютере.'
    : ''
  statusText.textContent = action + local
  if (!copied) {
    address.value = url
    address.hidden = false
    address.focus()
    address.select()
  }
}
address.onclick = () => address.select()

const footer = panel.querySelector('footer')
const resize = new ResizeObserver(() => {
  panel.style.setProperty('--actions-height', footer.offsetHeight + 'px')
  panel.querySelector(':focus-visible')?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
})
resize.observe(panel)
resize.observe(footer)

let play = !reduced.matches && preset !== 'still'
choice.value = preset
function apply() {
  frame.classList.toggle('ambient', preset === 'ambient')
  if (play) frame.classList.add('live')
  frame.classList.toggle('pause', !play || document.hidden)
  frame.setAttribute('aria-pressed', String(play))
}
function runFromStart() {
  frame.classList.remove('live')
  play = preset !== 'still'
  apply()
  for (const animation of frame.getAnimations({ subtree: true })) animation.currentTime = 0
}
function refresh() {
  clearLink()
  const n = layers.filter((el) => !el.hidden).length
  $('#quantity').textContent = n + ' / ' + layers.length
  $('#copy').disabled = !n
  $('#save').disabled = !n
  $('#save').textContent = n
    ? en
      ? 'Download OBS file'
      : 'Скачать HTML для OBS'
    : en
      ? 'Select a layer to continue'
      : 'Выберите хотя бы один слой'
  if (bank.childElementCount) {
    for (const entry of bank.querySelectorAll('input')) entry.checked = !layers[+entry.value].hidden
  }
  for (const button of panel.querySelectorAll('[data-preset]')) {
    const select = sets[button.dataset.preset]
    button.setAttribute('aria-pressed', String(layers.every((el, i) => !el.hidden === select(i))))
  }
  frame.querySelector('.arrival').hidden = layers.slice(3, 10).every((el) => el.hidden)
  frame.querySelector('.seat').hidden = layers.slice(5, 9).every((el) => el.hidden)
  frame.querySelector('.soft').hidden = layers[9].hidden
}
function edit(open) {
  if (open && !bank.childElementCount) {
    for (let i = layers.length - 1; i >= 0; i--) {
      const item = document.createElement('label')
      const box = document.createElement('input')
      box.type = 'checkbox'
      box.value = String(i)
      const image = new Image()
      image.src = layers[i].src
      image.alt = ''
      image.decoding = 'async'
      const text = document.createElement('span')
      text.textContent = names[i]
      item.append(box, image, text)
      bank.append(item)
    }
    refresh()
  }
  document.body.classList.toggle('editing', open)
  panel.hidden = !open
  if (open) {
    panel.scrollTop = 0
    $('#close').focus({ preventScroll: true })
  } else {
    clearLink()
    if (!layers.some((layer) => !layer.hidden)) {
      for (const layer of layers) layer.hidden = false
      refresh()
    }
    frame.focus({ preventScroll: true })
    // Closing settings leaves a ready-to-play address in the browser bar.
    if (online) history.replaceState(null, '', broadcastURL())
  }
}
bank.addEventListener('change', (e) => {
  const i = +e.target.value
  layers[i].hidden = !e.target.checked
  refresh()
})
$('#presets').onclick = (e) => {
  const select = sets[e.target.closest('button')?.dataset.preset]
  if (!select) return
  layers.forEach((el, i) => (el.hidden = !select(i)))
  refresh()
}
choice.onchange = () => {
  clearLink()
  preset = choice.value
  runFromStart()
}
$('#close').onclick = () => edit(false)
$('#save').onclick = () => {
  // Make an editable offline copy with the original 16 images and the
  // selected visibility. Avoid serializing a second set of thumbnail data.
  const root = document.documentElement.cloneNode(true)
  root.querySelector('body').classList.remove('editing')
  const art = root.querySelector('main button')
  art.classList.remove('pause', 'ready', 'live', 'ambient')
  art.dataset.motion = preset
  root.querySelector('aside').hidden = true
  root.querySelector('#share').hidden = true
  root.querySelector('#address').hidden = true
  root.querySelector('#status').textContent = ''
  root.querySelector('#bank').replaceChildren()
  const blob = new Blob(['<!doctype html>\n', root.outerHTML], { type: 'text/html;charset=UTF-8' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = 'WELOVEYOLKI-OBS.html'
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
let hold = 0,
  x,
  y,
  suppress = 0
function release() {
  clearTimeout(hold)
  hold = 0
}
frame.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' || !e.isPrimary) {
    release()
    return
  }
  release()
  x = e.clientX
  y = e.clientY
  hold = setTimeout(() => {
    suppress = performance.now() + 800
    release()
    edit(panel.hidden)
  }, 630)
})
frame.addEventListener('pointermove', (e) => {
  if (hold && Math.hypot(e.clientX - x, e.clientY - y) > 10) release()
})
for (const event of ['pointerup', 'pointercancel', 'pointerleave'])
  frame.addEventListener(event, release)
frame.addEventListener('contextmenu', (e) => {
  if (hold || performance.now() < suppress) e.preventDefault()
})
frame.addEventListener('click', (e) => {
  if (e.detail && performance.now() < suppress) return
  play = !play
  apply()
})
reduced.addEventListener?.('change', () => {
  play = !reduced.matches && preset !== 'still'
  frame.classList.remove('live')
  apply()
})
document.addEventListener('visibilitychange', () => {
  release()
  apply()
})
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.altKey || e.shiftKey || e.metaKey || e.repeat) return
  if (e.target.closest?.('input[type="text"]') && e.code !== 'Escape') return
  if (e.target.closest?.('select') && e.code !== 'KeyL' && e.code !== 'Escape') return
  if (e.code === 'Escape' && !panel.hidden) {
    edit(false)
    return
  }
  if (e.code === 'KeyL') {
    e.preventDefault()
    edit(panel.hidden)
  } else if (e.code === 'KeyR') {
    play = true
    apply()
    for (const animation of frame.getAnimations({ subtree: true })) animation.currentTime = 0
  } else if ((e.code === 'Space' || e.code === 'Enter') && !e.target.closest?.('button,input,aside')) {
    e.preventDefault()
    frame.click()
  }
})
Promise.allSettled(layers.filter((el) => !el.hidden).map((img) => img.decode())).then(() => {
  frame.classList.add('ready')
  refresh()
  apply()
  if (location.hash === '#layers') edit(true)
})
