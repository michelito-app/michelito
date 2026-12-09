// Day or night: the person's choice on this device (system, light or dark), kept in localStorage.
// `data-theme` on <html> always carries the resolved theme; index.css paints from it. The boot
// script (themeBoot.ts, emitted as /theme.js by the PWA plugin) sets it before the first paint so a
// dark choice never flashes light; startTheme keeps it right afterwards (a new choice, the system
// switching while the choice is automatic, another tab).

import { DARK_QUERY, THEME_COLORS, THEME_KEY, type Theme, type ThemeChoice } from './themeBoot'

export { THEME_CHOICES, THEME_COLORS, THEME_KEY, themeBootSource } from './themeBoot'
export type { Theme, ThemeChoice } from './themeBoot'

export function parseChoice(value: string | null | undefined): ThemeChoice {
  return value === 'light' || value === 'dark' ? value : 'system'
}

export function resolveTheme(choice: ThemeChoice, systemDark: boolean): Theme {
  if (choice === 'system') return systemDark ? 'dark' : 'light'
  return choice
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function localStore(): Store | null {
  try {
    return window.localStorage
  } catch {
    return null // storage blocked (private mode, settings): the system decides
  }
}

export function readChoice(store: Store | null = localStore()): ThemeChoice {
  try {
    return parseChoice(store?.getItem(THEME_KEY))
  } catch {
    return 'system'
  }
}

/** Saves the choice; «system» is the absence of one. False if the device would not keep it. */
export function saveChoice(choice: ThemeChoice, store: Store | null = localStore()): boolean {
  if (!store) return false
  try {
    if (choice === 'system') store.removeItem(THEME_KEY)
    else store.setItem(THEME_KEY, choice)
    return true
  } catch {
    return false
  }
}

export function applyTheme(theme: Theme, doc: Document = document): void {
  doc.documentElement.dataset.theme = theme
  for (const meta of doc.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.removeAttribute('media')
    meta.content = THEME_COLORS[theme]
  }
}

function systemDark(): boolean {
  return window.matchMedia?.(DARK_QUERY).matches === true
}

const CHANGED = 'michelito:theme'

/** Applies the saved choice and follows what can change it later. Once, at start-up. */
export function startTheme(): void {
  const refresh = () => applyTheme(resolveTheme(readChoice(), systemDark()))
  refresh()
  window.matchMedia?.(DARK_QUERY).addEventListener?.('change', refresh)
  window.addEventListener('storage', (event) => {
    if (event.key !== THEME_KEY && event.key !== null) return
    refresh()
    window.dispatchEvent(new Event(CHANGED)) // another tab chose: the switches here follow
  })
}

/** A new choice from a switch: saved on this device, painted at once, and every switch told. */
export function chooseTheme(choice: ThemeChoice): void {
  saveChoice(choice)
  applyTheme(resolveTheme(choice, systemDark()))
  window.dispatchEvent(new Event(CHANGED))
}

/** For useSyncExternalStore: every switch on the page shows the one choice. */
export function subscribeChoice(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange)
  return () => window.removeEventListener(CHANGED, onChange)
}
