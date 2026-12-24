import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// Auto-reload once when a new deploy replaces old lazy-loaded JS chunk hashes
function tryChunkReload() {
  try {
    const key = 'agrolnk_chunk_reload_at'
    const last = Number(sessionStorage.getItem(key) || '0')
    if (Date.now() - last > 15000) {
      sessionStorage.setItem(key, String(Date.now()))
      window.location.reload()
    }
  } catch {
    window.location.reload()
  }
}

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault()
  tryChunkReload()
})

window.addEventListener('unhandledrejection', (event) => {
  const msg = String(event?.reason?.message || event?.reason || '')
  if (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed')
  ) {
    tryChunkReload()
  }
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
