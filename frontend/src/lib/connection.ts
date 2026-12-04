// Whether the phone has a connection, and telling "the request never left" apart from an answer
// the server gave. Nothing here stores anything: without signal the app only has what is in
// memory, and says so.
import { useSyncExternalStore } from 'react'

/** A request that got no answer at all: no signal, or the server out of reach. Its message is
 * already the text to show (the browser's own is in English and differs between browsers). */
export class NetworkError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'NetworkError'
  }
}

export function isNetworkError(error: unknown): boolean {
  return error instanceof NetworkError
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('online', onChange)
  window.addEventListener('offline', onChange)
  return () => {
    window.removeEventListener('online', onChange)
    window.removeEventListener('offline', onChange)
  }
}

/** What the browser says about the connection (true where it does not say). */
export function browserOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false
}

/** Whether the browser has a connection right now; re-renders when that changes. */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribe, browserOnline, () => true)
}
