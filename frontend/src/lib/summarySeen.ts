// When the Summary tells the server what it showed (`POST /api/today/seen`): on the first visit
// at once (to start the record), otherwise only when the person opens «See all» or leaves the
// Summary after the «Since…» card was on screen. Never on load: the card survives a glance.
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Since } from './today'
import { postSeen } from './todayQueries'

const TODAY_KEY = ['summary', 'today'] as const

export interface SeenRecord {
  /** The card was on screen: send it when the Summary is left. */
  shown: (since: Since) => void
  /** Send it now («See all»). */
  sendNow: (since: Since) => void
}

/** What to send and when (pure): the card shown waits for the person to leave; «See all» sends
 * it at once, and the same expenses coming on screen after that (the page scrolls to the link as
 * it is tapped) are not sent again. */
export function seenTracker() {
  let pending: Since | null = null
  let sent: string | null = null
  const key = (value: Since) => value.fingerprints.join(',')
  return {
    shown(value: Since): void {
      if (key(value) !== sent) pending = value
    },
    sendNow(value: Since): Since {
      pending = null
      sent = key(value)
      return value
    },
    leave(): Since | null {
      const value = pending
      pending = null
      return value
    },
  }
}

export function useSeenRecord(since: Since | undefined): SeenRecord {
  const client = useQueryClient()
  const [tracker] = useState(seenTracker)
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
      const shown = tracker.leave()
      if (shown) send(shown)
    },
    [send, tracker],
  )

  const shown = useCallback((value: Since) => tracker.shown(value), [tracker])
  const sendNow = useCallback((value: Since) => send(tracker.sendNow(value)), [send, tracker])
  return { shown, sendNow }
}
