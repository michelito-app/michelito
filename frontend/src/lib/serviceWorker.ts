// Registers the service worker of the built app (see frontend/pwa/sw.ts): it only keeps the
// static interface, never the data. Not in development, nor where the browser lacks it.
//
// The worker answers with the cached interface at once, so after a deploy the app that opens is
// still the previous build while the new worker installs behind it. Once the new one has taken
// over, the page reloads itself the first time it is out of sight with nothing being typed: the
// person comes back to the new build without ever seeing the swap.

export interface UpdateMoment {
  /** A newer worker took over a page that an older one was serving. */
  updated: boolean
  /** The page is out of sight (another app, another tab, the screen off). */
  hidden: boolean
  /** A dialog is open, a field has the focus, a change is being sent or one that failed is
   * waiting to be sent again (`data-unsaved`): something may be half done. */
  editing: boolean
}

/** Whether to reload now for the new build. */
export function shouldReloadForUpdate({ updated, hidden, editing }: UpdateMoment): boolean {
  return updated && hidden && !editing
}

const EDITING =
  'dialog[open], [role="dialog"], input:focus, textarea:focus, select:focus, [contenteditable]:focus, [data-unsaved]'

function watchForUpdate(container: ServiceWorkerContainer, sending: () => boolean): void {
  // No controller yet: this is the first install, and the page already runs this build.
  let previous = container.controller !== null
  let updated = false
  const reloadWhenUnseen = () => {
    const moment = {
      updated,
      hidden: document.visibilityState === 'hidden',
      editing: sending() || document.querySelector(EDITING) !== null,
    }
    if (shouldReloadForUpdate(moment)) window.location.reload()
  }
  container.addEventListener('controllerchange', () => {
    updated = previous
    previous = true
    reloadWhenUnseen()
  })
  document.addEventListener('visibilitychange', reloadWhenUnseen)
}

/** `sending`: whether a change is on its way to the server right now (a reload would cut it). */
export function registerServiceWorker(sending: () => boolean): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  watchForUpdate(navigator.serviceWorker, sending)
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      // Without it the app works the same, it just cannot open offline.
    })
  })
  // An installed app stays open for days without a navigation, which is when the browser looks
  // for a new worker: look each time the app comes back to the front.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return
    void navigator.serviceWorker
      .getRegistration()
      .then((registration) => registration?.update())
      .catch(() => {
        // No signal: the next return asks again.
      })
  })
}
