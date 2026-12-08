// Installing the app from a button (Chrome and Edge on Android and desktops): the browser fires
// `beforeinstallprompt` once the page qualifies, usually right after start-up, so it is caught
// then (`captureInstallPrompt`, from main.tsx) and kept until Settings offers it. Safari has no
// such event: on an iPhone the page explains the Share menu instead.
import { useSyncExternalStore } from 'react'

export interface InstallPrompt extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: InstallPrompt | null = null
const listeners = new Set<() => void>()

function changed(next: InstallPrompt | null): void {
  deferred = next
  for (const listener of listeners) listener()
}

/** Keep the browser's install offer for the button (and leave its own banner out). */
export function captureInstallPrompt(target: Pick<Window, 'addEventListener'> = window): void {
  target.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    changed(event as InstallPrompt)
  })
  target.addEventListener('appinstalled', () => changed(null))
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The install offer, while the browser has one for this page. */
export function currentInstallPrompt(): InstallPrompt | null {
  return deferred
}

export function useInstallPrompt(): InstallPrompt | null {
  return useSyncExternalStore(subscribe, currentInstallPrompt, () => null)
}

/** Open the browser's install dialog; whether the person accepted. An offer is used once. */
export async function install(): Promise<boolean> {
  const offer = deferred
  if (!offer) return false
  changed(null)
  await offer.prompt()
  return (await offer.userChoice).outcome === 'accepted'
}
