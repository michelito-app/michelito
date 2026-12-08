// The service worker's source, written at build time with this build's version and files.
//
// It keeps only the static interface (the "app shell"): index.html, the hashed JS/CSS/fonts and
// the icons. Nothing under /api is ever answered from a cache or stored (neither Cache Storage nor
// IndexedDB): those requests are not even handled here, nor is the share target (/share-target,
// the PDFs shared from the phone), which always goes to the network.
//
// Opening one of the app's screens answers with the cached page at once, with or without signal:
// the shell paints before the network says anything. The browser still asks for sw.js on every
// visit, so after a deploy the new worker installs behind the open app, takes over and deletes the
// old caches; the page then reloads itself the next time nobody is looking
// (src/lib/serviceWorker.ts). Any other address (a page the server writes itself: the privacy
// policy, the connector's authorization) goes to the network first, as before, and only falls back
// to the cached page without signal.
//
// The cached page is the plain index.html, stored as "/": in hosted mode the server's "/" carries
// the landing text for readers without JavaScript, which must not flash on every screen.

export const CACHE_PREFIX = 'michelito-shell-'

/** The first path segment of every screen of the app (src/App.tsx; a test keeps them in step).
 * Only these open from the cached page: an address missing here still works, from the network. */
export const APP_ROOTS = [
  'accounts',
  'budget',
  'categories',
  'connect',
  'import',
  'installments',
  'investments',
  'log',
  'pending',
  'recurring',
  'reports',
  'review',
  'settings',
  'shared',
  'tags',
  'transactions',
] as const

/** Whether `pathname` is a screen of the app (the home page or under one of `roots`). Runs inside
 * the worker too: plain JavaScript, with nothing from outside its own body. */
export function isAppPage(pathname: string, roots: readonly string[]): boolean {
  if (pathname === '/') return true
  return roots.includes(pathname.split('/')[1])
}

/** What a push message carries (hosted.notify_push): text and where it leads, never amounts. */
interface PushData {
  title?: unknown
  body?: unknown
  tag?: unknown
  url?: unknown
  actions?: unknown
}

/** An address of this app, or its home page: a message can only lead inside the app. Runs inside
 * the worker too (plain JavaScript, nothing from outside its own body). */
export function sameOrigin(url: unknown, origin: string): string {
  try {
    const parsed = new URL(typeof url === 'string' ? url : '/', origin)
    return parsed.origin === origin ? parsed.href : origin + '/'
  } catch {
    return origin + '/'
  }
}

/** The notification a push message shows: its title, body, tag (a new one replaces the last of
 * its kind) and buttons, with the addresses they open kept in `data`. Runs inside the worker. */
export function notificationOf(data: PushData, origin: string) {
  const text = (value: unknown, fallback: string) =>
    typeof value === 'string' && value ? value.slice(0, 500) : fallback
  const raw = Array.isArray(data.actions) ? data.actions.slice(0, 2) : []
  const actions = raw.filter(
    (a) => a && typeof a.action === 'string' && typeof a.title === 'string',
  )
  const targets: Record<string, string> = {}
  for (const a of actions) targets[a.action] = sameOrigin(a.url, origin)
  return {
    title: text(data.title, 'Michelito'),
    options: {
      body: text(data.body, ''),
      tag: text(data.tag, 'michelito'),
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      actions: actions.map((a) => ({ action: a.action, title: a.title })),
      data: { url: sameOrigin(data.url, origin), actions: targets },
    },
  }
}

/** Where a click on the notification (or one of its buttons) goes. Runs inside the worker. */
export function clickTarget(data: unknown, action: string, origin: string): string {
  const found = (data && typeof data === 'object' ? data : {}) as {
    url?: unknown
    actions?: Record<string, unknown>
  }
  const chosen = action && found.actions ? found.actions[action] : undefined
  return sameOrigin(chosen ?? found.url, origin)
}

/** The worker's code for this build. */
export function serviceWorkerSource(version: string, precache: readonly string[]): string {
  return `// Generated at build time (frontend/pwa/sw.ts). Do not edit.
'use strict'
const CACHE = ${JSON.stringify(CACHE_PREFIX + version)}
const PRECACHE = ${JSON.stringify(precache)}
const SHELL = new Set(PRECACHE)
const PAGE = '/'
const PAGE_SOURCE = '/index.html'

const APP_ROOTS = ${JSON.stringify(APP_ROOTS)}
const isAppPage = ${isAppPage.toString()}
const sameOrigin = ${sameOrigin.toString()}
const notificationOf = ${notificationOf.toString()}
const clickTarget = ${clickTarget.toString()}

function cachedPage() {
  return caches.open(CACHE).then((cache) => cache.match(PAGE))
}

function storePage(cache) {
  return fetch(PAGE_SOURCE, { cache: 'no-cache' }).then((response) => {
    // A redirected answer cannot answer a navigation: better no new worker than a broken page.
    if (!response.ok || response.redirected) throw new Error('index.html: ' + response.status)
    return cache.put(PAGE, response)
  })
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        Promise.all([cache.addAll(PRECACHE.filter((path) => path !== PAGE)), storePage(cache)]),
      )
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(${JSON.stringify(CACHE_PREFIX)}) && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  // The shared PDFs: network only, whatever the method.
  if (url.pathname === '/share-target') return
  if (request.method !== 'GET') return
  if (url.origin !== self.location.origin) return
  // The data never goes through here: no cache, no copy.
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return
  if (request.mode === 'navigate') {
    event.respondWith(
      isAppPage(url.pathname, APP_ROOTS)
        ? cachedPage().then((page) => page || fetch(request))
        : fetch(request).catch(() => cachedPage().then((page) => page || Response.error())),
    )
    return
  }
  if (!SHELL.has(url.pathname)) return
  event.respondWith(
    caches
      .open(CACHE)
      .then((cache) => cache.match(url.pathname))
      .then((cached) => cached || fetch(request)),
  )
})

// Web push (hosted mode): show what the server sent; a click opens its page in the app.
self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = {}
  }
  const shown = notificationOf(data, self.location.origin)
  event.waitUntil(self.registration.showNotification(shown.title, shown.options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = clickTarget(event.notification.data, event.action, self.location.origin)
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => 'focus' in client)
      if (!open) return self.clients.openWindow(target)
      return open
        .navigate(target)
        .then((client) => (client || open).focus())
        .catch(() => self.clients.openWindow(target))
    }),
  )
})
`
}
