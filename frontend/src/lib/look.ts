// App look: 'modern' (the NetStacks v2 colours, font and corners —
// styles/modern-look.css) or 'classic' (the original look, unchanged).
// Independent of the light/dark theme (lib/appTheme). Persisted in
// localStorage so every window (main app, popouts, shared views) applies it in
// main.tsx before first paint. <html data-look> carries the value.

export type AppLook = 'modern' | 'classic'

const STORAGE_KEY = 'netstacks.look'

export const DEFAULT_APP_LOOK: AppLook = 'modern'

export function isAppLook(value: unknown): value is AppLook {
  return value === 'modern' || value === 'classic'
}

/** Read the persisted look. Anything other than 'classic' is Modern. */
export function getAppLook(): AppLook {
  return localStorage.getItem(STORAGE_KEY) === 'classic' ? 'classic' : 'modern'
}

/** Apply a look to the document live. */
export function applyAppLook(look: AppLook): void {
  document.documentElement.dataset.look = look
}

const lookListeners = new Set<(look: AppLook) => void>()

/** Called after every setAppLook; returns the unsubscribe. */
export function subscribeAppLook(listener: (look: AppLook) => void): () => void {
  lookListeners.add(listener)
  return () => lookListeners.delete(listener)
}

/** Persist + apply a look in one step. */
export function setAppLook(look: AppLook): void {
  localStorage.setItem(STORAGE_KEY, look)
  applyAppLook(look)
  lookListeners.forEach(listener => listener(look))
}
