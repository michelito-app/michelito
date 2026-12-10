// The parts of the theme that need no browser: the choices, the colours and the boot script. The
// PWA plugin (Node) builds /theme.js from here; src/lib/theme.ts does the rest in the page.

export type ThemeChoice = 'system' | 'light' | 'dark'
export type Theme = 'light' | 'dark'

export const THEME_CHOICES: readonly ThemeChoice[] = ['system', 'light', 'dark']
export const THEME_KEY = 'michelito.theme'
/** The page background of each theme: the phone's status bar takes it (index.css has the same). */
export const THEME_COLORS: Readonly<Record<Theme, string>> = { light: '#f4f7f6', dark: '#0d1a18' }
export const DARK_QUERY = '(prefers-color-scheme: dark)'

/** The boot script: a classic script (the CSP allows only same-origin scripts, never inline ones)
 * that runs in <head> before the page paints. Built from the constants above so the two agree. */
export function themeBootSource(): string {
  return `(function () {
  var choice = null
  try { choice = localStorage.getItem(${JSON.stringify(THEME_KEY)}) } catch (e) {}
  var dark = choice === 'dark' || (choice !== 'light' && !!window.matchMedia && matchMedia(${JSON.stringify(DARK_QUERY)}).matches)
  var theme = dark ? 'dark' : 'light'
  document.documentElement.setAttribute('data-theme', theme)
  var colors = ${JSON.stringify(THEME_COLORS)}
  var metas = document.querySelectorAll('meta[name="theme-color"]')
  for (var i = 0; i < metas.length; i++) { metas[i].removeAttribute('media'); metas[i].setAttribute('content', colors[theme]) }
})()
`
}
