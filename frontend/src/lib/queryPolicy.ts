// When a query is tried again by itself and when it is asked for again on coming back to the app.
// The phone is the case in mind: the network drops for a moment, and the app returns from the
// background with figures from hours ago.
import { ApiError } from './api'

/** Tries after the first one, for a request that may work a moment later. */
export const MAX_RETRIES = 2

/** Data older than this is asked for again when the app comes back to the front. */
export const RETURN_STALE_MS = 60_000

const BAD_GATEWAY = 502
const UNAVAILABLE = 503
const GATEWAY_TIMEOUT = 504
/** The proxy's answers while the server restarts (a deploy): not the server's own verdict. */
const PASSING_STATUSES = new Set([BAD_GATEWAY, UNAVAILABLE, GATEWAY_TIMEOUT])

/** Whether a failed query is worth another try: only when the request never got an answer from
 * the server itself (no network, or the proxy answering for a server that is restarting). What the
 * server answered on purpose (not found, not allowed, its own error) would only fail again. */
export function shouldRetry(failures: number, error: unknown): boolean {
  if (failures >= MAX_RETRIES) return false
  if (error instanceof ApiError) return PASSING_STATUSES.has(error.status)
  return true
}

/** Whether data loaded at `updatedAt` (0: never) is asked for again on coming back at `now`. */
export function isStaleOnReturn(updatedAt: number, now: number): boolean {
  return now - updatedAt >= RETURN_STALE_MS
}
