// When the Summary tells the server what it showed (`POST /api/today/seen`): on the first visit
// at once (to start the record), otherwise only when the person opens «See all» or leaves the
// Summary after the «Since…» card was on screen. Never on load: the card survives a glance.
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'
import type { Since } from './today'
import { postSeen } from './todayQueries'

const TODAY_KEY = ['summary', 'today'] as const

export interface SeenRecord {
  /** The card was on screen: send it when the Summary is left. */
  shown: (since: Since) => void
  /** Send it now («See all»). */
  sendNow: (since: Since) => void
}

export function useSeenRecord(since: Since | undefined): SeenRecord {
  const client = useQueryClient()
  const pending = useRef<Since | null>(null)
  const started = useRef(false)

  const send = useCallback(
    (shownSince: Since) => {
      // A failure leaves the expenses as new: the next visit shows them again, which is the
      // harmless side. The refresh runs either way.
      void postSeen(shownSince)
        .catch(() => undefined)
        .finally(() => client.invalidateQueries({ queryKey: TODAY_KEY }))
    },
    [client],
  )

  // The first visit: nothing is new yet; the record starts now.
  useEffect(() => {
    if (!since || since.visited_at !== null || started.current) return
    started.current = true
    send(since)
  }, [since, send])

  // Leaving the Summary: what the card showed is seen.
  useEffect(
    () => () => {
      const shown = pending.current
      pending.current = null
      if (shown) send(shown)
    },
    [send],
  )

  const shown = useCallback((value: Since) => {
    pending.current = value
  }, [])
  const sendNow = useCallback(
    (value: Since) => {
      pending.current = null
      send(value)
    },
    [send],
  )
  return { shown, sendNow }
}
