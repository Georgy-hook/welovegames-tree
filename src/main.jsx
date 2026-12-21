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
import './motion.css'

startMotion()
createRoot(document.getElementById('root')).render(<App />)
