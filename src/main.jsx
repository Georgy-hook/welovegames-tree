import React from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/nunito/latin-800.css'
import '@fontsource/nunito/cyrillic-800.css'
import '@fontsource/nunito/latin-900.css'
import '@fontsource/nunito/cyrillic-900.css'
import '@fontsource/russo-one/latin-400.css'
import './main.css'
import App from './App'

createRoot(document.getElementById('root')).render(<App />)
