// Coming back to the app (a phone returning from the background): what has been on screen for a
// while is asked for again, but only once the server answers. A refetch that fails replaces a
// screen that was fine with an error, and "just back" is exactly when the network is not there yet.
import type { Query, QueryClient } from '@tanstack/react-query'
import { isStaleOnReturn } from './queryPolicy'

const HEALTH_PATH = '/api/health'

/** Whether the server answers right now. */
async function serverAnswers(): Promise<boolean> {
  try {
    const response = await fetch(HEALTH_PATH, { cache: 'no-store' })
    return response.ok
  } catch {
    // No network (or no server): there is nothing to refresh from yet.
    return false
  }
}

async function refresh(client: QueryClient): Promise<void> {
  const now = Date.now()
  // On screen, switched on and not being fetched already; not marked as always fresh; and loaded
  // long enough ago.
  const due = {
    type: 'active',
    stale: true,
    predicate: (query: Query) =>
      !query.isDisabled() &&
      query.state.fetchStatus === 'idle' &&
      isStaleOnReturn(query.state.dataUpdatedAt, now),
  } as const
  if (client.getQueryCache().findAll(due).length === 0) return
  if (!(await serverAnswers())) return
  await client.refetchQueries(due)
}

/** From now on, each return to the app refreshes what is on screen. Returns how to stop it. */
export function refreshOnReturn(client: QueryClient): () => void {
  const onVisibility = () => {
    if (document.visibilityState === 'visible') void refresh(client)
  }
  document.addEventListener('visibilitychange', onVisibility)
  return () => document.removeEventListener('visibilitychange', onVisibility)
}
