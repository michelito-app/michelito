// Web push in hosted mode (src/michelito/hosted/notify_routes.py, hosted/webpush.py): this device
// subscribes with the server's public key, and the daily run sends it one notification per kind.
// The browser asks for permission only when the person presses «Activar» in Settings.
import { useQuery } from '@tanstack/react-query'
import { t } from '@/i18n'
import { request } from '@/lib/api'

export const pushKey = ['notifications', 'push'] as const
const SUBSCRIPTIONS = '/api/notifications/push/subscriptions'

export interface PushInfo {
  /** The VAPID key browsers subscribe with (base64url). */
  public_key: string
  /** Whether the daily email is on (account-wide). */
  email: boolean
}

/** What this browser can do: push, push once installed (iPhone/iPad in Safari), or nothing. */
export type PushSupport = 'supported' | 'needsInstall' | 'unsupported'

export interface Environment {
  userAgent: string
  maxTouchPoints: number
  standalone: boolean
  hasPush: boolean
}

export function environment(): Environment {
  const nav = navigator as Navigator & { standalone?: boolean }
  return {
    userAgent: nav.userAgent,
    maxTouchPoints: nav.maxTouchPoints ?? 0,
    standalone: nav.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true,
    hasPush: 'serviceWorker' in nav && 'PushManager' in window && 'Notification' in window,
  }
}

/** iOS and iPadOS (which says "Macintosh" but has a touch screen). */
export function isAppleMobile(env: Pick<Environment, 'userAgent' | 'maxTouchPoints'>): boolean {
  return /iPhone|iPad|iPod/.test(env.userAgent) || (/Macintosh/.test(env.userAgent) && env.maxTouchPoints > 1)
}

/** iOS delivers web push only to an app added to the Home Screen; Safari there has no PushManager. */
export function pushSupport(env: Environment): PushSupport {
  if (isAppleMobile(env) && !env.standalone) return 'needsInstall'
  return env.hasPush ? 'supported' : 'unsupported'
}

/** The server key as the bytes `pushManager.subscribe` wants. */
export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4))
  const bytes = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

export function usePushInfo() {
  return useQuery({ queryKey: pushKey, queryFn: () => request<PushInfo>('/api/notifications/push') })
}

export function setEmailChannel(enabled: boolean): Promise<PushInfo> {
  return request<PushInfo>('/api/notifications/channels/email', {
    method: 'PUT',
    body: JSON.stringify({ enabled }),
  })
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null
  return (await navigator.serviceWorker.getRegistration()) ?? null
}

/** This device's subscription, if it has one. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  const found = await registration()
  return found ? found.pushManager.getSubscription() : null
}

const WORKER_WAIT_MS = 10_000
/** How long Settings waits to learn whether this device has push before offering «Activar». */
export const CHECK_WAIT_MS = 3_000

/** The promise's answer, or `fallback` when it has none within `ms`: some browsers (the iOS
 * Simulator's installed web apps) leave `pushManager.getSubscription()` unanswered for good. */
export async function settleWithin<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms)
  })
  try {
    return await Promise.race([promise, late])
  } finally {
    clearTimeout(timer)
  }
}

/** The service worker that will show the notifications; an error instead of waiting forever when
 * none starts (a browser that blocks them, or a page opened before it was installed). */
async function readyWorker(): Promise<ServiceWorkerRegistration> {
  const found = await registration()
  if (found) return found
  if (!('serviceWorker' in navigator)) throw new Error(t('notifications.channels.device.noWorker'))
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(t('notifications.channels.device.noWorker'))), WORKER_WAIT_MS)
  })
  try {
    return await Promise.race([navigator.serviceWorker.ready, timeout])
  } finally {
    clearTimeout(timer)
  }
}

export class PushDenied extends Error {
  constructor() {
    super('denied')
  }
}

/** Ask for permission, subscribe and tell the server. Throws `PushDenied` when the person (or the
 * browser) said no. */
export async function enablePush(publicKey: string): Promise<PushSubscription> {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new PushDenied()
  const worker = await readyWorker()
  let subscription = await worker.pushManager.getSubscription()
  if (subscription && !madeWith(subscription, publicKey)) {
    await subscription.unsubscribe()
    subscription = null
  }
  subscription ??= await worker.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(publicKey),
  })
  await request(SUBSCRIPTIONS, { method: 'POST', body: JSON.stringify(subscription.toJSON()) })
  return subscription
}

/** Whether a subscription was made with this server key (a new key, from a new server secret,
 * leaves the old subscriptions unable to receive anything). Unknown counts as yes. */
export function madeWith(subscription: Pick<PushSubscription, 'options'>, publicKey: string): boolean {
  const used = subscription.options?.applicationServerKey
  if (!used) return true
  const mine = new Uint8Array(used)
  const theirs = keyBytes(publicKey)
  return mine.length === theirs.length && mine.every((byte, i) => byte === theirs[i])
}

/** On opening Settings: whether this device receives push. A subscription the browser still has is
 * registered again for this session (the server forgets a device whose session ended, and another
 * account may have signed in here); one made with another server key is dropped. */
export async function refreshSubscription(publicKey: string): Promise<boolean> {
  const subscription = await currentSubscription()
  if (!subscription) return false
  if (!madeWith(subscription, publicKey)) {
    await subscription.unsubscribe()
    return false
  }
  await request(SUBSCRIPTIONS, { method: 'POST', body: JSON.stringify(subscription.toJSON()) })
  return true
}

/** Stop push on this device: the server forgets it first, then the browser. */
export async function disablePush(): Promise<void> {
  const subscription = await currentSubscription()
  if (!subscription) return
  await request(SUBSCRIPTIONS, { method: 'DELETE', body: JSON.stringify({ endpoint: subscription.endpoint }) })
  await subscription.unsubscribe()
}

/** Before signing out: this device stops receiving the account's notifications. Never blocks the
 * sign-out (no signal, no worker: the server forgets it when the push service says it is gone). */
export async function forgetThisDevice(): Promise<void> {
  try {
    await disablePush()
  } catch {
    // Signing out goes on regardless.
  }
}

export async function sendTest(endpoint: string): Promise<void> {
  await request('/api/notifications/push/test', { method: 'POST', body: JSON.stringify({ endpoint }) })
}
