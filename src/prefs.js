// A blocked storage API shouldn't stop the game or erase in-tab changes.
const fallback = new Map()
export const prefs = {
  getItem(key) {
    if (fallback.has(key)) return fallback.get(key)
    try {
      return window.localStorage.getItem(key)
    } catch {
      return null
    }
  },
  setItem(key, value) {
    const text = String(value)
    try {
      window.localStorage.setItem(key, text)
      fallback.delete(key)
    } catch {
      fallback.set(key, text)
    }
  },
  removeItem(key) {
    try {
      window.localStorage.removeItem(key)
      fallback.delete(key)
    } catch {
      fallback.set(key, null)
    }
  },
}
