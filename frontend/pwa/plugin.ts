// Vite plugin: the installable app (PWA). At build time it writes the icons, the manifest and the
// service worker (`sw.js`, with the list of this build's files and a version that changes with
// them). In development nothing is written and no worker is registered.
import { createHash } from 'node:crypto'
import type { Plugin } from 'vite'
import { iconPng } from './icon.ts'
import { themeBootSource } from '../src/lib/themeBoot.ts'
import { serviceWorkerSource } from './sw.ts'

export const THEME_COLOR = '#14202b'
export const SHARE_TARGET = '/share-target'
export const BACKGROUND_COLOR = '#f3f5f6'
/** Paints the chosen theme before the page does (see src/lib/theme.ts); index.html loads it. */
export const THEME_SCRIPT = 'theme.js'

const ICONS = [
  { file: 'icons/icon-192.png', size: 192, maskable: false },
  { file: 'icons/icon-512.png', size: 512, maskable: false },
  { file: 'icons/icon-maskable-512.png', size: 512, maskable: true },
  // iOS ignores transparency and rounds the corners itself: the full-bleed version.
  { file: 'icons/apple-touch-icon.png', size: 180, maskable: true },
] as const

/** The web app manifest (the product name is not translated). */
export function manifest(): Record<string, unknown> {
  return {
    name: 'Michelito',
    short_name: 'Michelito',
    lang: 'es',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    // The app lists itself so that `navigator.getInstalledRelatedApps()` tells Settings it is
    // already installed on this phone (Chrome on Android; resolved against the manifest's URL).
    related_applications: [{ platform: 'webapp', url: '/manifest.webmanifest' }],
    // Android: share a statement PDF to Michelito. Only hosted mode serves this route; the
    // service worker leaves it to the network, like /api.
    share_target: {
      action: SHARE_TARGET,
      method: 'POST',
      enctype: 'multipart/form-data',
      params: { files: [{ name: 'statements', accept: ['application/pdf', '.pdf'] }] },
    },
    background_color: BACKGROUND_COLOR,
    theme_color: THEME_COLOR,
    icons: ICONS.filter((icon) => icon.file !== 'icons/apple-touch-icon.png').map((icon) => ({
      src: `/${icon.file}`,
      sizes: `${icon.size}x${icon.size}`,
      type: 'image/png',
      purpose: icon.maskable ? 'maskable' : 'any',
    })),
  }
}

/** Does a built file belong to the cached app shell? */
export function isShell(name: string): boolean {
  if (name === 'index.html' || name === 'manifest.webmanifest') return true
  if (name.startsWith('icons/')) return true
  if (/\.(js|css)$/.test(name)) return true
  return /(^|\/)inter-latin-\d+-normal-[\w-]+\.woff2$/.test(name)
}

export function pwa(): Plugin {
  return {
    name: 'michelito-pwa',
    apply: 'build',
    // After the HTML plugin, so index.html is already in the bundle.
    enforce: 'post',
    generateBundle(_options, bundle) {
      for (const icon of ICONS) {
        this.emitFile({ type: 'asset', fileName: icon.file, source: iconPng(icon.size, icon.maskable) })
      }
      this.emitFile({ type: 'asset', fileName: THEME_SCRIPT, source: themeBootSource() })
      this.emitFile({
        type: 'asset',
        fileName: 'manifest.webmanifest',
        source: `${JSON.stringify(manifest(), null, 2)}\n`,
      })
      // The shell: index.html (as "/"), JS, CSS, the icons, the manifest and the Latin fonts
      // (the other alphabets and the old .woff copies load from the network if ever needed).
      // (What this plugin emits is not in `bundle` yet: it is added by name.)
      const emitted = [...ICONS.map((icon) => icon.file), 'manifest.webmanifest', THEME_SCRIPT]
      const files = [...new Set([...Object.keys(bundle), ...emitted])].filter(isShell).sort()
      const hash = createHash('sha256')
      for (const name of files) {
        const item = bundle[name] as (typeof bundle)[string] | undefined
        hash.update(name)
        // index.html and theme.js are not hashed by name: their content decides.
        if (item?.type === 'asset' && name === 'index.html') hash.update(item.source)
        if (name === THEME_SCRIPT) hash.update(themeBootSource())
      }
      const precache = [
        '/',
        ...files.filter((name) => name !== 'index.html').map((name) => `/${name}`),
      ]
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: serviceWorkerSource(hash.digest('hex').slice(0, 16), precache),
      })
    },
  }
}

/** In development the build's files do not exist: /theme.js is served from memory instead, so the
 * dev page paints the chosen theme the same way. */
export function themeDev(): Plugin {
  return {
    name: 'michelito-theme-dev',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(`/${THEME_SCRIPT}`, (_request, response) => {
        response.setHeader('Content-Type', 'text/javascript; charset=utf-8')
        response.end(themeBootSource())
      })
    },
  }
}
