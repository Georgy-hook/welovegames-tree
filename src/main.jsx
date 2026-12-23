import React from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/nunito/latin-600.css'
import '@fontsource/nunito/cyrillic-600.css'
import '@fontsource/nunito/latin-800.css'
import '@fontsource/nunito/cyrillic-800.css'
import '@fontsource/nunito/latin-900.css'
import '@fontsource/nunito/cyrillic-900.css'
import './main.css'
import App from './App'
import './responsive.css'
import './dialogs-responsive.css'
import './games/layout.css'
import './hud.css'
import './contrast.css'

import './tree/scene.css'

import { startMotion } from './motion'
import { readyImage } from './readyImages'
import './motion.css'

// Show a solid, readable button until the whole snowy frame is decoded.
// Keep this independent of React, so the 150 glass fittings don't rerender.
for (const name of ['green', 'blue', 'bubble']) {
  const pending = 'pending-' + name
  const root = document.documentElement
  root.classList.add(pending)
  let retry
  const load = (second = false) => {
    clearTimeout(retry)
    window.removeEventListener('online', resume)
    readyImage('/hud/' + name + '.webp', undefined, 'auto').then(
      () => root.classList.remove(pending),
      () => {
        // Transient CDN errors don't trigger an 'online' event. Retry once
        // while connected, then wait for a genuine connection change.
        window.addEventListener('online', resume, { once: true })
        if (!second && navigator.onLine) retry = setTimeout(() => load(true), 2400)
      },
    )
  }
  const resume = () => load()
  load()
}
function start() {
  startMotion()
  createRoot(document.getElementById('root')).render(<App />)
}
// The entry stylesheet follows the loading panel. Keep that panel and its
// retry action intact if the browser couldn't load the rest of the styles.
const styles = document.getElementById('game-style')
if (!styles || styles.sheet) start()
else styles.addEventListener('load', start, { once: true })
